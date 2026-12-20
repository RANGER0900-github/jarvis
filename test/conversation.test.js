'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { setImmediate: tick } = require('node:timers/promises');
const { suggest, remember, response } = require('../src/initiative');
const { reply, question } = require('../src/dialogue');
const { Agent } = require('../src/agent');
const { Scheduler } = require('../src/jobs');
const settings = { project: 'Default', access: 'full', provider: 'offline', jobMode: 'auto' };
async function settle(q) {
  for (let i = 0; i < 500 && q.busy; i++) await tick();
  assert.ok(!q.busy);
}
test('1,000 stale or partial source replies cannot resume a delivery', () => {
  const s = { id: 1, status: 'waiting', need: 'source', questionId: 'new', data: { source: 0 } };
  const j = {
    id: 'a',
    status: 'waiting',
    steps: [{ output: { sources: ['https://example.com/result'] } }, s],
  };
  const q = { list: () => [j], running: () => false, control: () => assert.fail('unexpected resume') };
  for (let i = 0; i < 1000; i++) {
    q.prompt = {
      id: 'a',
      step: 1,
      questionId: i % 4 === 1 ? 'old' : 'new',
      until: Date.now() + (i % 4 === 2 ? -1 : 90000),
    };
    assert.equal(reply(q, ['example', 'first', 'use the first one', 'result'][i % 4]), false);
  }
  assert.equal(reply(q, 'use the first one'), false);
  assert.equal(j.steps[0].output.url, undefined);
});
test('clarification survives Full access and remains separate from approval', async () => {
  for (const access of ['full', 'ask']) {
    let executed = 0;
    const q = new Scheduler({
      settings: { ...settings, access },
      run: async (j, s, c) => {
        if (!s.value) throw question('format', 'Which format?', [{ key: 'PDF', label: 'PDF' }]);
        if (await c.confirm('Export file?')) executed++;
        return { text: 'finished' };
      },
    });
    const j = q.submit('export this');
    await settle(q);
    assert.equal(j.status, 'waiting');
    assert.equal(q.approvals.size, 0);
    assert.equal(executed, 0);
    q.prompt = { id: j.id, step: 0, until: Date.now() + 90000 };
    assert.equal(reply(q, 'PDF'), true);
    await tick();
    if (access === 'ask') {
      assert.equal(executed, 0);
      assert.equal(q.approvals.size, 1);
      q.approvals.values().next().value.finish(false);
    }
    await settle(q);
    assert.equal(executed, access === 'full' ? 1 : 0);
  }
});
test('1,000 competing answer clicks execute once, a custom voice duration works too', async () => {
  const calls = [];
  const agent = new Agent({
    settings: { ...settings },
    workspace: { active: 'Default' },
    models: {},
    context: () => ({
      utility: {
        run: async (a) => {
          calls.push(a.duration);
          return { text: 'Set.' };
        },
      },
    }),
  });
  const q = agent.queue,
    j = q.submit('set a timer');
  await settle(q);
  const step = j.steps[0];
  assert.equal(step.need, 'duration');
  const button = {
    op: 'answer',
    id: j.id,
    step: 0,
    index: 0,
    label: '5 min',
    need: step.need,
    questionId: step.questionId,
  };
  await assert.rejects(agent.control({ ...button, questionId: 'stale' }));
  const clicks = await Promise.allSettled(Array.from({ length: 1000 }, () => agent.control(button)));
  assert.equal(clicks.filter((x) => x.status === 'fulfilled').length, 1);
  await settle(q);
  assert.deepEqual(calls, [300000]);
  const next = q.submit('timer lagao');
  await settle(q);
  q.prompt = { id: next.id, step: 0, until: Date.now() + 90000 };
  assert.throws(() => reply(q, '2'), /Seconds, minutes or hours/);
  assert.equal(reply(q, '12 minutes'), true);
  await settle(q);
  assert.deepEqual(calls, [300000, 720000]);
});
test('10,080 minute checks enforce daily cap and quiet hours across a simulated week', () => {
  const settings = { proactive: true },
    start = +new Date(2026, 0, 5);
  const counts = Array(7).fill(0);
  for (let i = 0; i < 10080; i++) {
    const now = start + i * 60000;
    const input = { settings, now, activeSince: start - 3600000, idleSeconds: 0 };
    const item = suggest(input);
    if (!item) continue;
    const hour = new Date(now).getHours();
    assert.ok(item.kind === 'night' ? hour >= 1 && hour < 4 : hour >= 8 && hour < 23);
    counts[Math.floor(i / 1440)]++;
    remember(settings, item, undefined, now);
  }
  assert.deepEqual(counts, Array(7).fill(3));
});
test('check-ins respect interruptions, activity, language, version and quiet today', () => {
  const now = +new Date(2026, 0, 5, 14);
  const settings = { language: 'hinglish', proactive: true };
  const input = { settings, now, activeSince: now - 3600000, idleSeconds: 1 };
  for (const block of [{ busy: true }, { settings: {} }, { idleSeconds: 91 }, { activeSince: now }])
    assert.equal(suggest({ ...input, ...block }), undefined);
  const item = suggest({ ...input, artifact: { kind: 'report', id: 'a', version: 3, at: now - 120000 } });
  assert.equal(item.version, 3);
  assert.equal(item.action, 'pdf');
  assert.equal(response(item, 'haan'), 0);
  assert.equal(response(item, 'baad mein'), 1);
  assert.equal(response(item, 'aaj nahi'), 2);
  assert.equal(response(item, 'yes and send it'), -1);
  remember(settings, item, undefined, now);
  remember(settings, item, 2, now);
  assert.equal(suggest({ ...input, now: now + 5 * 3600000 }), undefined);
});
