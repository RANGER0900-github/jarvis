'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Models, describe, endpoint } = require('../src/models');
const { plan, execute } = require('../src/router');
const { phrases } = require('../src/speech');
const { listHermesThreads } = require('../src/agents');
const fs = require('node:fs');
const path = require('node:path');

function setup(agents = {}) {
  const settings = { profiles: {}, provider: 'offline' };
  const vault = {
    seal: (text) => Buffer.from(text).toString('base64'),
    open: (blob) => Buffer.from(blob, 'base64').toString(),
  };
  const models = new Models({ settings, vault, agents, save() {} });
  return { settings, models, signal: new AbortController().signal, confirm: async () => false };
}

async function mock(t) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let data = '';
    for await (const part of req) data += part;
    calls.push({ url: req.url, headers: req.headers, body: data ? JSON.parse(data) : {} });
    if (req.url.startsWith('/bad/')) return res.writeHead(401).end('Private error log');
    if (req.url.startsWith('/redirect/')) return res.writeHead(307, { Location: '/v1/models' }).end();
    if (req.url === '/api/sessions?source=api_server&limit=40')
      return res.end(
        JSON.stringify({
          data: [
            { id: 's_1', source: 'api_server', title: 'Conversation', preview: 'Secret' },
            { id: 's_2', source: 'cli', title: 'CLI' },
            { id: 's_3', source: 'api_server', hidden: true },
          ],
        }),
      );
    if (req.url === '/v1/models')
      return res.end(JSON.stringify({ data: [{ id: 'z' }, { id: 'a' }, { id: 'a' }] }));
    if (req.url === '/v1/chat/completions')
      return res.end(JSON.stringify({ choices: [{ message: { content: 'Response text' } }] }));
    if (req.url === '/v1/responses')
      return res.end(
        JSON.stringify({
          output: [
            { type: 'reasoning', content: [{ type: 'output_text', text: 'Do not display' }] },
            { type: 'message', content: [{ type: 'output_text', text: 'Final reply' }] },
          ],
        }),
      );
    res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  return {
    ...setup(),
    url,
    calls,
    config: { id: 'custom', base: url + '/v1', key: 'private-token', model: 'test' },
  };
}

test('custom chat, model discovery, bounded context and no stored key in the renderer', async (t) => {
  const { models, config, calls, settings } = await mock(t);
  assert.deepEqual(await models.list(config), ['a', 'z']);
  models.configure(config);
  const profiles = describe(settings.profiles);
  assert.equal(profiles.find((c) => c.id === 'custom').hasKey, true);
  assert(!JSON.stringify(profiles).includes('private-token'));
  assert(!JSON.stringify(profiles).includes(settings.profiles.custom.secret));
  for (let i = 0; i < 7; i++) assert.equal((await models.ask('Q' + i)).text, 'Response text');
  assert(calls.every((c) => c.headers.authorization === 'Bearer private-token'));
  assert.equal(calls.at(-1).body.messages.length, 12);
  assert.equal(calls.at(-1).body.messages[1].content, 'Q1');
  await models.ask('Private screen', { isolated: true });
  assert.equal(calls.at(-1).body.messages.length, 2);
  await models.ask('Back to original');
  assert(!JSON.stringify(calls.at(-1)).includes('Private screen'));
  models.reset('custom');
  await models.ask('Fresh');
  assert.equal(calls.at(-1).body.messages.length, 2);
  models.reset('custom', true);
  assert.equal(settings.provider, 'offline');
  assert(!settings.profiles.custom);
});

test('reject insecure remote URLs, key reuse across address changes and HTTP redirects', async (t) => {
  const { models, config, calls, url } = await mock(t);
  for (const value of [
    'file://a',
    'http://example.org/v1',
    'https://a:pass@b',
    'https://b/v1?key=fake',
    'localhost:9000',
    'http://localhost.evil.org:8888',
  ])
    assert.throws(() => endpoint(value));
  assert.equal(endpoint('https://example.org/v1/chat/completions/'), 'https://example.org/v1');
  models.configure(config);
  await assert.rejects(models.list({ ...config, base: url + '/other', key: '' }), /address changed/);
  await assert.rejects(models.list({ ...config, base: url + '/redirect' }), /reach the model/);
  assert.equal(calls.length, 1);
  await assert.rejects(
    models.list({ ...config, base: url + '/bad' }),
    (err) => /401/.test(err.message) && !/Private/.test(err.message),
  );
});

test('Responses API requests store=false and presents only assistant text', async (t) => {
  const { models, config, calls } = await mock(t);
  models.configure({ ...config, id: 'responses' });
  assert.equal((await models.ask('hello')).text, 'Final reply');
  assert.equal(calls.at(-1).body.store, false);
  assert.equal(calls.at(-1).body.input.at(-1).content, 'hello');
});

test('Hermes Gateway discovery, resume, isolation and reset preserve the right conversation', async (t) => {
  const { models, config, calls, settings } = await mock(t);
  const gateway = { ...config, id: 'gateway', session: 's_1' };
  assert.deepEqual(await models.threads(gateway), [{ id: 's_1', title: 'Conversation' }]);
  models.configure(gateway);
  await models.ask('Hello');
  await models.ask('Again');
  assert.equal(calls.at(-1).headers['x-hermes-session-id'], 's_1');
  assert.equal(calls.at(-1).body.messages.length, 2);
  await models.ask('private page', { isolated: true });
  assert.notEqual(calls.at(-1).headers['x-hermes-session-id'], 's_1');
  assert.equal(settings.profiles.gateway.session, 's_1');
  models.reset('gateway');
  await models.ask('Restart');
  assert.notEqual(calls.at(-1).headers['x-hermes-session-id'], 's_1');
  assert.equal(settings.profiles.gateway.session, calls.at(-1).headers['x-hermes-session-id']);
});

test('Hermes local index returns CLI names, excluding archived and unrelated sessions', async (t) => {
  const { DatabaseSync } = require('node:sqlite');
  const dir = fs.mkdtempSync(path.join(process.cwd(), 'test-hermes-'));
  const old = process.env.HERMES_HOME;
  t.after(() => {
    if (old) process.env.HERMES_HOME = old;
    else delete process.env.HERMES_HOME;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  process.env.HERMES_HOME = dir;
  assert.deepEqual(await listHermesThreads(), []);
  const db = new DatabaseSync(path.join(dir, 'state.db'));
  db.exec(
    "CREATE TABLE sessions (id,title,source,started_at,archived,hidden); INSERT INTO sessions VALUES ('a','Test','cli',4,0,0),('b','Ignore','api_server',6,0,0),('c','Old','oneshot',2,1,0),('d','Hidden','cli',8,0,1)",
  );
  db.close();
  assert.deepEqual(await listHermesThreads(), [{ id: 'a', title: 'Test' }]);
});

test('specific provider, previous answer handoff and CLI prompts require review, keep default private', async () => {
  const calls = [];
  const ctx = setup({
    askAgent: async (args) => {
      calls.push(args);
      return { text: 'Answer', threadId: 'a_1' };
    },
  });
  ctx.models.configure({ id: 'hermes' });
  ctx.models.configure({ id: 'codex' });
  ctx.last = { query: 'Previous question', text: 'Previous answer', detail: 'Private detail' };
  const item = plan('Jarvis, ask Hermes to review the last answer', 'codex');
  await assert.rejects(execute(item, ctx), /Cancelled/);
  assert.equal(calls.length, 0);
  let preview;
  ctx.confirm = async (_message, data) => {
    preview = data;
    return true;
  };
  await execute(item, ctx);
  assert.equal(calls[0].provider, 'hermes');
  assert.match(preview, /Previous answer/);
  assert.equal(calls[0].prompt, preview);
  assert.doesNotMatch(preview, /Private detail/);
  assert.equal(ctx.settings.provider, 'codex');
  await execute(plan('ask Hermes what time is it'), ctx);
  assert.equal(calls[1].threadId, 'a_1');
  await assert.rejects(execute(plan('ask OpenAI how to paint'), ctx), /Set up OpenAI/);
});

test('screen and page summaries require a separate explicit grant with a bounded preview', async () => {
  const ctx = setup();
  ctx.models.configure({ id: 'custom', base: 'http://localhost:4567/v1', model: 'test' });
  const item = plan('Summarize my screen', 'custom');
  let reads = 0,
    sends = 0;
  ctx.uncover = async () => {};
  ctx.desktop = {
    prepare: (a) => a,
    run: async () => {
      reads++;
      return { text: 'Readable snippet', detail: 'Text '.repeat(4000) };
    },
  };
  ctx.browser = { run: async () => ({ text: 'Page', extract: 'Article text' }) };
  ctx.models.ask = async (prompt, opts) => {
    sends++;
    assert.equal(opts.isolated, true);
    return { text: prompt };
  };
  await assert.rejects(execute(item, ctx), /Windows control/);
  assert.equal(reads, 0);
  ctx.settings.desktop = true;
  await assert.rejects(execute(item, ctx), /Cancelled/);
  assert.equal(sends, 0);
  let preview;
  ctx.confirm = async (msg, value) => {
    preview = value;
    return true;
  };
  const result = await execute(item, ctx);
  assert.equal(preview.length, 10000);
  assert.ok(result.text.endsWith(preview));
  ctx.settings.browser = true;
  const page = await execute(plan('Translate this page into Italian', 'custom'), ctx);
  assert.match(page.text, /Article text/);
  assert.equal(sends, 2);
});

test('local commands win over AI and disabled capabilities never reach an agent', async () => {
  const ctx = setup();
  const input = 'Jarvis, play Across the Universe on YouTube';
  const item = plan(input, 'openai');
  assert.equal(item.action.query, 'Across the Universe');
  await assert.rejects(execute(item, ctx), /browser control/);
  for (const text of [
    'type ' + 'a'.repeat(200),
    'click ' + 'a'.repeat(200),
    'delete my files',
    'remember that ' + 'a'.repeat(2500),
  ])
    assert.equal(plan(text, 'codex').scope, 'hint');
  assert.equal(plan('Read my screen', 'codex').scope, 'desktop');
  assert.equal(plan('How deep is the Pacific?', 'offline').scope, 'hint');
});

test('speech captions preserve decimals and punctuation, wrap long text and limit long replies', () => {
  const spoken = phrases('**Total** is $12.50. Next item! One more?');
  assert.deepEqual(spoken, ['Total is $12.50.', 'Next item!', 'One more?']);
  const long = phrases('a'.repeat(2500));
  assert(long.every((s) => s.length <= 88));
  assert.equal(long.join('').length, 1500);
});

test('vision only sends an explicitly previewed image once and never saves it in chat context', async (t) => {
  const ctx = await mock(t);
  const img = 'data:image/jpeg;base64,ZW1wdHk=';
  const item = plan('Look at my screen and explain the chart', 'custom');
  ctx.models.configure(ctx.config);
  let captures = 0;
  ctx.capture = async () => {
    captures++;
    return img;
  };
  ctx.uncover = async () => {};
  await assert.rejects(execute(item, ctx), /Windows control/);
  assert.equal(captures, 0);
  ctx.settings.desktop = true;
  await assert.rejects(execute(item, ctx), /Cancelled/);
  assert.equal(ctx.calls.length, 0);
  ctx.confirm = async (msg, question, image) => {
    assert.equal(image, img);
    assert.equal(question, item.question);
    assert.match(msg, /127.0.0.1/);
    return true;
  };
  await execute(item, ctx);
  assert.equal(ctx.calls.at(-1).body.messages.at(-1).content[1].image_url.url, img);
  await ctx.models.ask('Hello');
  assert.equal(JSON.stringify(ctx.calls.at(-1)).includes(img), false);
  ctx.models.configure({ ...ctx.config, id: 'responses' });
  await execute(item, ctx);
  assert.equal(ctx.calls.at(-1).body.input.at(-1).content[1].image_url, img);
  ctx.models.configure({ id: 'codex' });
  await assert.rejects(execute(item, ctx), /vision-capable/);
  assert.equal(captures, 3);
});
