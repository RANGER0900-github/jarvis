'use strict';
const { randomUUID, createHash } = require('node:crypto');
const http = require('node:http');
const dns = require('node:dns/promises');
const ip = require('ipaddr.js');
const path = require('node:path');
const fs = require('node:fs');
const { hasSecret } = require('./tasks');
const hash = (x) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
function check(ok, message = 'Invalid MCP configuration.') {
  if (!ok) throw Error(message);
}
function safeURL(raw, local = false) {
  const url = new URL(raw);
  const loop = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  check(
    !url.username &&
      !url.password &&
      !url.hash &&
      (url.protocol === 'https:' || (local && loop && url.protocol === 'http:')),
    'Use HTTPS or explicitly allow a local loopback server.',
  );
  return url;
}
async function endpoint(raw, local = false) {
  const url = safeURL(raw, local);
  if (!local) {
    const addresses = await dns.lookup(url.hostname.replace(/^\[|\]$/g, ''), { all: true });
    check(
      addresses.length && addresses.every(({ address }) => ip.process(address).range() === 'unicast'),
      'Private addresses require explicit local network access.',
    );
  }
  return url;
}
function strings(obj) {
  check(obj && typeof obj === 'object' && !Array.isArray(obj));
  for (const [k, v] of Object.entries(obj))
    check(
      /^[a-zA-Z_][\w.-]{0,90}$/.test(k) &&
        !['__proto__', 'constructor', 'prototype'].includes(k) &&
        typeof v === 'string' &&
        v.length <= 8192 &&
        !/[\r\n\0]/.test(v),
    );
  return obj;
}
function config(raw) {
  const type = raw.type || (raw.command ? 'stdio' : 'http');
  check(['stdio', 'http', 'sse'].includes(type));
  if (type === 'stdio') {
    const command = String(raw.command || '').trim();
    check(
      path.isAbsolute(command) &&
        fs.statSync(command).isFile() &&
        (process.platform !== 'win32' || /\.exe$/i.test(command)),
      'Choose an absolute executable path. For Node use node.exe and pass the script as an argument.',
    );
    check(
      !/^(?:cmd|pwsh|powershell|bash|sh|wscript|cscript)(?:\.exe)?$/i.test(path.basename(command)),
      'Choose a server executable directly.',
    );
    const args = raw.args || [];
    check(
      Array.isArray(args) && args.every((a) => typeof a === 'string' && !a.includes('\0') && !hasSecret(a)),
      'Use JSON strings for arguments. Put credentials in environment variables.',
    );
    const env = strings(raw.env || {});
    check(
      !Object.keys(env).some((k) =>
        /^(PATH|NODE_OPTIONS|NODE_PATH|PYTHONPATH|COMSPEC|LD_PRELOAD|ELECTRON_.*)$/i.test(k),
      ),
      'Reserved runtime environment variable.',
    );
    return { type, command, args, env };
  }
  const url = safeURL(raw.url, raw.local === true);
  check(!url.search && !hasSecret(url.href), 'Put credentials in headers instead of the URL.');
  const headers = strings(raw.headers || {});
  if (raw.token) headers.Authorization = 'Bearer ' + raw.token;
  strings(headers);
  check(
    Object.keys(headers).every(
      (k) =>
        !/^(host|content-.*|connection|origin|cookie|proxy-.*|mcp-.*|transfer-encoding|upgrade)$/i.test(k),
    ),
    'Reserved HTTP header.',
  );
  check(!raw.oauth || !Object.keys(headers).length, 'Choose OAuth or headers.');
  return {
    type,
    url: url.href,
    headers,
    local: raw.local === true,
    oauth: !!raw.oauth,
    clientId: String(raw.clientId || '').trim(),
  };
}
async function authorization(c, interactive, launch, signal) {
  const state = randomUUID();
  const auth = (c.auth ??= {});
  let server, code, resolve;
  if (interactive) {
    code = new Promise((r) => (resolve = r));
    server = http.createServer((req, res) => {
      let u;
      try {
        u = new URL(req.url, 'http://127.0.0.1');
      } catch {
        res.writeHead(400).end();
        return;
      }
      if (req.method !== 'GET' || u.pathname !== '/callback' || u.searchParams.get('state') !== state) {
        res.writeHead(400);
        res.end();
        return;
      }
      res.end('Return to Jarvis. You can close this tab.');
      resolve(u.searchParams.get('code'));
    });
    await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
    if (!auth.tokens && !c.clientId) delete auth.client;
    auth.callback = 'http://127.0.0.1:' + server.address().port + '/callback';
  }
  const provider = {
    redirectUrl: auth.callback,
    clientMetadata: {
      client_name: 'Jarvis Desktop',
      redirect_uris: [auth.callback],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    },
    state: () => state,
    clientInformation: () => auth.client || (c.clientId ? { client_id: c.clientId } : undefined),
    saveClientInformation: (x) => {
      auth.client = x;
    },
    tokens: () => auth.tokens,
    saveTokens: (x) => {
      auth.tokens = x;
    },
    saveCodeVerifier: (x) => {
      auth.verifier = x;
    },
    codeVerifier: () => auth.verifier,
    invalidateCredentials: (scope) => {
      for (const k of ['client', 'tokens', 'verifier']) if (scope === k || scope === 'all') delete auth[k];
    },
    redirectToAuthorization: async (url) => {
      check(interactive, 'Sign in again in Connections.');
      await endpoint(url.href);
      check(
        url.searchParams.get('state') === state && url.searchParams.get('code_challenge_method') === 'S256',
        'OAuth requires PKCE and state.',
      );
      await launch(url.href);
    },
  };
  return {
    provider,
    close: () => server?.close(),
    async finish(t) {
      check(interactive, 'Reconnect in Connections.');
      signal.throwIfAborted();
      const value = await Promise.race([
        code,
        new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(Error('Sign-in expired.')), { once: true }),
        ),
      ]);
      check(value, 'Sign-in was cancelled.');
      await t.finishAuth(value);
    },
  };
}
async function open(c, { interactive = false, launch, signal, onChange } = {}) {
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
  const {
    ToolListChangedNotificationSchema,
    ResourceListChangedNotificationSchema,
    PromptListChangedNotificationSchema,
  } = require('@modelcontextprotocol/sdk/types.js');
  // Remote discovery can require several sequential requests after initialization.
  const deadline = AbortSignal.timeout(interactive && c.oauth ? 150000 : c.type === 'stdio' ? 20000 : 60000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let transport, oauth, newTransport;
  const client = new Client(
    { name: 'Jarvis', version: require('../package.json').version },
    { capabilities: {} },
  );
  const close = () => {
    void client.close().catch(() => {});
  };
  try {
    if (c.type === 'stdio') {
      const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
      transport = new StdioClientTransport({
        command: c.command,
        args: c.args,
        env: c.env,
        stderr: 'ignore',
        cwd: path.dirname(c.command),
      });
    } else {
      const url = await endpoint(c.url, c.local);
      if (c.oauth) oauth = await authorization(c, interactive, launch, stop);
      const guarded = async (input, init = {}) => {
        const u = new URL(input.url || input);
        if (u.origin === url.origin && !c.local) await endpoint(u.href);
        if (u.origin !== url.origin) {
          check(c.oauth && !new Headers(init.headers).has('authorization'), 'Unexpected destination.');
          await endpoint(u.href);
        }
        const res = await fetch(input, { ...init, redirect: 'error' });
        if (Number(res.headers.get('content-length')) > 4194304) {
          await res.body?.cancel();
          throw Error('Response too large.');
        }
        return res;
      };
      const options = {
        authProvider: oauth?.provider,
        requestInit: { headers: c.headers, redirect: 'error' },
        fetch: guarded,
      };
      if (c.type === 'sse') {
        const { SSEClientTransport } = require('@modelcontextprotocol/sdk/client/sse.js');
        newTransport = () => new SSEClientTransport(url, options);
      } else {
        const {
          StreamableHTTPClientTransport,
        } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
        newTransport = () => new StreamableHTTPClientTransport(url, options);
      }
    }
    if (newTransport) transport = newTransport();
    stop.throwIfAborted();
    stop.addEventListener('abort', close, { once: true });
    try {
      await client.connect(transport, { signal: stop, timeout: 18000 });
    } catch (e) {
      if (!oauth || !interactive || e.constructor.name !== 'UnauthorizedError') throw e;
      await oauth.finish(transport);
      await client.close();
      transport = newTransport();
      await client.connect(transport, { signal: stop, timeout: 18000 });
    }
    const caps = client.getServerCapabilities() || {};
    for (const schema of [
      ToolListChangedNotificationSchema,
      ResourceListChangedNotificationSchema,
      PromptListChangedNotificationSchema,
    ])
      client.setNotificationHandler(schema, async () => onChange?.());
    const items = [];
    for (const [kind, key, method] of [
      ['tool', 'tools', 'listTools'],
      ['resource', 'resources', 'listResources'],
      ['prompt', 'prompts', 'listPrompts'],
    ]) {
      if (!caps[key]) continue;
      let cursor;
      for (let n = 0; n < 20; n++) {
        const page = await client[method]({ cursor }, { signal: stop, timeout: 12000 });
        for (const x of page[key]) {
          const name = kind === 'resource' ? x.uri : x.name;
          check(
            items.length < 500 && name?.length <= 1024 && !hasSecret(name),
            'Too many capabilities or unsafe names.',
          );
          const schema =
            kind === 'tool'
              ? x.inputSchema
              : {
                  type: 'object',
                  properties: Object.fromEntries(
                    (x.arguments || []).map((a) => [a.name, { type: 'string', description: a.description }]),
                  ),
                  required: (x.arguments || []).filter((a) => a.required).map((a) => a.name),
                  additionalProperties: false,
                };
          check(JSON.stringify(schema).length < 64000, 'Tool schema too large.');
          const id = hash([kind, name]).slice(0, 20);
          check(!items.some((t) => t.id === id), 'Duplicate tool identity.');
          const item = {
            id,
            kind,
            name,
            title: String(x.title || x.name || name).slice(0, 110),
            description: String(x.description || '').slice(0, 500),
            schema,
            readOnly: x.annotations?.readOnlyHint === true,
          };
          check(!hasSecret(JSON.stringify(item)), 'Sensitive tool metadata.');
          item.fingerprint = hash([x, kind]);
          items.push(item);
        }
        cursor = page.nextCursor;
        if (!cursor) break;
      }
    }
    stop.throwIfAborted();
    return { client, items, close: () => client.close().catch(() => {}) };
  } catch (e) {
    close();
    throw Error(
      stop.aborted
        ? 'Connection cancelled or timed out.'
        : c.oauth
          ? 'Sign-in failed. Reconnect and check OAuth support or client ID.'
          : 'MCP connection failed. Check the address, runtime and credentials.',
    );
  } finally {
    stop.removeEventListener('abort', close);
    oauth?.close();
  }
}
module.exports = { open, config, check, hash, endpoint };
