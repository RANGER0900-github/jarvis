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
test('activity learns allowlisted app transitions only, expires and enforces cooldown', () => {
  const { Patterns, permitted, quiet } = require('../src/awareness');
  let rows = [];
  const patterns = new Patterns({
    patterns: (x) => (x ? (rows = structuredClone(x)) : structuredClone(rows)),
  });
  assert.equal(permitted({ access: 'full' }), false);
  assert.equal(quiet({ awareness: true }, { quiet: true }), true);
  let now = Date.now();
  for (let i = 0; i < 3; i++) {
    patterns.sample('Paint', now);
    patterns.sample('Notepad', now + 10000);
    patterns.sample('private window title', now + 14000);
    now += 360000;
  }
  assert.equal(rows.length, 1);
  assert.equal(patterns.sample('Paint', now).mode, 'suggest');
  patterns.configure('Paint', 'Notepad', 'auto');
  const trigger = patterns.sample('Paint', now + 20000);
  assert.equal(trigger.mode, 'auto');
  assert.ok(patterns.claim(trigger, now + 30000));
  assert.equal(patterns.claim(trigger, now + 30000), false);
  assert.deepEqual(patterns.list(now + 31 * 86400000), []);
});
test('focus, speech style, notification limits and disabling suggestions', () => {
  const { command, direction, tone } = require('../src/personality');
  const { suggest } = require('../src/initiative');
  assert.equal(command('focus mode for two hours', 0).focusUntil, 7200000);
  assert.match(direction({ personality: 'professional', noSir: true }), /professional.*honorifics/);
  assert.equal(tone({ tone: 'calm', adaptiveVoice: true }, true), 'gentle');
  const now = +new Date(2026, 1, 5, 15);
  const ctx = { now, activeSince: now - 3600000, idleSeconds: 4 };
  for (const config of [{ breaks: false }, { quietStart: 14, quietEnd: 16 }])
    assert.equal(suggest({ ...ctx, settings: { proactive: true, ...config } }), undefined);
});
test('goals are local, editable, isolated by project and checked on completion', async (t) => {
  const fs = require('node:fs'),
    path = require('node:path'),
    os = require('node:os');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-goals-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const w = new (require('../src/workspace').Workspace)(root);
  const lib = new (require('../src/library').Library)(w);
  const { intent, run, goals } = require('../src/continuity');
  const ctx = {
    workspace: w,
    library: lib,
    settings: { projectTools: true },
    signal: new AbortController().signal,
    confirm: async () => true,
  };
  await run(intent('Add goal finish the landing page'), ctx);
  assert.equal(goals(w)[0].localOnly, true);
  assert.doesNotMatch(w.context('landing page'), /landing page/);
  w.select('Other', true);
  assert.equal(goals(w).length, 0);
  assert.equal((await run(intent('Continue last project'), ctx)).projects.length, 2);
  w.select('Default');
  await assert.rejects(run(intent('Complete goal landing'), { ...ctx, confirm: async () => false }));
  assert.equal(goals(w).length, 1);
  await run(intent('Complete goal landing'), ctx);
  assert.equal(goals(w).length, 0);
});
test('health reports omit paths, project text, endpoints and provider credentials', () => {
  const health = require('../src/health');
  const profile = { id: 'gemini', secret: 'never-show-secret', base: 'https://private.invalid' };
  const report = health.report({
    p: { profiles: { gemini: profile }, mic: true, project: 'private-name' },
    folder: __dirname,
    file: () => __filename,
    detected: {},
    cloud: {},
    mic: 'error',
    ready: true,
    queue: { warning: 'private-name' },
    routing: { status: () => ({ cooldown: 9 }) },
    connected: false,
    environment: {},
  });
  assert.doesNotMatch(JSON.stringify(report), /private-name|never-show-secret|private.invalid/);
  assert.match(report.detail, /Cooldown/);
  assert.equal(report.private, true);
  assert.doesNotMatch(health.category('http 401 never-show-secret'), /never-show-secret/);
});
test('design answers are data and cannot add scripts or remote references', () => {
  const result = questions.design({ title: '<script>alert(1)</script>', color: '#ff00ff' });
  assert.doesNotMatch(result.html, /<script>/);
  assert.throws(() => questions.design({ title: 'Test', image: 'https://example.com' }));
  assert.throws(() => questions.design({ title: 'Test', color: 'red; background:url(x)' }));
});
