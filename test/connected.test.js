'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { Calendar, normalize, between } = require('../src/calendar');
const { parse, ics, parseICS, free } = require('../src/calendar-tools');
const { Library } = require('../src/library');
const { templates, refresh, inspect } = require('../src/connected');
const { DateTime: D, Settings } = require('luxon');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const vault = { seal: (x) => x, open: (x) => x };
const sample = {
  title: 'Private exhibition',
  day: '2035-01-03',
  time: '09:00',
  zone: 'UTC',
  alerts: [30, 0],
};
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'connected-'));
  const c = new Calendar(path.join(root, 'calendar.db'), vault);
  const workspace = { active: 'Default', root, studioVault: vault };
  const l = new Library(workspace);
  t.after(() => {
    if (c.db.isOpen) c.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  });
  return { c, l, workspace, root };
}
test('encrypted restore revives the same ID and excludes deleted and unused files', (t) => {
  const { c, l } = fixture(t),
    pass = 'backup test password';
  const f = c.addFile('ticket.pdf', Buffer.from('private ticket'), false);
  assert.equal(c.addFile('duplicate.pdf', Buffer.from('private ticket'), false).id, f.id);
  c.addFile('unused.pdf', Buffer.from('unused'), false);
  const e = c.save({ ...sample, files: [f] });
  const a = l.save({ ...templates(e)[0], event: e.id });
  const b = c.backup(pass, [{ id: a.id, rows: l.data(a.id), project: 'Default' }]);
  assert.ok(!b.includes(e.title));
  const tomb = c.save(e, true);
  assert.equal(c.inspect(c.backup(pass), pass).data.files.length, 0);
  l.remove(a.id);
  const { counts, data } = c.inspect(b, pass);
  assert.equal(counts.recover, 1);
  assert.equal(data.files.length, 1);
  assert.throws(() =>
    l.importDocuments(data.documents, () => {
      throw Error('disk full');
    }),
  );
  assert.equal(l.data(a.id).length, 0);
  l.importDocuments(data.documents, () => c.restore(b, pass));
  assert.equal(l.select(a.id).title, e.title);
  assert.equal(c.list(e.day, e.day)[0].id, e.id);
  assert.throws(() => c.purge(e.id, tomb.rev));
  assert.equal(c.file(f.id).name, 'ticket.pdf');
  b[b.length - 1] ^= 1;
  assert.throws(() => c.restore(b, pass));
});
test('permanent removal preserves shared tickets until last history reference disappears', (t) => {
  const { c } = fixture(t),
    f = c.addFile('ticket.pdf', Buffer.from('share'), false);
  const a = c.save({ ...sample, location: 'Park A', files: [f] });
  const b = c.save({ ...sample, location: 'Park B', files: [f] });
  assert.notEqual(a.id, b.id);
  c.purge(a.id, c.save(a, true).rev);
  assert.equal(c.file(f.id).name, 'ticket.pdf');
  c.save(c.save({ ...b, files: [] }), true);
  c.expire(Date.now() + 31 * 86400000);
  assert.throws(() => c.file(f.id));
});
test('Tokyo next day event blocks the equivalent UTC hour, with adjacent times still free', (t) => {
  const { c } = fixture(t);
  const old = Settings.defaultZone;
  try {
    Settings.defaultZone = 'UTC';
    c.save({ ...sample, day: '2035-01-04', zone: 'Asia/Tokyo', time: '00:30' });
    const slots = free(c, sample.day);
    assert(!slots.includes('15:30'));
    assert(slots.includes('14:30') && slots.includes('16:30'));
  } finally {
    Settings.defaultZone = old;
  }
});
test('crash after reminder claim is recoverable, confirmed presentation is durable', (t) => {
  const { root, c } = fixture(t);
  c.save({ ...sample, alerts: [0] });
  const now = Date.parse('2035-01-03T09:00:00Z');
  const r = c.poll(now, true)[0];
  c.close();
  const next = new Calendar(path.join(root, 'calendar.db'), vault);
  try {
    assert.equal(next.poll(now + 30000, true).length, 0);
    assert.equal(next.poll(now + 61000, true)[0].receipt, r.receipt);
    next.acknowledge([r.receipt]);
    assert.equal(next.poll(now + 130000, true).length, 0);
  } finally {
    next.close();
  }
});
test('weekly sets, intervals, exceptions, count and alerts round trip through iCalendar', (t) => {
  const { c } = fixture(t);
  const event = c.save({
    ...sample,
    day: '2030-01-07',
    weekdays: [1, 3],
    count: 4,
    repeat: 'weekly',
    interval: 2,
    except: ['2030-01-09'],
  });
  const [copy] = parseICS(ics([event]));
  assert.deepEqual(copy.alerts, [30, 0]);
  assert.deepEqual(
    between(normalize(copy), '2030-01-01', '2030-02-01').map((e) => e.occurrence),
    ['2030-01-07', '2030-01-21', '2030-01-23'],
  );
  assert.deepEqual(parseICS(ics([c.save({ ...sample, time: '', alerts: [] })]))[0].alerts, []);
});
test('calendar objectives preserve date intent and avoid accidental writes', () => {
  const now = new Date(2026, 10, 1, 12);
  const e = parse('I have a meeting every other Monday at 9 am', now).event;
  assert.equal(e.interval, 2);
  assert.equal(e.title, 'meeting');
  assert.equal(parse('Move the marathon to January 10', now).day, '2027-01-10');
  assert.equal(parse('Move the marathon to 1/10', now).op, 'show');
  assert.equal(parse('Meri marathon 3 January ko hai', now).event.day, '2027-01-03');
  assert.equal(parse('I have a meeting on January 3. Prepare everything', now).prepare, true);
});
test('migrated revision content is encrypted and refresh only changes generated cells', (t) => {
  const { c, l, workspace } = fixture(t);
  const e = c.save(sample),
    base = templates(e)[2];
  const old = new Library({ ...workspace, studioVault: null });
  const a = old.save({ ...base, event: e.id, binding: { slot: 2, rev: 1, base } });
  assert.notEqual(a.table, a.binding.base.table);
  assert(fs.readFileSync(l.file(a.id)).includes(e.title));
  const doc = l.select(a.id);
  assert(!fs.readFileSync(l.file(a.id)).includes(e.title));
  doc.table[1][1] = 'Collect registration';
  doc.table[2][0] = 'My override';
  l.save(doc, a.id, 1);
  const next = c.save({
    ...e,
    day: '2035-01-10',
    end: '2035-01-10',
    artifacts: [{ id: a.id, version: 2, project: 'Default', title: a.title }],
  });
  refresh(l, next);
  const x = l.select(a.id);
  assert.deepEqual(x.table[1], ['2035-01-03', 'Collect registration']);
  assert.equal(x.table[2][0], 'My override');
  assert.equal(x.binding.conflicts.length, 1);
  refresh(l, next);
  assert.equal(l.select(a.id).version, 3);
  assert.throws(() => inspect({ table: [['name', 'price'], ['one']] }));
});
test('bounded parallel collection retries only missing documents after restart', async (t) => {
  const { l, workspace } = fixture(t),
    flows = require('../src/flows');
  let concurrent = 0,
    max = 0,
    fail = true;
  const calls = [];
  t.mock.method(flows, 'run', async (item, ctx) => {
    calls.push(item.query);
    max = Math.max(max, ++concurrent);
    await new Promise((r) => setTimeout(r, 20));
    concurrent--;
    if (fail && item.query.includes('budget')) throw Error('provider unavailable');
    ctx.library.save({ kind: 'report', body: item.query });
  });
  const ctx = {
    workspace,
    library: l,
    stage() {},
    show() {},
    signal: AbortSignal.timeout(10000),
    settings: { projectTools: true },
  };
  const { run, parse } = require('../src/collection');
  const result = await run(['timeline', 'report', 'budget', 'guide'], ctx);
  assert.equal(max, 3);
  assert.equal(result.status, 'partial');
  assert.equal(l.list().length, 3);
  fail = false;
  const retry = await run(parse('resume collection'), { ...ctx, library: new Library(workspace) });
  assert.equal(calls.length, 5);
  assert.equal(retry.artifacts.length, 4);
  assert.equal(l.list().length, 4);
});
test('main router creates a connected collection, then reschedules without overwriting unrelated fields', async (t) => {
  const { l, root, workspace } = fixture(t);
  const settings = { provider: 'offline', projectTools: true, calendar: true };
  const ctx = {
    library: l,
    workspace,
    dataDir: root,
    vault,
    ready: true,
    settings,
    signal: AbortSignal.timeout(10000),
    stage() {},
    show() {},
    showCalendar() {},
    confirm: async () => true,
  };
  const api = (ctx.calendar = require('../src/calendar-host').service(() => ctx));
  const { execute, plan } = require('../src/router');
  try {
    const result = await execute(
      plan('I have an exhibition tomorrow at 10 am and prepare a checklist, a budget and a timeline'),
      ctx,
    );
    assert.equal(result.artifacts.length, 3);
    const [checklist, budget, timeline] = result.artifacts;
    const before = l.select(budget.id);
    const note = l.select(checklist.id);
    note.table[1][1] = 'Complete';
    l.save(note, note.id, note.version);
    const moved = await execute(plan('Move the exhibition to January 10'), ctx);
    assert.match(moved.text, /Updated exhibition/);
    assert.equal(l.select(timeline.id).table[3][0].slice(5), '01-10');
    assert.equal(l.select(checklist.id).table[1][1], 'Complete');
    assert.deepEqual(l.select(budget.id), before);
    settings.calendar = false;
    await assert.rejects(execute(plan('Move the exhibition to January 11'), ctx), /access/);
  } finally {
    api.close();
  }
});
test('future edits split a counted weekly series and DST fold requires a choice', (t) => {
  const { c } = fixture(t);
  const series = c.save({ ...sample, repeat: 'weekly', count: 4 });
  c.split({ ...series, occurrence: '2035-01-17', day: '2035-01-17', end: '2035-01-17', time: '11:00' }, true);
  assert.deepEqual(
    c.list('2035-01-01', '2035-02-01').map((x) => x.time),
    ['09:00', '09:00', '11:00', '11:00'],
  );
  const fall = { ...sample, day: '2031-11-02', time: '01:30', zone: 'America/New_York' };
  assert.throws(() => normalize(fall), /twice/);
  const instant = (fold) => between(normalize({ ...fall, fold }), fall.day, fall.day)[0].start;
  assert.equal(instant('later') - instant('earlier'), 3600000);
});
test('one research dependency supplies traceable evidence to both downstream documents', async (t) => {
  const { workspace, l } = fixture(t);
  const flows = require('../src/flows');
  let calls = 0;
  t.mock.method(flows, 'run', async (item, ctx) => {
    if (item.op === 'research') {
      calls++;
      return ctx.library.save({
        kind: 'research',
        sources: [{ title: 'Dataset', url: 'https://example.org', excerpt: 'Sample fact' }],
      });
    }
    assert.match(item.query, /Sample fact/);
    ctx.library.save({ kind: 'report', body: 'Sample fact [1]' });
  });
  const { parse, run } = require('../src/collection');
  const batch = parse('Research transit and create a report and a guide');
  const ctx = {
    workspace,
    library: l,
    settings: { projectTools: true, research: true },
    stage() {},
    show() {},
    signal: AbortSignal.timeout(5000),
  };
  const result = await run(batch, ctx);
  assert.equal(result.status, 'verified');
  assert.equal(calls, 1);
  for (const doc of result.artifacts.slice(1)) {
    const saved = l.select(doc.id);
    assert.equal(saved.derivedFrom.id, result.artifacts[0].id);
    assert.equal(saved.sources[0].title, 'Dataset');
  }
  ctx.settings.research = false;
  await assert.rejects(run(batch, ctx), /research/i);
});
test('event notes and link changes do not remove a snoozed alarm', (t) => {
  const { c } = fixture(t);
  const e = c.save({ ...sample, alerts: [] });
  c.snooze(e.id, e.day, 1);
  c.save({ ...e, notes: 'Bring a pen' });
  assert.equal(c.poll(Date.now() + 61000, true).length, 1);
});
test('fast weekly and daily expansion agrees with counted expansion across zones, gaps and exceptions', () => {
  for (const zone of ['UTC', 'Asia/Kolkata', 'America/New_York', 'Europe/Berlin', 'Australia/Lord_Howe']) {
    for (const repeat of ['daily', 'weekly']) {
      for (const time of ['', '02:30', '23:30']) {
        const e = normalize({
          title: 'Test',
          zone,
          repeat,
          time,
          day: '2031-03-01',
          end: '2031-03-02',
          duration: 130,
          except: ['2031-03-15'],
        });
        const times = (x) =>
          between(x, '2031-03-03', '2031-04-10').map(({ start, finish, through }) => [
            start,
            finish,
            through,
          ]);
        assert.deepEqual(times(e), times({ ...e, count: 90 }), zone + ' ' + time);
      }
    }
  }
});
test('sharing an expansion does not share event content', (t) => {
  const { c } = fixture(t);
  for (const title of ['First', 'Second']) c.save({ ...sample, title, repeat: 'weekly' });
  const rows = c.list('2035-01-01', '2035-01-25');
  assert.equal(rows.length, 8);
  assert.equal(rows.filter((x) => x.title === 'First').length, 4);
  assert.equal(rows.filter((x) => x.title === 'Second').length, 4);
});
