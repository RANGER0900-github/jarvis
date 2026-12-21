'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: tick } = require('node:timers/promises');
const { build } = require('../src/planner');
const { Scheduler } = require('../src/jobs');
const { Agent, Windows } = require('../src/agent');
const settings = { jobMode: 'performance', access: 'full', browser: true, provider: 'offline' };
const request =
  'open chrome and research tea and in parallel open edge and research coffee and finally set a timer for 5 minutes';
const ok = { text: 'Done' };
test('English and Hinglish branches have independent browser targets and a final barrier', () => {
  for (const query of [
    request,
    'chrome kholo aur research tea aur saath mein edge kholo aur research coffee aur akhir mein set a timer for 5 minutes',
  ]) {
    const { steps } = build(query);
    assert.deepEqual(
      steps.map((s) => s.tool),
      ['launch', 'research', 'launch', 'research', 'command'],
    );
    assert.deepEqual(
      steps.filter((s) => s.tool === 'research').map((s) => [s.data.query, s.data.launch]),
      [
        ['tea', 0],
        ['coffee', 2],
      ],
    );
    assert.deepEqual(steps.at(-1).deps, [1, 3]);
  }
  assert.equal(
    build(
      'research tea and in parallel research coffee and finally send the link to Alex on Discord',
    ).steps.at(-1).tool,
    'clarify',
  );
  assert.equal(build(Array(5).fill('open chrome').join(' meanwhile ')).steps.at(-1).tool, 'clarify');
});
for (const mode of ['complete', 'fail', 'cancel'])
  test('slow first search and fast second search, ' + mode, async () => {
    const gate = Promise.withResolvers(),
      events = [];
    const q = new Scheduler({
      settings,
      run: async (j, s) => {
        events.push(s.id);
        if (s.id === 1) {
          await gate.promise;
          if (mode === 'fail') throw Error('fixture failure');
        }
        return ok;
      },
    });
    const j = q.submit(request);
    await tick();
    assert.deepEqual(events, [0, 1, 2, 3]);
    if (mode === 'cancel') q.control({ op: 'cancel', id: j.id });
    gate.resolve();
    await tick();
    assert.equal(j.status, { complete: 'completed', fail: 'failed', cancel: 'cancelled' }[mode]);
    assert.equal(events.includes(4), mode === 'complete');
    assert.equal(q.resources.size, 0);
  });
test('approving a stale prompt cannot override disabled browser permission', async () => {
  const prefs = { ...settings, access: 'ask' };
  let ran = false;
  const q = new Scheduler({
    settings: prefs,
    run: async (j, s, c) => {
      ran = await c.confirm('Open?');
      return ok;
    },
  });
  const j = q.submit('open chrome');
  await tick();
  prefs.browser = false;
  Array.from(q.approvals.values())[0].finish(true);
  await tick();
  assert.equal(ran, false);
  assert.equal(j.status, 'waiting');
});
test('agent binds search to its own browser even when both are open', async () => {
  const sessions = new Map(),
    pairs = [];
  const windows = {
    sessions,
    async launch(j, channel) {
      sessions.set(j.id, { channel });
    },
    async search(j, query) {
      pairs.push([sessions.get(j.id).channel, query]);
      throw Error('end fixture before network');
    },
  };
  const a = new Agent({ settings, windows, context: () => ({}), models: {} });
  const j = a.queue.submit(request);
  await tick();
  assert.deepEqual(pairs, [
    ['chrome', 'tea'],
    ['edge', 'coffee'],
  ]);
  assert.equal(j.status, 'failed');
});
test('cancel during cleanup preserves a tab inspected after cancellation', async () => {
  const w = new Windows(),
    ctrl = new AbortController();
  let closed = false;
  const page = {
    url: () => 'about:blank',
    isClosed: () => closed,
    evaluate: async () => {
      ctrl.abort();
      return false;
    },
    close: async () => {
      closed = true;
    },
  };
  w.sessions.set('job/1', { owned: new Map([[page, page.url()]]) });
  await assert.rejects(w.close({ id: 'job' }, ctrl.signal), { name: 'AbortError' });
  assert.equal(closed, false);
});
test('stopping a request never restarts cancelled cleanup', async () => {
  let closed = false;
  const a = new Agent({
    settings,
    context: () => ({}),
    models: {},
    windows: {
      sessions: new Map(),
      close: async () => {
        closed = true;
      },
    },
  });
  const j = a.queue.submit('open chrome then close everything');
  a.queue.stop(j, 'cancelled');
  await tick();
  assert.equal(closed, false);
});
const executablePath = process.env.JARVIS_TEST_CHROMIUM;
if (executablePath)
  test('two real Chromium sessions preserve user edits across combined cleanup', async (t) => {
    const w = new Windows({ headless: true, executablePath });
    const signal = new AbortController().signal;
    t.after(() => Promise.allSettled([...w.sessions.values()].map((s) => s.engine.close())));
    const first = await w.launch({ id: 'demo' }, 'chrome', signal);
    const second = await w.launch({ id: 'demo/1' }, 'edge', signal);
    await first.page.setContent('<input>');
    await first.page.locator('input').pressSequentially('keep');
    const result = await w.close({ id: 'demo' }, signal);
    assert.match(result.text, /1 job tabs closed. 1 changed/);
    assert.equal(second.page.isClosed(), true);
    assert.equal(await first.page.locator('input').inputValue(), 'keep');
  });

test('named parallel chat requests keep their own words, with a timer only after both', () => {
  const { isMulti, parts } = require('../src/planner');
  const text = 'Ask Gemini about tea meanwhile ask NVIDIA about coffee and finally set a timer for 5 minutes';
  assert.ok(isMulti(text));
  const j = build(text, settings);
  assert.deepEqual(
    j.steps.map((s) => s.data.text),
    ['Ask Gemini about tea', 'ask NVIDIA about coffee', 'set a timer for 5 minutes'],
  );
  assert.deepEqual(j.steps[2].deps, [0, 1]);
  for (const q of [
    'Ask Gemini "test meanwhile ask NVIDIA about tea"',
    'Ask Gemini how to open Edge then send a message',
    'Ask Codex to help meanwhile ask NVIDIA about tea',
    'Type hello meanwhile ask Gemini about tea',
  ])
    assert.equal(parts(q).length, 1);
});

if (executablePath)
  test(
    'parallel browser research saves both reports, closes only owned tabs and survives restart',
    { timeout: 60000 },
    async (t) => {
      const fs = require('node:fs'),
        path = require('node:path'),
        os = require('node:os');
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-dual-'));
      const { Workspace } = require('../src/workspace'),
        { Library } = require('../src/library');
      const workspace = new Workspace(root, 'Default');
      const windows = new Windows({ headless: true, executablePath });
      const launch = windows.launch.bind(windows);
      const opened = [];
      windows.launch = async (job, channel, signal) => {
        const session = await launch(job, channel, signal);
        opened.push(session);
        await session.browser.context.route('**/*', (r) => {
          const url = new URL(r.request().url());
          const q = url.searchParams.get('q');
          if (!['tea', 'coffee'].includes(q)) return r.abort();
          return r.fulfill({
            contentType: 'text/html',
            body: '<a href="https://example.org/' + q + '"><h3>' + q + '</h3></a>',
          });
        });
        return session;
      };
      t.mock.method(require('node:dns/promises'), 'lookup', async () => [{ address: '8.8.8.8', family: 4 }]);
      t.mock.method(require('node:https'), 'get', (url, opts, cb) => {
        const { Readable } = require('node:stream'),
          { EventEmitter } = require('node:events');
        const plain = url.pathname === '/coffee';
        const prose = ('This article discusses the origins of ' + url.pathname + ' and farming. ').repeat(10);
        const data = Readable.from([
          Buffer.from(
            plain
              ? prose
              : '<html><head><title>Source</title></head><body><p>' + prose + '</p></body></html>',
          ),
        ]);
        data.statusCode = 200;
        data.headers = { 'content-type': plain ? 'Text/Plain; charset=UTF-8' : 'text/html' };
        queueMicrotask(() => cb(data));
        return new EventEmitter();
      });
      const vault = {
        seal: (x) => Buffer.from(x).toString('base64'),
        open: (x) => Buffer.from(x, 'base64').toString(),
      };
      const make = () =>
        new Agent({
          settings: { ...settings, project: 'Default' },
          vault,
          dataDir: root,
          windows,
          workspace,
          models: {},
          context: () => ({ workspace }),
        });
      let agent = make();
      t.after(async () => {
        agent.queue.store?.close();
        await Promise.allSettled(opened.map((s) => s.engine.close()));
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 4 });
      });
      const j = agent.queue.submit(
        'Open Chrome and research tea meanwhile open Edge and research coffee and finally close everything',
      );
      for (let i = 0; i < 1000 && agent.queue.busy; i++) await new Promise((r) => setTimeout(r, 40));
      assert.equal(j.status, 'completed', JSON.stringify(j.steps.map((s) => [s.status, s.error])));
      assert.equal(opened.length, 2);
      assert.ok(opened.every((s) => s.page.isClosed()));
      agent.queue.store.close();
      agent = make();
      const recovered = agent.queue.get(j.id);
      assert.equal(recovered.status, 'completed');
      const reports = new Library(workspace);
      assert.equal(reports.list().length, 2);
      for (const step of recovered.steps.filter((s) => s.tool === 'research')) {
        const saved = reports.select(step.output.artifactId);
        assert.equal(saved.sources[0].url, 'https://example.org/' + step.data.query);
        assert.ok(saved.body.includes('/' + step.data.query));
      }
    },
  );
