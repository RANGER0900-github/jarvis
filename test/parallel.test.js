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
