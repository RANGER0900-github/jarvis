'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { Workspace } = require('../src/workspace'),
  { Library, summarize } = require('../src/library');
const { pack, checkpoint, safe, budget } = require('../src/context');
test('checkpoints stay inside their project and respect edits and deletion', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-ctx-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const w = new Workspace(dir),
    lib = new Library(w),
    turns = [
      { role: 'user', content: 'Test' },
      { role: 'assistant', content: 'Okay' },
    ];
  checkpoint(lib, 'one', 'current', turns);
  assert.deepEqual(checkpoint(lib, 'one', 'current'), turns);
  assert.equal(checkpoint(lib, 'two', 'current'), undefined);
  const first = w.active;
  w.active = 'Other';
  assert.equal(checkpoint(lib, 'one', 'current'), undefined);
  w.active = first;
  lib.remember('one', 'edited');
  assert.equal(checkpoint(lib, 'one', 'current'), undefined);
  checkpoint(lib, 'one', 'current', turns);
  lib.forget();
  assert.equal(checkpoint(lib, 'one', 'current'), undefined);
});
test('duplicate exchanges shrink as intact pairs and newest constraints survive', () => {
  const turns = [
    { role: 'user', content: 'My budget is 65000' },
    { role: 'assistant', content: 'Yes' },
  ];
  const result = pack(Array(80).fill(turns).flat(), 1000);
  assert.deepEqual(result.rest, turns);
  assert.doesNotMatch(summarize('User · My budget is 80000', turns), /80000/);
  assert.equal(budget({ windows: { tiny: 4096 } }, {}, 'tiny'), 3072);
  assert.equal(safe('api key is sample'), false);
  assert.equal(safe('read my clipboard'), false);
});
test('transfer briefs replace corrected limits, remove identifiers and reject private requests', () => {
  const { brief, capabilities } = require('../src/brief');
  const a = brief(null, 'Find a laptop', 'See https://example.org/test?a=b or ask x@example.org');
  assert.doesNotMatch(JSON.stringify(a), /example/);
  const b = brief(brief(a, 'budget 80000', 'ok'), 'budget 65000', 'ok');
  assert.equal(b.constraints.budget, 'budget 65000');
  assert.equal(brief(a, 'read my clipboard', 'ok'), null);
  assert.deepEqual(
    capabilities(
      [{ name: 'models/small', inputTokenLimit: 4096, input_modalities: ['video'] }],
      'gemini',
    ).get('small'),
    { window: 4096, media: ['video'] },
  );
});
test('model-planned searches are constrained to known read-only angles', async () => {
  const { validate, strategy } = require('../src/strategy');
  for (const raw of [
    '["send"]',
    '["primary","primary"]',
    '["__proto__"]',
    '[{"tool":"send"}]',
    '["https://example.com"]',
  ])
    assert.throws(() => validate(raw));
  const ctx = {
    signal: new AbortController().signal,
    settings: { profiles: { gemini: {} }, provider: 'gemini' },
    models: { ask: async () => ({ text: '["data","cost"]' }) },
    confirm: async () => true,
  };
  assert.deepEqual(await strategy(ctx, 'power costs'), ['data', 'cost']);
  ctx.confirm = async () => false;
  assert.deepEqual(await strategy(ctx, 'power costs'), []);
});
test('local learning suggests validated steps on the third success and skills roll back', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-ctx-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lib = new Library(new Workspace(dir));
  const lines = ['set volume to 20 percent', 'set a timer for five minutes'];
  assert.equal(lib.learn(lines, 0), undefined);
  assert.equal(lib.learn(lines, 65000), undefined);
  assert.deepEqual(lib.learn(lines, 130000).lines, lines);
  assert.equal(lib.workspace.routines().length, 0);
  lib.skill({ name: 'audit', instructions: 'v1' });
  lib.skill({ name: 'audit', instructions: 'v2' });
  for (let i = 0; i < 3; i++) lib.skillOutcome('audit', false);
  assert.equal(lib.skills()[0].failures, 3);
  lib.restoreSkill('audit');
  assert.equal(lib.skills()[0].instructions, 'v1');
});
test('learning preserves the player volume target', () => {
  const seq = require('../src/tasks').sequence('play Yellow and set volume to 20 percent');
  const result = require('../src/router').routine(seq.lines);
  assert.deepEqual(result[1].action, seq.steps[1].action);
});
test('progress uses live counts, avoids repeated status and respects feedback', () => {
  const { progress, command } = require('../src/personality');
  const v = { title: 'Checking', progress: { count: 3, total: 8 } };
  const first = progress({}, v);
  assert.match(first.text, /3 of 8/);
  assert.equal(progress({}, v, first.signature), undefined);
  assert.equal(command('kam bola karo', 0, { frequency: 2 }).frequency, 1);
  assert.equal(command('check in more often', 0, { frequency: 6 }).frequency, 6);
  assert.equal(require('../src/continuity').intent('wahi continue karo').when, 'last');
});
test('new desktop recovery records use the injected vault', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-ctx-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const lib = new Library(new Workspace(dir));
  const turns = [
    { role: 'user', content: 'unique marker' },
    { role: 'assistant', content: 'Ok' },
  ];
  lib.vault = {
    seal: (s) => Buffer.from(s).toString('base64'),
    open: (s) => Buffer.from(s, 'base64').toString(),
  };
  checkpoint(lib, 'session', 'summary', turns);
  assert.ok(!fs.readFileSync(path.join(lib.dir(), 'history.sqlite')).includes('unique marker'));
  assert.deepEqual(checkpoint(lib, 'session', 'summary'), turns);
});
test('relevant older turns stay paired while the last three exchanges are protected', () => {
  const history = Array.from({ length: 24 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user',
    content: i === 4 ? 'ceramic glaze' : 'message ' + i,
  }));
  const selected = require('../src/context').select(history, 'Which glaze?');
  assert.deepEqual(selected, [history[4], history[5], ...history.slice(-6)]);
  assert.equal(history.length, 24);
});
