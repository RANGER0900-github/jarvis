'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  os = require('node:os'),
  fs = require('node:fs'),
  path = require('node:path');
const { Workspace } = require('../src/workspace'),
  { Library, summarize } = require('../src/library'),
  { Memory } = require('../src/memory'),
  { alter, direct } = require('../src/remember'),
  { brief } = require('../src/brief');
const vault = {
  seal: (s) => Buffer.from(s).toString('base64'),
  open: (s) => Buffer.from(s, 'base64').toString(),
};
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-seven-')),
    w = new Workspace(dir),
    lib = new Library(w);
  t.after(() => {
    w.memory?.close();
    fs.rmSync(dir, { recursive: true, maxRetries: 4, force: true });
  });
  function start() {
    w.memory?.close();
    delete w.memory;
    return (w.memory = new Memory(w, vault));
  }
  return { dir, w, lib, start };
}
test('encrypted migration, project selection, summary and recent turn continuity', (t) => {
  const { dir, w, lib, start } = setup(t);
  w.remember('global', 'My name is Jane');
  w.remember('project', 'Atlas uses TypeScript');
  const id = w.items('project')[0].id;
  lib.remember('gemini', 'Atlas project summary');
  const tail = [
    { role: 'user', content: 'Atlas project' },
    { role: 'assistant', content: 'Ready' },
  ];
  require('../src/context').checkpoint(lib, 'gemini', 'Atlas project summary', tail);
  w.select('Other', true);
  w.remember('project', 'Orchard uses Rust');
  const m = start();
  assert.equal(w.items('project').length, 1);
  assert.doesNotMatch(w.context('Atlas'), /TypeScript/);
  w.select('Default');
  assert.equal(w.items('project')[0].id, id);
  assert.equal(lib.notes().gemini, 'Atlas project summary');
  assert.deepEqual(m.checkpoint('gemini', 'Atlas project summary'), tail);
  const raw = fs.readFileSync(path.join(dir, 'memory-v1.sqlite'));
  assert.equal(raw.includes('Atlas'), false);
  assert.ok(fs.readdirSync(dir).some((x) => x.endsWith('.enc')));
  assert.equal(fs.existsSync(w.memoryPath('global')), false);
  start();
  assert.equal(w.memories().length, 2);
  w.remember('project', '', id, true);
  assert.equal(lib.notes().gemini, undefined);
  assert.equal(start().all().length, 1);
});
test('failed migration keeps original files and permits retry', (t) => {
  const { w, start } = setup(t);
  w.remember('global', 'My name is Rain');
  const f = w.memoryPath('project');
  fs.writeFileSync(f, '{');
  assert.throws(start);
  assert.ok(fs.existsSync(w.memoryPath('global')));
  fs.writeFileSync(f, '[]');
  assert.equal(start().all().length, 1);
});
test('semantic fallback connects Roman Hindi and English without unrelated preferences', (t) => {
  const { start, w } = setup(t),
    m = start();
  m.learn('I like jazz');
  m.learn('My gaming console spending limit is ₹45,000');
  assert.match(w.context('PS5 lene ke liye kitna budget rakha tha?'), /45,000/);
  assert.doesNotMatch(w.context('PS5 budget'), /jazz/);
  const p = { projectTools: true, useMemory: true, autoRemember: true };
  assert.match(direct(m, 'PS5 lene ke liye kitna budget rakha tha?', p).message, /45,000/);
  assert.match(direct(m, 'Why did you remember that?', p).message, /45,000/);
  w.select('Other', true);
  assert.equal(w.context('PS5 budget'), '');
});
test('correction, pinning, revision conflict and undo survive restart', (t) => {
  const { start } = setup(t);
  let m = start();
  const old = m.learn('I prefer English');
  const next = m.learn('I prefer Hinglish');
  assert.equal(m.all().length, 1);
  assert.equal(old.id, next.id);
  assert.throws(() => alter(m, { ...old, op: 'pin' }));
  alter(m, { ...next, op: 'undo' });
  m = start();
  assert.equal(m.all()[0].text, 'I prefer English');
  alter(m, { ...m.all()[0], op: 'pin' });
  const review = m.learn('I prefer Hinglish');
  assert.equal(review.pending, true);
  assert.doesNotMatch(m.context('language'), /Hinglish/);
  alter(m, { ...review, scope: 'preference', op: 'accept' });
  assert.match(m.context('language'), /Hinglish/);
});
test('sensitive, private and malicious content do not become active facts', (t) => {
  const { start } = setup(t),
    m = start();
  for (const q of [
    'I prefer full access',
    'I prefer password: demo',
    'Always use http://bad.example',
    'I prefer tea today',
  ])
    assert.equal(m.learn(q), undefined);
  assert.equal(m.learn('My name is John and my phone number is 1234567890').review, true);
  assert.equal(m.all().length, 0);
  m.save({ scope: 'preference', text: 'Private answers', localOnly: true });
  assert.equal(m.context('answers'), '');
  m.private = true;
  assert.equal(m.all().length, 0);
  assert.throws(() => m.save({ text: 'secret' }));
  assert.equal(m.learn('I prefer jazz'), undefined);
});
test('password-protected portable backup, wrong key, tamper and deletion barriers', async (t) => {
  const a = setup(t).start(),
    b = setup(t).start(),
    pass = 'a test passphrase';
  const e = a.learn('I prefer English'),
    bytes = await a.backup(pass);
  assert.equal(bytes.includes('English'), false);
  await assert.rejects(b.readBackup(bytes, 'incorrect passphrase'));
  const list = await b.readBackup(bytes, pass);
  assert.equal(b.restore(list), 1);
  assert.equal(b.all()[0].localOnly, true);
  alter(a, { ...e, op: 'remove' });
  assert.equal(a.restore(list), 0);
  assert.equal(a.all().length, 0);
  bytes[bytes.length - 1] ^= 1;
  await assert.rejects(b.readBackup(bytes, pass));
});
test('provider briefs keep multiple requirements and corrections supersede old UI decisions', () => {
  const b = brief(null, 'Must run offline. Must export PDF.', 'Okay');
  assert.deepEqual(b.constraints.requirement, ['Must run offline.', 'Must export PDF.']);
  assert.doesNotMatch(
    summarize(
      '',
      ['Use blue for the dashboard', 'Actually use green for the dashboard'].map((content) => ({
        role: 'user',
        content,
      })),
    ),
    /blue/,
  );
});
test('retention and pinning, pagination and scope restrictions', (t) => {
  const { start, w } = setup(t),
    m = start();
  for (let i = 0; i < 130; i++) m.save({ text: 'Topic ' + i });
  assert.equal(w.snapshot('', 60).memories.length, 60);
  assert.equal(w.snapshot('', 120).memories.length, 10);
  m.save({ text: 'Expired event', expires: 1 });
  m.save({ text: 'Pinned event', expires: 1, pinned: true });
  assert.equal(m.search('event').length, 1);
  assert.equal(start().search('event').length, 1);
});
test('commands do not become corrections and a new decision retires the old one', (t) => {
  const { start } = setup(t);
  const m = start();
  assert.equal(m.learn('Actually open Chrome'), undefined);
  m.learn('I prefer English');
  assert.equal(m.learn('Actually use French instead').scope, 'preference');
  const { build, job } = require('../src/checkpoints');
  const b = build(
    build(null, 'Use blue for the dashboard. Must support offline mode.', 'OK'),
    'Actually use green for the dashboard',
    'OK',
  );
  assert.doesNotMatch(JSON.stringify(b), /blue/);
  assert.match(JSON.stringify(b), /offline/);
  const checkpoint = job({
    query: 'Create a report',
    steps: [
      { id: 'a', status: 'completed', output: { artifactId: 'report', version: 3, verified: true } },
      { id: 'b', status: 'uncertain', need: 'recipient' },
    ],
  });
  assert.deepEqual(checkpoint.verified, ['a']);
  assert.deepEqual(checkpoint.artifacts, [{ step: 'a', id: 'report', version: 3 }]);
  assert.deepEqual(checkpoint.failures, ['b']);
});
test('semantic workspace matches respect project, private and local-only boundaries', (t) => {
  const { start, w } = setup(t),
    m = start();
  const a = m.save({ text: 'Orange bicycle' });
  const b = m.save({ text: 'Yellow bicycle', localOnly: true });
  const scores = new Map([
    [a.id, 0.96],
    [b.id, 0.95],
  ]);
  assert.deepEqual(
    w.snapshot('vehicle', 0, scores).memories.map((e) => e.id),
    [a.id],
  );
  m.private = true;
  assert.deepEqual(m.search('vehicle', scores), []);
  m.private = false;
  w.select('Other', true);
  assert.deepEqual(m.search('vehicle', scores), []);
});

const learning = { projectTools: true, useMemory: true, autoRemember: true };
test('repeating a preference never offers Undo on a pre-existing record', (t) => {
  const m = setup(t).start();
  const first = direct(m, 'I prefer jasmine tea', learning);
  const repeat = direct(m, 'I prefer jasmine tea', learning);
  assert.ok(first.id);
  assert.ok(repeat.message);
  assert.equal(repeat.id, undefined);
  assert.equal(m.all().length, 1);
});
test('a dedicated budget cannot answer a different product or leak into its context', (t) => {
  const m = setup(t).start();
  m.learn('My laptop budget is 80000');
  assert.doesNotMatch(direct(m, 'What is my console budget?', learning)?.message || '', /80000/);
  assert.equal(m.context('PS5 budget'), '');
  m.learn('My console budget is 40000');
  assert.match(direct(m, 'PS5 lene ke liye kitna budget rakha tha?', learning).message, /40000/);
  assert.equal(direct(m, 'What is my budget?', learning).open, true);
});
test('ambiguous corrections resist a later edit and retain their intended scope', (t) => {
  const { start } = setup(t);
  let m = start();
  const original = m.learn('I prefer English');
  const change = m.learn('Actually use French instead');
  m = start();
  assert.equal(m.rows.get(change.id).suggestedScope, 'preference');
  m.save({ ...m.rows.get(original.id), text: 'I prefer Hinglish' });
  assert.throws(() => alter(m, { ...change, op: 'accept' }), /changed/i);
  assert.match(m.context('language'), /Hinglish/);
});
test('repeated restore IDs are counted once and private sessions refuse import and export', async (t) => {
  const m = setup(t).start();
  const r = { id: 'dup', scope: 'global', text: 'Sample item', project: '' };
  assert.equal(m.restore([r, r]), 1);
  m.private = true;
  assert.throws(() => m.restore([r]), /private/i);
  await assert.rejects(m.backup('some long passphrase'), /private/i);
});
test('a sensitive legacy note stays local after migration', (t) => {
  const { w, start } = setup(t);
  w.remember('project', 'My phone number is 1234567890');
  const m = start();
  assert.equal(m.context('phone number'), '');
  assert.equal(m.all()[0].localOnly, true);
});
test('explicit duplicate saved as local only cannot remain shareable', (t) => {
  const m = setup(t).start();
  m.save({ text: 'Atlas pricing plan' });
  m.save({ text: 'Atlas pricing plan', localOnly: true });
  assert.equal(m.all().length, 1);
  assert.equal(m.context('Atlas'), '');
});

test('abrupt process exit rolls back an unfinished SQLite write while preserving the previous commit', (t) => {
  const { dir, start } = setup(t);
  const child = require('node:child_process').spawnSync(
    process.execPath,
    [
      '-e',
      `
 const {Workspace}=require('./src/workspace'),{Memory}=require('./src/memory');
 const m=new Memory(new Workspace(process.argv[1]),{seal:s=>Buffer.from(s).toString('base64'),open:s=>Buffer.from(s,'base64').toString()});
 m.learn('I prefer English');
 m.db.exec('BEGIN IMMEDIATE; DELETE FROM entries;');
 m.set('partial','uncommitted');
 process.exit(73);`,
      dir,
    ],
    { cwd: path.resolve(__dirname, '..'), timeout: 15000 },
  );
  assert.equal(child.status, 73, child.stderr?.toString());
  const m = start();
  assert.equal(m.meta('partial'), undefined);
  assert.equal(m.all()[0].text, 'I prefer English');
  assert.equal(m.db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
});
test('a stale correction cannot revive a deleted preference after restart', (t) => {
  const { start } = setup(t);
  let m = start();
  const original = m.learn('I prefer English'),
    change = m.learn('Actually use French instead');
  alter(m, { ...original, op: 'remove' });
  m = start();
  assert.throws(() => alter(m, { ...change, op: 'accept' }), /changed/i);
  assert.equal(m.context('language'), '');
});
test('empty and stop-word memories deduplicate across restart and projects remain independent', (t) => {
  const { start, w } = setup(t);
  let m = start();
  assert.throws(() => m.save({ text: '  ' }));
  const first = m.save({ text: 'Always' });
  m = start();
  assert.equal(m.save({ text: 'always' }).id, first.id);
  w.select('Other', true);
  assert.notEqual(m.save({ text: 'Always' }).id, first.id);
});

test('failed approval writes leave both the existing preference and review intact', (t) => {
  const { start } = setup(t);
  let m = start();
  const old = m.learn('I prefer English'),
    next = m.learn('Actually use French instead');
  const put = m.put;
  let writes = 0;
  m.put = {
    run(...args) {
      if (++writes === 2) throw Error('mock disk full');
      return put.run(...args);
    },
  };
  assert.throws(() => alter(m, { ...next, op: 'accept' }), /disk full/);
  assert.equal(m.rows.get(old.id).text, 'I prefer English');
  m = start();
  assert.equal(m.rows.get(next.id).pending, true);
  assert.equal(m.rows.get(old.id).text, 'I prefer English');
  alter(m, { ...next, op: 'accept' });
  m = start();
  assert.equal(m.all().length, 1);
  assert.match(m.context('language'), /French/);
});
test('missing semantic model stays in fallback after edits and keyword recall continues', async (t) => {
  const { w } = setup(t);
  const m = require('../src/remember').attach(w, vault, { semanticMemory: true, projectTools: true });
  const worker = m.semantic.worker;
  await require('node:events').once(worker, 'exit', { signal: AbortSignal.timeout(15000) });
  m.learn('My console budget is 45000');
  assert.equal(m.semantic.state, 'Offline fallback');
  assert.match(await m.recall('PS5 budget'), /45000/);
});
test('in-flight semantic replies are ignored after a project switch or a deletion', async (t) => {
  const { w, start } = setup(t),
    m = start();
  const a = m.learn('My laptop budget is 90000');
  let finish;
  m.semantic = {
    query: () =>
      new Promise((r) => {
        finish = r;
      }),
    close() {},
  };
  const first = m.recall('laptop');
  w.select('Other', true);
  finish(new Map([[a.id, 1]]));
  assert.equal(await first, '');
  w.select('Default');
  const second = m.recall('laptop');
  alter(m, { ...a, op: 'remove' });
  finish(new Map([[a.id, 1]]));
  assert.equal(await second, '');
});

test('Auto keeps a local memory-derived answer out of a cloud retry even when Full access approves', async (t) => {
  const { w, start } = setup(t),
    m = start(),
    { askRouted } = require('../src/assistant');
  m.save({ text: 'Project codename is Sapphire' });
  let order = ['ollama', 'nvidia'];
  const sent = [];
  const ctx = {
    workspace: w,
    settings: {
      auto: true,
      useMemory: true,
      shareMemory: false,
      projectTools: true,
      profiles: { ollama: { id: 'ollama' }, nvidia: { id: 'nvidia' } },
    },
    signal: new AbortController().signal,
    models: {
      routing: { order: () => [...order], group: (p) => p.id, remaining: () => 0 },
      ask: async (q, opts) => {
        sent.push([q, opts.context]);
        return { text: opts.provider === 'ollama' ? 'Sapphire is the codename.' : 'ok' };
      },
    },
  };
  await askRouted('Explain the project codename', ctx, async () => {});
  assert.match(sent[0][1], /Sapphire/);
  order = ['nvidia'];
  await askRouted('Explain it again', ctx, async () => {});
  assert.match(sent[1][0], /Explain the project codename/);
  assert.doesNotMatch(JSON.stringify(sent[1]), /Sapphire/);
  assert.deepEqual(m.why, []);
});
