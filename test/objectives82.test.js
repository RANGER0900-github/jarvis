'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { setImmediate: tick } = require('node:timers/promises');
const { Calendar, between } = require('../src/calendar');
const { Scheduler } = require('../src/jobs');
const { Agent } = require('../src/agent');
const { Library } = require('../src/library');
const { edit } = require('../src/linked-edit');
const { expand } = require('../src/autonomy');
const { choose, parse } = require('../src/conditions');
const settings = { provider: 'offline', access: 'full', projectTools: true, autonomy: true, calendar: true };
const vault = { seal: (x) => x, open: (x) => x };
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'j82-'));
  const workspace = { root, active: 'Default', studioVault: vault };
  const c = new Calendar(':memory:', vault),
    l = new Library(workspace);
  t.after(() => {
    c.close();
    fs.rmSync(root, { force: true, recursive: true });
  });
  return { workspace, c, l };
}
test('Scoped clarification allows independent work and holds the join', async () => {
  let ran = [];
  const q = new Scheduler({
    settings,
    run: async (j, s) => {
      ran.push(s.id);
      return { text: 'fixture', verified: true, evidence: 'fixture' };
    },
  });
  const j = q.submit('research tea meanwhile check blah and finally set a timer for 3 minutes');
  await tick();
  assert.deepEqual(ran, [0]);
  assert.equal(j.status, 'waiting');
  assert.equal(j.steps.at(-1).status, 'queued');
  const blocked = q.submit('research tea meanwhile check blah without sharing');
  await tick();
  assert.equal(blocked.scopedClarification, undefined);
  assert.deepEqual(ran, [0]);
});
test('Conditional evaluation rejects mixed units, duplicates, unsupported effects and malformed amounts', () => {
  const rule = parse('If the total is below 5000, show my calendar, otherwise calculate 1+2', settings);
  assert.equal(choose(rule, { table: [['Total', 5000]] }).branch.scope, 'utility');
  assert.equal(choose(rule, { table: [['Total', 4999.99]] }).branch.scope, 'calendar');
  for (const table of [
    [['Total', 'USD 4']],
    [],
    [
      ['total', 1],
      ['Total', 2],
    ],
    [['Total', '']],
    [['Total', 1, 2]],
  ])
    assert.equal(choose(rule, { table }), undefined);
  for (const text of ['send it to Alex', 'delete a note', 'show my calendar then run a scan'])
    assert.equal(parse('If 2 is below 4, ' + text, settings), undefined);
});
test('Queued conditions read only the pinned revision, fail closed after edits', async (t) => {
  const { workspace, l } = fixture(t);
  const doc = l.save({
    kind: 'table',
    title: 'Quote',
    table: [
      ['Name', 'Cost'],
      ['Total', '23'],
    ],
  });
  let calls = 0;
  const a = new Agent({
    workspace,
    library: l,
    settings,
    models: {},
    context: () => ({
      calendar: {
        command: async () => {
          calls++;
          return { text: 'shown', verified: true, evidence: 'fixture' };
        },
      },
    }),
  });
  const q = 'If the total is below 50, show my calendar';
  const j = a.queue.submit(q);
  await tick();
  assert.equal(j.status, 'completed');
  assert.equal(calls, 1);
  const changed = a.queue.submit(q);
  l.save({ ...doc, title: 'Different' }, doc.id, doc.version);
  await tick();
  assert.equal(changed.status, 'waiting');
  assert.equal(calls, 1);
});
test('Model sees only placeholders and cannot inject extra actions', async () => {
  const q = 'Survey "sample subject" in 2031';
  const p = { ...settings, provider: 'ollama', profiles: { ollama: { id: 'ollama' } } };
  let calls = 0;
  const result = await expand(
    { objective: q },
    p,
    {
      ask: async (prompt, opts) => {
        assert.ok(opts.isolated);
        assert.doesNotMatch(prompt, /sample subject|2031/);
        const quote = calls++ ? 'Survey [slot-0] in [slot-1]' : 'Open chrome';
        return { text: JSON.stringify([{ quote, kind: 'research', deps: [] }]) };
      },
    },
    { confirm: async () => true, check() {}, stage() {} },
  );
  assert.equal(result[0].data.query, q);
  assert.equal(calls, 2);
});
test('Linked changes preserve unchecked data and reject stale revisions, hidden fields and DST gaps', (t) => {
  const { c, l } = fixture(t);
  let e = c.save({ title: 'Trip', day: '2030-01-12', notes: 'Keep', alerts: [], zone: 'America/New_York' });
  const doc = l.save({ kind: 'report', title: 'Plan', event: e.id });
  e = c.save({ ...e, artifacts: [{ id: doc.id, project: 'Default' }] });
  const arg = { op: 'linkedApply', project: 'Default', id: doc.id, version: 1, event: e.id, rev: e.rev };
  const apply = (patch) => edit(c, l, { ...arg, patch }, (x) => x);
  assert.throws(() => apply({ deleted: true }));
  assert.throws(() => apply({ day: '2030-03-10', end: '2030-03-10', time: '02:30' }));
  const rev = apply({ location: 'Start', checklist: [{ text: 'Pack', done: false }] });
  assert.equal(c.events.get(e.id).notes, 'Keep');
  assert.throws(() => apply({ location: 'Elsewhere' }), /changed/);
  assert.throws(() => edit(c, l, { ...arg, op: 'linkedUndo', rev }, (x) => x), /unavailable/);
  edit(c, l, { ...arg, op: 'linkedUndo', rev, allowed: true }, (x) => x);
  assert.equal(c.events.get(e.id).location, '');
  l.workspace.private = true;
  assert.throws(() => edit(c, l, { ...arg, op: 'linkedPreview' }, (x) => x));
});
test('Indexed month matches uncached expansion across updates, DST, removal and rollback', (t) => {
  const { c } = fixture(t);
  const from = '2030-03-01',
    to = '2030-04-10';
  const check = () =>
    assert.deepEqual(
      c.list(from, to),
      [...c.events.values()]
        .filter((x) => !x.deleted)
        .flatMap((x) => between(x, from, to))
        .sort((a, b) => a.start - b.start),
    );
  const base = { title: 'Workshop', zone: 'America/New_York', day: '2030-02-01', alerts: [] };
  const e = c.save(base);
  check();
  for (const time of ['01:30', '02:30', '23:45', '']) c.save({ ...base, time, repeat: 'daily' });
  c.save({ ...base, end: '2030-04-01' });
  check();
  const moved = c.save({ ...e, day: from, end: from });
  check();
  assert.throws(() =>
    c.atomic(() => {
      c.save(moved, true);
      throw Error('rollback');
    }),
  );
  check();
  c.save(moved, true);
  check();
});
test('Encrypted pending collection survives failure before first save, never rebuilds deleted results', async (t) => {
  const { l, workspace } = fixture(t);
  const ctx = {
    workspace,
    library: l,
    settings: { ...settings, provider: 'other' },
    signal: AbortSignal.timeout(10000),
    show() {},
    stage() {},
  };
  const { run } = require('../src/collection');
  let fail = true;
  t.mock.method(require('../src/flows'), 'run', async (item, ctx) => {
    if (fail) throw Error('offline');
    ctx.library.save({ kind: 'report', body: item.query });
  });
  await assert.rejects(run(['private guide', 'budget'], ctx), /No artifacts/);
  assert.doesNotMatch(fs.readFileSync(l.file('unfinished-collections'), 'utf8'), /private guide/);
  fail = false;
  const result = await run([], { ...ctx, library: new Library(workspace) });
  assert.equal(result.artifacts.length, 2);
  l.remove(result.artifacts[0].id);
  await assert.rejects(run([], ctx), /No unfinished/);
});
test('Independent drafts must match a locally recognized document operation', () => {
  const { split, compile } = require('../src/autonomy');
  const q = 'Research transit meanwhile prepare a guide to cycling';
  const steps = compile(q, split(q), settings);
  assert.deepEqual(steps[1].deps, [0]);
  assert.equal(steps[1].data.action, 'guide');
  assert.throws(() => compile('Open chrome', [{ quote: 'Open chrome', kind: 'draft', deps: [] }], settings));
});
test('Retry links only missing event documents and verifies the event before writing', async (t) => {
  const { workspace, l } = fixture(t);
  const { run } = require('../src/collection');
  const event = { id: 'trip', title: 'Trip', day: '2031-01-03', rev: 1, links: [], checklist: [] };
  let linked = false;
  const ctx = {
    workspace,
    library: l,
    signal: AbortSignal.timeout(10000),
    settings: { ...settings, provider: 'other' },
    show() {},
    stage() {},
    calendar: {
      collectionEvent(id, docs) {
        assert.equal(id, 'trip');
        assert.equal(docs.length, 1);
        return event;
      },
      linkRecovered(e, docs) {
        assert.equal(e.id, 'trip');
        assert.equal(docs.length, 2);
        linked = true;
      },
    },
  };
  let fail = true;
  t.mock.method(require('../src/flows'), 'run', async (item, ctx) => {
    if (fail) throw Error('offline');
    ctx.library.save({ kind: 'report', body: item.query });
  });
  const first = await run(['checklist', 'guide'], { ...ctx, event });
  assert.equal(first.status, 'partial');
  fail = false;
  const result = await run([], ctx, async () => true);
  assert.equal(result.status, 'verified');
  assert.equal(linked, true);
});
