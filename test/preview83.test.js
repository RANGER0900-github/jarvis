'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  { setImmediate: tick } = require('node:timers/promises');
const { Scheduler } = require('../src/jobs'),
  { Calendar } = require('../src/calendar'),
  { Library } = require('../src/library'),
  { edit } = require('../src/linked-edit');
const { parse, choose } = require('../src/conditions');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const settings = { autonomy: true, provider: 'offline', access: 'full' };
test('a waiting first branch does not strand work beyond slot 32', async () => {
  for (const n of [34, 100]) {
    const ids = [];
    const q = new Scheduler({
      settings,
      run: async (j, s) => {
        ids.push(s.id);
        return { text: 'ok' };
      },
    });
    const j = q.submit(
      ['check blah', ...Array.from({ length: n }, (_, i) => 'calculate ' + i + '+2')].join(' meanwhile '),
    );
    await tick();
    assert.equal(j.status, 'waiting');
    assert.equal(ids.length, n);
    assert.equal(q.resources.size, 0);
  }
});
test('a branch can pause and resume without replaying siblings', async () => {
  const ran = [];
  const q = new Scheduler({
    settings,
    run: async (j, s) => {
      ran.push(s.id);
      return { text: 'ok' };
    },
  });
  const j = q.submit('research tea meanwhile calculate 1+2');
  assert.match(q.branch('pause only the research'), /paused/);
  await tick();
  assert.deepEqual(ran, [1]);
  q.branch('resume research');
  await tick();
  assert.deepEqual(ran, [1, 0]);
  assert.equal(j.status, 'completed');
});
test('compound conditions use typed local facts and reject incomplete evidence', () => {
  const rule = parse(
    'If the total is below ₹8,000 and not (price is above INR 600 or duration is over 3 hours), show my calendar, otherwise calculate 1+1',
    settings,
  );
  const doc = {
    table: [
      ['Total', 'INR 7999'],
      ['Price', '₹600'],
      ['Duration', '180 minutes'],
    ],
  };
  assert.equal(choose(rule, doc).yes, true);
  doc.table[2][1] = '181 minutes';
  assert.equal(choose(rule, doc).yes, false);
  doc.table[0][1] = 'USD 7999';
  assert.equal(choose(rule, doc), undefined);
  assert.equal(
    choose(parse('If deadline is before 2030-01-01, show my calendar', settings), {
      table: [['Deadline', '2029-12-31']],
    }).yes,
    true,
  );
  assert.equal(parse('If total is below 9, delete my files', settings), undefined);
});
for (const scope of ['single', 'future', 'series'])
  test('linked ' + scope + ' edit persists and reverses across restart', (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'j83-')),
      vault = { open: (x) => x, seal: (x) => x },
      file = path.join(root, 'calendar.db');
    const l = new Library({ studioVault: vault, active: 'Default', root });
    let c = new Calendar(file, vault);
    t.after(() => {
      c.close();
      fs.rmSync(root, { recursive: true, force: true });
    });
    let e = c.save({ day: '2031-03-03', repeat: 'weekly', count: 6, title: 'Study', alerts: [] });
    const d = l.save({ event: e.id, title: 'Notes', kind: 'report', body: 'Keep' });
    e = c.save({ ...e, artifacts: [{ id: d.id, project: 'Default' }] });
    const act = (op, args = {}) =>
      edit(
        c,
        l,
        { project: 'Default', event: e.id, id: d.id, version: 1, rev: c.events.get(e.id).rev, op, ...args },
        (x) => x,
      );
    assert.equal(act('linkedPreview').recurring, true);
    act('linkedApply', {
      patch: { location: 'Room 2' },
      scope,
      occurrence: '2031-03-17',
      copies: [{ id: d.id, version: 1 }],
    });
    assert.equal(c.events.get(e.id).artifacts[0].id, d.id);
    if (scope !== 'series') {
      const child = [...c.events.values()].find((x) => x.id !== e.id);
      assert.equal(child.location, 'Room 2');
      assert.notEqual(child.artifacts[0].id, d.id);
      assert.equal(l.data(child.artifacts[0].id)[0].event, child.id);
    }
    c.close();
    c = new Calendar(file, vault);
    assert.equal(act('linkedPreview').undo, true);
    act('linkedUndo', { allowed: true });
    assert.equal(c.list(e.day, '2031-05-01').filter((x) => x.location).length, 0);
    act('linkedRedo', { allowed: true });
    assert.equal(
      c.list(e.day, '2031-05-01').filter((x) => x.location).length,
      { single: 1, future: 4, series: 6 }[scope],
    );
  });

test('earlier project budgets ask once and pin the selected revision', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ref83-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const workspace = { active: 'Default', root },
    library = new Library(workspace);
  for (const name of ['Race budget', 'Study budget'])
    library.save({ kind: 'report', title: name, body: 'saved' });
  library.reset();
  let selected;
  const a = new (require('../src/agent').Agent)({
    workspace,
    library,
    settings,
    models: {},
    show: async (d) => {
      selected = d;
    },
  });
  const j = a.queue.submit('Use that budget again');
  await tick();
  const s = j.steps[0];
  assert.equal(s.need, 'savedDocument');
  assert.equal(s.choices.length, 2);
  require('../src/dialogue').answer(a.queue, j, s, 1);
  await tick();
  assert.equal(j.status, 'completed');
  assert.equal(selected.id, s.reference.id);
});
test('checklist reorder keeps manual edits associated with the right row', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rows83-')),
    vault = { open: (x) => x, seal: (x) => x };
  const c = new Calendar(':memory:', vault),
    l = new Library({ active: 'Default', root });
  t.after(() => {
    c.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  let e = c.save({
    title: 'Trip',
    day: '2030-04-15',
    alerts: [],
    checklist: [{ text: 'Passport' }, { text: 'Tickets' }],
  });
  const { templates, refresh } = require('../src/connected');
  const base = templates(e)[1];
  const d = l.save({ ...base, event: e.id, binding: { slot: 1, base, rev: 1 } });
  d.table[1][0] = 'Passport and visa';
  l.save(d, d.id, 1);
  e = c.save({
    ...e,
    artifacts: [{ id: d.id, project: 'Default' }],
    checklist: [e.checklist[1], { ...e.checklist[0], done: true }],
  });
  refresh(l, e);
  assert.deepEqual(l.select(d.id).table.slice(1), [
    ['Tickets', 'Pending'],
    ['Passport and visa', 'Complete'],
  ]);
});

test('pending copies recover exactly once after Calendar commit and interrupted Studio write', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'outbox83-')),
    vault = { open: (x) => x, seal: (x) => x },
    file = path.join(root, 'calendar.db');
  const l = new Library({ studioVault: vault, active: 'Default', root });
  let c = new Calendar(file, vault);
  t.after(() => {
    c.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  let e = c.save({ day: '2031-03-03', repeat: 'weekly', title: 'Study', alerts: [] });
  const d = l.save({ event: e.id, title: 'Notes', kind: 'report', body: 'Keep' });
  e = c.save({ ...e, artifacts: [{ id: d.id, project: 'Default' }] });
  const store = l.store;
  l.store = () => {
    throw Error('disk full');
  };
  assert.throws(
    () =>
      edit(
        c,
        l,
        {
          op: 'linkedApply',
          scope: 'single',
          project: 'Default',
          id: d.id,
          event: e.id,
          rev: e.rev,
          version: 1,
          patch: { location: 'Library' },
          occurrence: '2031-03-17',
          copies: [{ id: d.id, version: 1 }],
        },
        (x) => x,
      ),
    /pending/,
  );
  l.store = store;
  c.close();
  c = new Calendar(file, vault);
  for (let i = 0; i < 2; i++) require('../src/series-edits').recover(c, l);
  assert.equal(l.list().length, 2);
  const child = [...c.events.values()].find((x) => x.id !== e.id);
  assert.equal(l.data(child.artifacts[0].id)[0].body, 'Keep');
});
