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
