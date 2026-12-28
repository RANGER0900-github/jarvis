'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { perform, reconcile, sha, diagnose, inspectSettings } = require('../src/recovery');
const { Journal, Scheduler } = require('../src/jobs');
const { proof, outcome, validateExport } = require('../src/evidence');
const { execFileSync, spawnSync } = require('node:child_process');
const item = { scope: 'desktop' },
  action = { op: 'volume', mode: 'set', value: 42 };
const ok = { text: 'ok', verified: true, evidence: 'observed level' };
const base = () => ({
  signal: new AbortController().signal,
  settings: { desktop: true, cloud: true },
  desktop: {
    nativeVerification: true,
    invoke: async () => ({ ...ok, endpoint: 'device', level: 10 }),
    run: async () => ok,
  },
});
test('completion requires evidence, including on the direct command path', async () => {
  for (const extra of [
    {},
    { status: 'running' },
    { status: 'accepted' },
    { status: 'failed' },
    { status: 'partial' },
  ])
    assert.equal(proof({}, { verified: true, ...extra }), null);
  const c = base();
  c.desktop.run = async () => ({ verified: true, text: 'Done.' });
  await assert.rejects(perform(item, action, c), /evidence/);
  assert.equal(diagnose(Error('permission revoked during timeout')).code, 'permission');
});
test('recheck binds device, project and current permission, undo binds old and new levels', async () => {
  const c = base();
  let previous;
  await perform(item, action, { ...c, rememberUndo: (p) => (previous = p) });
  assert.equal(previous.endpoint, sha('device'));
  assert.equal(await reconcile(previous, c), undefined);
  c.desktop.invoke = async () => ({ ...ok, endpoint: 'different', level: 42 });
  assert.equal(await reconcile(previous, c), undefined);
  await assert.rejects(perform(item, { ...action, value: 10 }, { ...c, undo: previous }), /Undo stopped/);
  c.desktop.invoke = async () => ({ ...ok, endpoint: 'device', level: 42 });
  assert.ok((await reconcile(previous, c)).verified);
  await perform(item, { ...action, value: 10 }, { ...c, undo: previous });
  c.desktop.invoke = async () => {
    c.settings.project = 'other';
    return ok;
  };
  await assert.rejects(perform(item, action, c), /disabled/);
  c.settings.desktop = false;
  await assert.rejects(reconcile(previous, c), /disabled/);
});
test('failure to persist blocks dispatch and private sessions bypass the ledger', async () => {
  let calls = 0;
  const c = base();
  c.desktop.run = async () => {
    calls++;
    return ok;
  };
  c.ledger = {
    put() {
      throw Error('ENOSPC');
    },
  };
  await assert.rejects(perform(item, action, c), /checkpoint/);
  assert.equal(calls, 0);
  await perform(item, action, { ...c, workspace: { private: true } });
  assert.equal(calls, 1);
});
test('abrupt process exit leaves a readable pending record without the raw endpoint', (t) => {
  const fs = require('node:fs'),
    path = require('node:path'),
    dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'jarvis-watch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'tmp.db');
  const child = spawnSync(process.execPath, [
    '-e',
    `const j=new (require('./src/jobs').Journal)(process.argv[1],{seal:v=>Buffer.from(v).toString('base64')});require('./src/recovery').perform({scope:'desktop'},{op:'volume',mode:'set',value:42},{settings:{desktop:true},ledger:j.ledger,signal:new AbortController().signal,desktop:{nativeVerification:true,invoke:async()=>({verified:true,endpoint:'personal-device',level:15}),run:()=>process.exit(91)}})`,
    file,
  ]);
  assert.equal(child.status, 91, child.stderr.toString());
  const j = new Journal(file, { open: (v) => Buffer.from(v, 'base64').toString() });
  try {
    const [record] = j.ledger.pending();
    assert.equal(record.plan.endpoint, sha('personal-device'));
    assert.ok(!fs.readFileSync(file).includes('personal-device'));
    j.ledger.remove(record.id);
    assert.deepEqual(j.ledger.pending(), []);
  } finally {
    j.close();
  }
});
test('cloud vision is opt-in, private mode stays local and a model hint cannot prove completion', async () => {
  const c = base(),
    page = { page: 'bluetooth' };
  let calls = 0;
  c.verifyCrop = async () => {
    calls++;
    return true;
  };
  c.desktop.invoke = async () => ({ preview: 'aGk=' });
  await inspectSettings(page, c, () => {});
  c.settings.verifyVision = true;
  await inspectSettings(page, { ...c, workspace: { private: true } }, () => {});
  assert.equal(calls, 0);
  await assert.rejects(
    inspectSettings(page, c, () => {}),
    /manually/,
  );
  assert.equal(calls, 1);
});
test('Settings capture script parses on PowerShell and fits the launch limit', () => {
  const source = require('../src/desktop').observationScript();
  assert.ok(source.length < 30000);
  const shell = process.platform === 'win32' ? 'powershell.exe' : process.env.JARVIS_TEST_PWSH;
  if (shell)
    execFileSync(
      shell,
      ['-NoProfile', '-Command', 'try{[void][scriptblock]::Create([Console]::In.ReadToEnd())}catch{exit 1}'],
      { input: source },
    );
});
test('Discord reconciliation only reads and requires original nonce, channel, recipient, author and body', async () => {
  const { Discord } = require('../src/connectors'),
    client = new Discord();
  const id = '123456789012345678',
    plan = { recipient: id, nonce: 'abc', channel: id, hash: sha('hello') };
  const m = { id, channel_id: id, nonce: 'abc', author: { id }, content: 'hello' };
  client.api = async (route, signal, body) => {
    assert.equal(body, undefined);
    return route === '/users/@me'
      ? { id, bot: true }
      : route.includes('messages')
        ? [m]
        : { id, type: 1, recipients: [{ id }] };
  };
  const lookup = () => client.lookup(plan, undefined, () => true);
  assert.equal((await lookup()).receipt, id);
  for (const key of ['channel_id', 'nonce', 'author', 'content']) {
    const original = m[key];
    m[key] = 'wrong';
    assert.equal(await lookup(), undefined);
    m[key] = original;
  }
  await assert.rejects(
    client.lookup(plan, undefined, () => false),
    /disabled/,
  );
});
test('only matching terminal Defender events resolve a running scan', () => {
  const j = {
    status: 'completed',
    steps: [{ status: 'completed', output: { scanId: 'abc', status: 'running' } }],
  };
  const q = { jobs: new Map([[1, j]]), save() {}, pump() {} };
  const finish = (scanId) =>
    Scheduler.prototype.resolveScan.call(q, { scanId, status: 'completed', verified: true });
  finish('wrong');
  assert.equal(outcome(j), 'running');
  finish('abc');
  assert.equal(outcome(j), 'verified');
  assert.equal(j.outcome, 'verified');
  const pending = {
    status: 'completed',
    steps: [{ status: 'completed', output: { scanId: 'def', status: 'running' } }],
  };
  q.jobs.set(2, pending);
  Scheduler.prototype.resolveScan.call(q, { scanId: 'def', status: 'expired', text: 'Check scan manually.' });
  assert.equal(pending.status, 'waiting');
  assert.equal(pending.outcome, 'uncertain');
  assert.equal(j.outcome, 'verified');
});
test('reopen generated Office containers and reject damaged or unrelated documents', async () => {
  const { slides, workbook } = require('../src/office');
  for (const [ext, bytes] of [
    ['pptx', await slides({ title: 'Example', body: 'content' })],
    ['xlsx', await workbook([['Example'], [123]])],
  ]) {
    await validateExport(bytes, ext, 'Example');
    await assert.rejects(validateExport(bytes, ext, 'Wrong content'));
    await assert.rejects(validateExport(bytes.subarray(0, 200), ext, 'Example'));
  }
  await assert.rejects(validateExport(null, 'pdf', 'Expected', async () => ({ text: 'Wrong document' })));
});
