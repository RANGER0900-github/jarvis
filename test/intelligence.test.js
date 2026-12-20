'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { setImmediate: tick } = require('node:timers/promises');
const { Agent } = require('../src/agent');
const { build, isMulti } = require('../src/planner');
const { reply } = require('../src/dialogue');
const questions = require('../src/questions'),
  evidence = require('../src/evidence');
async function settle(q) {
  for (let i = 0; i < 200 && q.busy; i++) await tick();
  assert.equal(q.busy, false);
}
test('missing details bind to trusted fields under Full access, retaining independent work', async () => {
  const calls = [];
  const agent = new Agent({
    settings: {
      access: 'full',
      project: 'Default',
      jobMode: 'performance',
      provider: 'offline',
      desktop: true,
    },
    workspace: { active: 'Default' },
    models: {},
    context: () => ({
      uncover: async () => {},
      desktop: {
        prepare: (a) => a,
        run: (a) => {
          calls.push(a.value);
          return { text: 'Done.', verified: true };
        },
      },
      utility: {
        run: (a) => {
          calls.push(a.duration);
          return { text: 'Timer set.', verified: true };
        },
      },
    }),
  });
  const q = agent.queue,
    j = q.submit('set volume meanwhile set a timer for five minutes');
  await settle(q);
  assert.deepEqual(calls, [300000]);
  const s = j.steps[0];
  assert.equal(s.form.fields[0].type, 'range');
  const response = { op: 'fields', id: j.id, step: 0, questionId: s.questionId, values: { volume: '32' } };
  await assert.rejects(agent.control({ ...response, values: { volume: '101' } }));
  await agent.control(response);
  await settle(q);
  await assert.rejects(agent.control(response));
  assert.deepEqual(calls, [300000, 32]);
  assert.equal(j.outcome, 'verified');
});
test('reminder, multi-field shopping and private search guards', () => {
  for (const text of [
    'set volume',
    'remind me to cook',
    'play on youtube',
    'research',
    'find me a good laptop',
  ]) {
    assert.ok(isMulti(text));
    const d = build(text).steps[0].data;
    assert.ok(questions.form(d));
  }
  const d = questions.identify('remind me to cook');
  assert.equal(questions.resolve(d, { when: 'in five minutes' }, 1000).dueAt, 301000);
  assert.throws(() => questions.resolve(d, { date: '2026-02-30', time: '10:15' }, 0));
  const b = questions.identify('find me a good laptop');
  const fields = questions.resolve(b, questions.spoken(b, 'around 80k gaming and editing both'));
  assert.match(questions.item(b, fields).query, /gaming.*editing.*80k/i);
  assert.throws(() => questions.resolve({ need: 'topic' }, { topic: 'my password is hello' }));
  assert.equal(questions.spoken({ need: 'song' }, 'open chrome'), undefined);
});
test('10000 ambiguous answers never become a new action', () => {
  const d = questions.identify('set volume');
  for (let i = 0; i < 10000; i++) assert.throws(() => questions.resolve(d, { volume: i + ' then send' }));
});
test('evidence distinguishes partial reports from verified changes and syntax errors', () => {
  assert.equal(evidence.outcome({ steps: [{ status: 'completed' }] }), 'partial');
  assert.equal(evidence.outcome({ steps: [{ status: 'uncertain' }] }), 'uncertain');
  assert.throws(() => evidence.syntax('broken.js', 'const = true'));
  assert.equal(evidence.syntax('ok.js', 'throw Error("never run")'), true);
});
