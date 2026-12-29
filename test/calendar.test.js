'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { Calendar, normalize, between, date } = require('../src/calendar');
const { free, parse, ics, parseICS } = require('../src/calendar-tools');
const { DateTime: D } = require('luxon');
const vault = { seal: (x) => x, open: (x) => x };
const sample = { title: '10K marathon', day: '2035-01-03', zone: 'Asia/Kolkata', time: '06:00' };
function open(t, file = ':memory:') {
  const c = new Calendar(file, vault);
  t.after(() => {
    if (c.db.isOpen) c.close();
  });
  return c;
}
test('calendar parser handles Roman Hindi, next year, recurring and explicit reminder routing', () => {
  const now = new Date(2026, 10, 1, 12);
  for (const s of ['3rd Jan 10K marathon', '3rd January ko meri 10K marathon hai']) {
    const v = parse(s, now).event;
    assert.equal(v.title, '10K marathon');
    assert.equal(v.day, '2027-01-03');
    assert.equal(v.time, '');
  }
  assert.equal(parse('Kal subah 7 baje gym', now).event.time, '07:00');
  assert.equal(parse('Har Monday coding class', now).event.repeat, 'weekly');
  assert.equal(parse('Kal subah nau baje meeting yaad dilana', now), undefined);
  assert.equal(parse('add meeting on 04/05', now).op, 'draft');
  assert.equal(parse('I might have a meeting tomorrow', now), undefined);
  assert.equal(parse('remind me 2 hours before marathon').minutes, 120);
});
test('sealed calendar, stale edit, rollback, undo, file dedup and alarm delivery across exit', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcal-'));
  t.after(() => {
    if (c?.db.isOpen) c.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  const file = path.join(dir, 'calendar.sqlite');
  let c = open(t, file);
  const e = c.save(sample);
  assert.equal(c.save(sample).id, e.id);
  const next = c.save({ ...e, location: 'finish line' });
  assert.throws(() => c.save(e), /changed/);
  assert.equal(c.undo(e.id, next.rev).location, '');
  assert.throws(() =>
    c.atomic(() => {
      c.save({ ...sample, title: 'x' });
      throw Error('disk');
    }),
  );
  assert.equal(c.events.size, 1);
  c.close();
  assert.ok(!fs.readFileSync(file).includes('marathon'));
  c = open(t, file);
  const due = +date(sample.day + 'T06:00', sample.zone) - 7 * 86400000;
  assert.equal(c.poll(due - 1).length, 0);
  assert.equal(c.poll(due).length, 1);
  c.close();
  c = open(t, file);
  assert.equal(c.poll(due).length, 0);
  assert.equal(c.poll(due + 7 * 86400000).length, 2);
});
test('recurrence preserves local time over DST, skips invalid dates and individual exceptions', () => {
  const e = normalize({
    ...sample,
    day: '2027-03-13',
    time: '08:00',
    repeat: 'daily',
    zone: 'America/New_York',
    except: ['2027-03-15'],
  });
  const rows = between(e, '2027-03-13', '2027-03-16');
  assert.equal(rows.length, 3);
  assert.equal(rows[1].start - rows[0].start, 23 * 3600000);
  assert.throws(
    () => normalize({ ...e, day: '2027-03-14', end: '2027-03-14', time: '02:30' }),
    /does not exist/,
  );
  const leap = normalize({ title: 'birthday', day: '2024-02-29', repeat: 'yearly' });
  assert.equal(between(leap, '2024-02-29', '2028-03-01').length, 2);
  assert.equal(
    between({ ...e, repeat: 'lastFriday' }, '2027-04-01', '2027-04-30')[0].occurrence,
    '2027-04-30',
  );
});
test('calendar exchange handles all-day, zoned events, repeats and no duplicate imports', (t) => {
  const c = open(t);
  const first = c.save({
    ...sample,
    repeat: 'weekly',
    links: ['https://example.org/race'],
    except: ['2035-01-10'],
  });
  const other = c.save({ ...sample, time: '', title: 'Travel', end: '2035-01-06' });
  const rows = parseICS(ics([first, other]));
  assert.equal(rows[0].time, '06:00');
  assert.equal(rows[0].zone, sample.zone);
  assert.equal(rows[1].end, '2035-01-06');
  assert.equal(rows[0].repeat, 'weekly');
  assert.equal(rows[0].except[0], '2035-01-10');
  for (const r of rows) c.save(r);
  assert.equal(c.events.size, 2);
  assert.throws(() => c.save({ ...sample, links: ['javascript:alert(1)'] }));
});
test('backup authentication, reminders, attachments and conflict-free availability', (t) => {
  const c = open(t),
    dest = open(t),
    pass = 'test passphrase';
  const f = c.addFile('race.pdf', Buffer.from('private content'), false);
  const e = c.save({ ...sample, zone: D.local().zoneName, time: '09:00', files: [f] });
  assert.ok(!free(c, e.day, 90).includes('08:00'));
  assert.ok(free(c, e.day).includes('10:00'));
  const b = c.backup(pass);
  assert.ok(!b.includes('private content'));
  assert.throws(() => dest.restore(b, 'wrong password'));
  dest.restore(b, pass);
  dest.restore(b, pass);
  assert.equal(dest.events.size, 1);
  assert.equal(dest.file(f.id).name, 'race.pdf');
});
test('calendar permission and private session protect scheduled changes', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcal-'));
  const ctx = {
    dataDir: dir,
    vault,
    settings: { calendar: true },
    workspace: {},
    ready: true,
    showCalendar() {},
  };
  const api = require('../src/calendar-host').service(() => ctx);
  t.after(() => {
    api.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  const op = { op: 'create', event: sample };
  await assert.rejects(
    api.command(op, ctx, async () => {
      ctx.settings.calendar = false;
    }),
    /access/,
  );
  ctx.settings.calendar = true;
  ctx.workspace.private = true;
  await assert.rejects(
    api.command(op, ctx, async () => {}),
    /access/,
  );
});
test('offline collections persist independent versioned artifacts and tabs', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jstudio-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const workspace = { active: 'Default', root };
  fs.mkdirSync(path.join(root, 'projects', 'Default'), { recursive: true });
  const lib = new (require('../src/library').Library)(workspace);
  const { parse, run } = require('../src/collection');
  const batch = parse('Build a checklist, a timeline and a budget');
  assert.equal(batch.length, 3);
  const r = await run(batch, {
    workspace,
    settings: { projectTools: true, provider: 'offline' },
    library: lib,
    signal: AbortSignal.timeout(10000),
    stage() {},
    show: async () => {},
  });
  assert.equal(r.artifacts.length, 3);
  assert.equal(lib.tabs(lib.active).length, 3);
  const old = lib.active;
  lib.save({ ...old, title: 'new title' }, old.id, old.version);
  assert.throws(() => lib.save(old, old.id, old.version), /changed/);
  assert.equal(lib.tabs(lib.active, { close: r.artifacts[1].id }).length, 2);
  assert.equal(lib.list().length, 3);
});

test('spoken venue and web links stay separate and tentative or cancelled plans never commit', () => {
  const now = new Date(2026, 10, 1, 12);
  const e = parse('January 3 marathon at Riverfront Park with website https://example.org/race', now).event;
  assert.equal(e.title, 'marathon');
  assert.equal(e.location, 'Riverfront Park');
  assert.deepEqual(e.links, ['https://example.org/race']);
  assert.equal(parse('My meeting tomorrow was cancelled', now), undefined);
  assert.equal(parse('What is my next event?', now).op, 'next');
  assert.equal(parse('Schedule a meeting on 3 January 2020', now).op, 'draft');
});
test('planning separates tasks by priority without changing a fixed appointment', (t) => {
  const c = open(t);
  const day = D.local().plus({ days: 2 }).toISODate();
  const fixed = c.save({ title: 'Doctor', day, time: '08:00' });
  for (const priority of ['Low', 'High']) c.save({ title: priority, task: true, day, priority });
  const { result } = require('../src/calendar-tools').propose(c, D.fromISO(day));
  assert.equal(result.length, 2);
  assert.equal(result[0].title, 'High');
  assert.equal(result[0].time, '09:00');
  assert.equal(result[1].time, '10:00');
  assert.equal(c.events.get(fixed.id).time, '08:00');
});
