'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { check } = require('./mcp-transport');
const recipes = {
  files: { pkg: '@modelcontextprotocol/server-filesystem', version: '2.5.0', runtime: 'npm' },
  time: { pkg: 'mcp-server-time', version: '2026.12.18', runtime: 'uv' },
};
const featured = [
  [
    'Microsoft Learn',
    'Documentation',
    'Search Microsoft product guides and code samples.',
    'https://learn.microsoft.com/api/mcp',
    'Public',
  ],
  [
    'Context7',
    'Development',
    'Find current library documentation and examples.',
    'https://mcp.context7.com/mcp',
    'Optional API key',
  ],
  [
    'GitHub',
    'Development',
    'Work with repositories, issues and pull requests.',
    'https://api.githubcopilot.com/mcp/',
    'Bearer token',
  ],
  [
    'Notion',
    'Productivity',
    'Find workspace pages and organize notes.',
    'https://mcp.notion.com/mcp',
    'OAuth',
  ],
  ['Linear', 'Productivity', 'Search issues and manage project work.', 'https://mcp.linear.app/mcp', 'OAuth'],
  ['Sentry', 'Development', 'Explore errors and performance issues.', 'https://mcp.sentry.dev/mcp', 'OAuth'],
  ['Filesystem', 'Local', 'Work with files inside a folder you choose.', 'files', 'Local Node.js'],
  ['Time', 'Local', 'Look up local time and convert between time zones.', 'time', 'Local uv'],
].map(([name, category, description, target, auth]) => ({
  name,
  category,
  description,
  auth,
  source: 'Official',
  ...(recipes[target] ? { recipe: target, ...recipes[target] } : { url: target, type: 'http' }),
}));
function imported(text) {
  check(typeof text === 'string' && text.length <= 250000, 'Select a JSON configuration under 250 KB.');
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error('Invalid JSON configuration.');
  }
  const entries = Object.entries(data?.mcpServers || data?.servers || {});
  check(entries.length > 0 && entries.length <= 100, 'Expected mcpServers or servers in the JSON file.');
  return entries.map(([name, c]) => {
    check(c && typeof c === 'object', 'Invalid server entry.');
    return {
      name,
      type: c.command ? 'stdio' : c.type === 'sse' ? 'sse' : 'http',
      url: c.url || c.serverUrl || '',
      headers: c.headers || {},
      env: c.env || {},
      command: c.command || '',
      args: c.args || [],
    };
  });
}
async function registry(dir, term = '', cursor = '', refresh = false) {
  check(typeof term === 'string' && term.length <= 100 && typeof cursor === 'string' && cursor.length < 1024);
  const file = path.join(dir, 'mcp-catalog.json');
  let cache = [];
  try {
    cache = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  const hit = cache.find((x) => x.term === term && x.cursor === cursor);
  if (!refresh && hit && Date.now() - hit.at < 86400000) return hit;
  try {
    const url = new URL('https://registry.modelcontextprotocol.io/v0.1/servers');
    url.search = new URLSearchParams({
      version: 'latest',
      limit: '30',
      ...(term ? { search: term } : {}),
      ...(cursor ? { cursor } : {}),
    });
    const r = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' });
    check(r.ok);
    const data = await r.json();
    const items = data.servers.slice(0, 30).map(({ server: s }) => {
      const remote =
        s.remotes?.find((x) => x.type === 'streamable-http' && x.url?.startsWith('https://')) ||
        s.remotes?.find((x) => x.type === 'sse' && x.url?.startsWith('https://'));
      const pkg = s.packages?.[0];
      return {
        name: String(s.title || s.name).slice(0, 96),
        publisher: String(s.name).slice(0, 160),
        description: String(s.description || '').slice(0, 300),
        version: String(s.version).slice(0, 50),
        source: 'Community',
        category: remote ? 'Remote' : 'Local',
        url: remote?.url,
        type: remote ? (remote.type === 'sse' ? 'sse' : 'http') : 'stdio',
        pkg: pkg?.identifier,
        auth: remote?.headers?.map((h) => h.name).join(', ') || 'Check publisher requirements',
      };
    });
    const page = { items, term, cursor, at: Date.now(), next: data.metadata?.nextCursor || '' };
    fs.writeFileSync(file, JSON.stringify([page, ...cache.filter((x) => x !== hit)].slice(0, 30)), {
      mode: 0o600,
    });
    return page;
  } catch {
    if (hit) return { ...hit, stale: true };
    throw Error('Registry unavailable. Featured and saved connections are still available.');
  }
}
function find(name) {
  const filename = process.platform === 'win32' ? name + '.exe' : name;
  return (
    (process.env.PATH || '')
      .split(path.delimiter)
      .filter(path.isAbsolute)
      .map((dir) => path.join(dir, filename))
      .find((f) => fs.existsSync(f)) || ''
  );
}
function runtimes() {
  return Object.fromEntries(['node', 'python', 'uv', 'docker'].map((k) => [k, find(k)]));
}
const win = process.platform === 'win32';
function installSpec(dir, id) {
  check(Object.hasOwn(recipes, id), 'Choose a reviewed installer.');
  const spec = recipes[id],
    root = path.join(dir, 'managed-mcp', id);
  const rt = runtimes();
  const npm = path.join(path.dirname(rt.node), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const cli = [
    npm,
    path.resolve(path.dirname(rt.node), '../lib/node_modules/npm/bin/npm-cli.js'),
    path.resolve(path.dirname(rt.node), '../share/nodejs/npm/bin/npm-cli.js'),
  ].find((x) => fs.existsSync(x));
  return { root, rt, spec, cli };
}
async function install(dir, id, signal) {
  const { root, rt, spec, cli } = installSpec(dir, id);
  const node = spec.runtime === 'npm';
  check(
    node ? rt.node && cli : rt.uv,
    node ? 'Install Node.js with npm, then restart Jarvis.' : 'Install uv, then restart Jarvis.',
  );
  const folder = path.join(root, randomUUID());
  fs.mkdirSync(folder, { recursive: true });
  const env = require('@modelcontextprotocol/sdk/client/stdio.js').getDefaultEnvironment();
  for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE'])
    if (process.env[k]) env[k] = process.env[k];
  const run = (cmd, args) =>
    new Promise((ok, fail) =>
      execFile(
        cmd,
        args,
        { cwd: folder, env, windowsHide: true, shell: false, timeout: 150000, signal },
        (e) => (e ? fail(Error('Installation failed. Check the runtime and network.')) : ok()),
      ),
    );
  try {
    if (node) {
      fs.writeFileSync(path.join(folder, 'package.json'), '{"private":true}');
      await run(rt.node, [
        cli,
        'install',
        '--registry=https://registry.npmjs.org',
        '--ignore-scripts',
        '--save-exact',
        '--no-audit',
        '--no-fund',
        spec.pkg + '@' + spec.version,
      ]);
    } else {
      await run(rt.uv, ['--no-config', 'venv', 'venv']);
      await run(rt.uv, [
        '--no-config',
        'pip',
        'install',
        '--no-build',
        '--python',
        path.join(folder, 'venv', win ? 'Scripts/python.exe' : 'bin/python'),
        '--default-index',
        'https://pypi.org/simple',
        spec.pkg + '==' + spec.version,
      ]);
    }
    const command = node
      ? rt.node
      : path.join(folder, 'venv', win ? 'Scripts/mcp-server-time.exe' : 'bin/mcp-server-time');
    const args = node ? [path.join(folder, 'node_modules', spec.pkg, 'dist', 'index.js')] : [];
    check(fs.existsSync(args[0] || command), 'Package entry point is missing.');
    return { folder, command, args, recipe: id, version: spec.version };
  } catch (e) {
    fs.rmSync(folder, { recursive: true, force: true });
    throw e;
  }
}
module.exports = { featured, recipes, imported, registry, runtimes, install };
