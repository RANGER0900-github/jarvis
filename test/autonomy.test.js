'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { prepare, expand, compile, split } = require('../src/autonomy'),
  { build, validate } = require('../src/planner'),
  { Journal, Scheduler } = require('../src/jobs'),
  { Agent } = require('../src/agent'),
  { Workspace } = require('../src/workspace'),
  { Library } = require('../src/library'),
  watches = require('../src/watches');
const p = {
  project: 'Default',
  autonomy: true,
  projectTools: true,
  research: true,
  background: true,
  access: 'full',
  provider: 'offline',
  jobMode: 'balanced',
  files: true,
};
const vault = {
  seal: (x) => Buffer.from(x).toString('base64'),
  open: (x) => Buffer.from(x, 'base64').toString(),
};
const plan = (text) => prepare(build(text, p), p);
const solar = 'Collect three sources about solar panels, summarize them in a table and export it to Excel';
const c = { check() {}, stage() {}, confirm: async () => true, signal: new AbortController().signal };
async function idle(q) {
  for (let i = 0; i < 300 && q.busy; i++) await new Promise((r) => setTimeout(r, 15));
  assert.equal(q.busy, false);
}
test('complete source to workbook pipeline with persisted graph and readback', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis71-')),
    workspace = new Workspace(dir),
    library = new Library(workspace);
  const store = new Journal(path.join(dir, 'jobs.sqlite'), vault);
  t.after(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
  });
  let saved;
  const agent = new Agent({
    settings: p,
    workspace,
    library,
    store,
    models: {},
    context: () => ({ workspace }),
    exportArtifact: async (a, fmt) => {
      assert.equal(fmt, 'xlsx');
      assert.equal(a.table.length, 4);
      const bytes = await require('../src/office').workbook(a.table);
      saved = path.join(dir, 'report.xlsx');
      fs.writeFileSync(saved, bytes);
      require('../src/evidence').checkFile(saved, 'xlsx', bytes);
      return saved;
    },
  });
  const q = agent.queue;
  let countSources = 3;
  t.mock.method(require('../src/research'), 'research', async (query, ctx, opts) => {
    assert.equal(opts.deep, true);
    assert.match(query, /solar panels/);
    return [1, 2, 3].slice(0, countSources).map((i) => ({
      title: 'source ' + i,
      excerpt: 'example',
      date: '2026',
      url: 'https://example.org/' + i,
    }));
  });
  const job = q.submit(solar);
  await idle(q);
  assert.equal(job.status, 'completed', JSON.stringify(job.steps));
  assert.equal(job.outcome, 'verified');
  assert.ok(saved);
  assert.equal(store.list()[0].steps.length, 4);
  const count = () => store.db.prepare('SELECT count(*) AS n FROM job_events').get().n;
  const previous = count();
  store.save(job);
  assert.equal(count(), previous);
  store.remove(job.id);
  assert.equal(count(), 0);
  countSources = 2;
  saved = undefined;
  const missing = q.submit(solar);
  await idle(q);
  assert.equal(missing.status, 'waiting');
  assert.match(missing.steps[1].error, /Found 2 of 3/);
  assert.equal(saved, undefined);
});
test('parallel reads join using explicit sources', async () => {
  const j = plan('Research Paris meanwhile research Rome then compare them and export as PDF');
  const graph = [...j.steps, ...(await expand(j, p, {}, c))];
  validate(graph);
  assert.deepEqual(graph[2].deps, [0]);
  assert.deepEqual(graph[3].data.inputs, [1, 2]);
  assert.equal(graph.at(-1).data.source, 3);
});
test('injected, incomplete, cyclic, reordered and unknown proposals never dispatch', () => {
  for (const row of [
    { quote: 'Collect three', deps: [], kind: 'research' },
    { quote: solar, kind: 'command', deps: [] },
    { quote: solar, kind: 'research', deps: [1] },
    { quote: solar, kind: 'research', deps: [], url: 'https://example.org' },
    { quote: solar, kind: 'shell', deps: [] },
  ])
    assert.throws(() => compile(solar, [row], p));
  for (const topic of [
    'my downloads',
    'my invoices',
    'my screen',
    'your password',
    'type hello',
    'send the results to someone',
  ])
    assert.throws(() => compile('Research ' + topic, split('Research ' + topic), p));
});
test('model repair is isolated and limited to exact user spans', async () => {
  let calls = 0;
  const settings = { ...p, provider: 'ollama', profiles: { ollama: { id: 'ollama' } } };
  const q = 'Survey annual rainfall';
  const result = await expand(
    { objective: q },
    settings,
    {
      ask: async (_, opts) => {
        assert.ok(opts.isolated);
        return {
          text: ++calls === 1 ? 'malformed' : JSON.stringify([{ kind: 'research', quote: q, deps: [] }]),
        };
      },
    },
    c,
  );
  assert.equal(calls, 2);
  assert.equal(result[0].data.query, q);
});
test('disk failure before dispatch prevents an external write', async () => {
  let sent = 0;
  const q = new Scheduler({
    settings: p,
    store: {
      list: () => [],
      save(j) {
        if (j.steps.some((s) => s.committed)) throw Error('full');
      },
    },
    run: async (j, s, ctx) => {
      ctx.commit();
      sent++;
      return { text: 'ok' };
    },
  });
  const j = q.submit('Open Chrome');
  await idle(q);
  assert.equal(sent, 0);
  assert.equal(j.status, 'waiting');
});
test('MCP write with no receipt stays uncertain', async () => {
  const q = new Scheduler({
    settings: p,
    store: { list: () => [], save() {} },
    mcp: { match: () => ({ candidates: [{ label: 'Issue', effect: 'write' }] }) },
    run: async (j, s, ctx) => {
      ctx.commit();
      return { text: 'Created' };
    },
  });
  const j = q.submit('Create issue');
  await idle(q);
  assert.equal(j.steps[0].status, 'uncertain');
  assert.throws(() => q.control({ op: 'repeat', id: j.id }));
});
test('monitors survive restart, respect permission and private state, and suppress duplicate notifications', async (t) => {
  const store = new Journal(':memory:', vault);
  t.after(() => store.close());
  const settings = { ...p };
  let calls = 0,
    value = 'a',
    notifications = 0;
  const load = async (url) => {
    calls++;
    return { url, type: 'text/plain', bytes: Buffer.from(value.repeat(300)) };
  };
  const q = new Scheduler({ settings, store, run: (j, s, ctx) => watches.start(j, s, ctx, q, load) });
  const job = q.submit('Watch https://example.org/news daily');
  await idle(q);
  assert.equal(job.status, 'completed', JSON.stringify(job.steps));
  const next = new Scheduler({ settings, store });
  const poll = async (n) =>
    watches.tick(
      next,
      () => true,
      () => notifications++,
      job.watch.next + n * 86400000,
      load,
    );
  settings.research = false;
  await poll(0);
  settings.research = true;
  next.private = true;
  await poll(0);
  next.private = false;
  assert.equal(calls, 1);
  value = 'b';
  await poll(0);
  await poll(0);
  await poll(1);
  assert.equal(notifications, 1);
  assert.equal(calls, 3);
  assert.match(watches.control(next, 'stop monitor 1'), /stopped/);
  await poll(2);
  assert.equal(calls, 3);
});
test('deterministic legacy route remains intact when disabled', () => {
  const j = build(solar, p);
  assert.equal(prepare(j, { ...p, autonomy: false }).version, 1);
  assert.equal(
    plan('Open Chrome and research PS5 prices then send the best link to Rick in Discord').version,
    1,
  );
});
test('English and Roman Hinglish preserve the topic, count, synthesis and export', async () => {
  const j = plan(
    'solar panels ke baare mein teen sources dhoondo, phir table banao aur Excel mein export karo',
  );
  assert.equal(j.version, 2);
  assert.match(j.query, /dhoondo/);
  const graph = await expand(j, p, {}, c);
  assert.match(graph[0].data.query, /solar panels/);
  assert.equal(graph[0].data.minSources, 3);
  assert.equal(graph[2].data.source, 2);
});
test('editing a blocked job replans without silently skipping its new objective', async () => {
  const settings = { ...p, research: false };
  const q = new Scheduler({
    settings,
    run: async (j, s) =>
      s.tool === 'plan'
        ? {
            text: 'ok',
            verified: true,
            evidence: 'validated fixture graph',
            expansion: await expand(j, p, {}, c),
          }
        : { text: s.data.query, verified: true, evidence: 'fixture source inventory' },
  });
  const job = q.submit(solar);
  await idle(q);
  assert.equal(job.status, 'waiting');
  q.control({ op: 'edit', id: job.id, text: 'Gather sources about glaciers' });
  settings.research = true;
  q.control({ op: 'resume', id: job.id });
  await idle(q);
  assert.equal(job.status, 'completed');
  assert.match(job.steps[1].output.text, /glaciers/);
});
test('legacy jobs migrate on save and incomplete checkpoints are quarantined', (t) => {
  const store = new Journal(':memory:', vault);
  t.after(() => store.close());
  const j = build('Open Chrome', p);
  store.db.prepare('INSERT INTO jobs VALUES (?,?)').run(j.id, vault.seal(JSON.stringify(j)));
  assert.equal(store.list()[0].query, j.query);
  store.save(store.list()[0]);
  assert.equal(store.list()[0].steps[0].tool, j.steps[0].tool);
  store.db.exec('DELETE FROM job_steps');
  assert.deepEqual(store.list(), []);
  assert.ok(store.unreadable);
});
test('revoking a cloud grant mid-approval prevents a planning request', async () => {
  const settings = { ...p, provider: 'gemini', profiles: { gemini: { id: 'gemini' } } };
  let calls = 0;
  await assert.rejects(
    expand(
      { objective: 'Survey glaciers' },
      settings,
      {
        ask: async () => {
          calls++;
        },
      },
      {
        ...c,
        confirm: async () => {
          settings.cloud = false;
          return true;
        },
      },
    ),
    /changed/,
  );
  assert.equal(calls, 0);
});
test('single exports, current document and literal requests stay in their original handlers', () => {
  for (const q of [
    'Export as Excel',
    'Summarize this PDF',
    'Please export as PDF',
    'Take a note collect sources then export',
  ])
    assert.equal(require('../src/autonomy').wants(q, p), false);
});
test('preserve media collection and recognize budgets without confusing product identity', () => {
  assert.equal(require('../src/autonomy').wants('Collect images from https://example.org', p), false);
  const opts = require('../src/connectors').shopping('Research laptops under Rs 90,000 price');
  assert.deepEqual(opts.words, ['laptops']);
  assert.equal(opts.cap, 90000);
  assert.equal(opts.market, 'IN');
  const j = plan(
    'Research laptops under Rs 90000, compare prices, make a PDF and remind me when the price drops',
  );
  assert.deepEqual(
    j.steps.map((s) => s.tool),
    ['shop', 'verify', 'command', 'monitor'],
  );
});
