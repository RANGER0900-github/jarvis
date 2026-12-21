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
