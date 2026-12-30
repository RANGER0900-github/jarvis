'use strict';
const { DatabaseSync } = require('node:sqlite');
const { DateTime: D } = require('luxon');
const {
  createHash,
  randomUUID,
  randomBytes,
  createCipheriv,
  createDecipheriv,
  scryptSync,
} = require('node:crypto');
const zone = () => D.local().zoneName;
const date = (s, z = zone()) => D.fromISO(s, { zone: z });
const rules = ['none', 'daily', 'weekly', 'monthly', 'yearly', 'lastFriday', 'weekdays'];
function encrypt(k, v) {
  const iv = randomBytes(12),
    c = createCipheriv('aes-256-gcm', k, iv),
    b = Buffer.concat([c.update(JSON.stringify(v)), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), b]);
}
function decrypt(k, b) {
  if (b.length < 28) throw Error('Invalid encrypted record.');
  const c = createDecipheriv('aes-256-gcm', k, b.subarray(0, 12));
  c.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([c.update(b.subarray(28)), c.final()]).toString());
}
function defaults(title, time) {
  const n = /marathon|race/i.test(title)
    ? [10080, 1440, 120]
    : /exam/i.test(title)
      ? [10080, 4320, 1440]
      : /flight/i.test(title)
        ? [1440, 240]
        : /payment/i.test(title)
          ? [4320, 1440]
          : /birthday/i.test(title)
            ? [900, 0]
            : /appointment/i.test(title)
              ? [1440, 60]
              : /meeting/i.test(title)
                ? [15, 5]
                : time
                  ? [30]
                  : [0];
  return time ? n : n.filter((x) => !x || x >= 1440 || x === 900);
}
function url(s) {
  const u = new URL(s);
  if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password)
    throw Error('Use a public web link.');
  return u.href;
}
const str = (v, n) =>
  String(v ?? '')
    .trim()
    .slice(0, n);
function normalize(v) {
  const title = str(v.title, 180),
    z = v.zone || zone(),
    time = v.time || '',
    day = v.day,
    end = v.end || day;
  if (
    !title ||
    !day ||
    !/^\d{4}-\d\d-\d\d$/.test(day) ||
    !/^\d{4}-\d\d-\d\d$/.test(end) ||
    !date(day, z).isValid ||
    !date(end, z).isValid ||
    end < day
  )
    throw Error('Check the event title, dates and time zone.');
  if (time && (!/^\d\d:\d\d$/.test(time) || date(day + 'T' + time, z).toFormat('HH:mm') !== time))
    throw Error('That local time does not exist. Choose another time.');
  const fold = ['earlier', 'later'].includes(v.fold) ? v.fold : '';
  if (time && !fold && date(day + 'T' + time, z).getPossibleOffsets().length > 1)
    throw Error('This time occurs twice. Choose the earlier or later time in the daylight saving field.');
  const duration = Number(v.duration ?? 60),
    repeat = v.repeat || 'none',
    interval = Number(v.interval || 1);
  if (
    !Number.isInteger(duration) ||
    duration < 1 ||
    duration > 525600 ||
    !rules.includes(repeat) ||
    !Number.isInteger(interval) ||
    interval < 1 ||
    interval > 365
  )
    throw Error('Invalid duration or recurrence.');
  const count = Number(v.count ?? 0);
  if (!Number.isInteger(count) || count < 0 || count > 10000 || (count && v.until))
    throw Error('Choose a repeat count or end date.');
  const weekdays = repeat === 'weekly' ? [...new Set(v.weekdays || [])].sort() : [];
  if (weekdays.some((n) => !Number.isInteger(n) || n < 1 || n > 7)) throw Error('Invalid weekday.');
  const alerts = [...new Set(v.alerts ?? defaults(title, time))];
  if (alerts.length > 12 || alerts.some((x) => !Number.isInteger(x) || x < 0 || x > 525600))
    throw Error('Use up to 12 reminders in minutes.');
  const links = (v.links || []).slice(0, 20).map((x) => url(str(x, 2048)));
  if (v.until && (!/^\d{4}-\d\d-\d\d$/.test(v.until) || !date(v.until, z).isValid || v.until < day))
    throw Error('Check the repeat end date.');
  return {
    title,
    day,
    time,
    end,
    zone: z,
    duration,
    repeat,
    interval,
    count,
    weekdays,
    fold,
    until: v.until || '',
    category: str(v.category, 32) || 'Personal',
    location: str(v.location, 300),
    notes: str(v.notes, 12000),
    links,
    alerts,
    done: !!v.done,
    task: !!v.task,
    priority: ['High', 'Normal', 'Low'].includes(v.priority) ? v.priority : 'Normal',
    checklist: (v.checklist || []).slice(0, 100).map((x) => ({ text: str(x.text, 300), done: !!x.done })),
    except: (v.except || []).filter((x) => /^\d{4}-\d\d-\d\d$/.test(x)),
    artifacts: (v.artifacts || []).slice(0, 100).map((x) => ({
      id: str(x.id, 36),
      project: str(x.project, 100),
      version: Number(x.version),
      title: str(x.title, 180),
    })),
    files: (v.files || [])
      .slice(0, 12)
      .map((x) => ({ id: str(x.id, 36), name: str(x.name, 160), image: !!x.image })),
    uid: str(v.uid, 512),
    legacy: v.legacy || null,
  };
}
function occurrence(e, day) {
  const wall = date(day + 'T' + (e.time || '00:00'), e.zone);
  const start = e.fold ? wall.getPossibleOffsets().at(e.fold === 'later' ? -1 : 0) : wall;
  const end = e.time
    ? start.plus({ minutes: e.duration })
    : start.plus({ days: 1 + Math.round(date(e.end, e.zone).diff(date(e.day, e.zone), 'days').days) });
  return {
    ...e,
    occurrence: day,
    through: end.minus({ milliseconds: 1 }).toISODate(),
    start: +start,
    finish: +end,
  };
}
// Step through civil dates rather than elapsed hours. Resolve the wall time in
// the event zone separately so a DST transition never moves a weekly meeting.
function regular(e, from, to, clock) {
  const dayMs = 86400000;
  const base = Date.parse(e.day);
  const span = e.time ? Math.ceil(e.duration / 1440) + 1 : (Date.parse(e.end) - base) / dayMs;
  const lower = Date.parse(from);
  const last = Date.parse(e.until && e.until < to ? e.until : to);
  const stride = dayMs * e.interval * (e.repeat === 'weekly' ? 7 : 1);
  const rows = [];
  const offset = e.time ? (+e.time.slice(0, 2) * 60 + +e.time.slice(3)) * 60000 : 0;
  const utc = e.zone === 'UTC' || e.zone === 'Etc/UTC';
  const midnight = utc ? null : date(from, e.zone);
  const cutoff = utc ? lower : +midnight;
  const excluded = new Set(e.except);
  for (
    let t = base + Math.max(0, Math.ceil((lower - span * dayMs - base) / stride)) * stride;
    t <= last && rows.length < 10000;
    t += stride
  ) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (excluded.has(day)) continue;
    let start = t + offset,
      finish = start + (e.time ? e.duration * 60000 : (span + 1) * dayMs);
    if (!utc) {
      const key = e.zone + '|' + start + '|' + (e.time ? e.duration : 'days' + span);
      const cached = clock?.get(key);
      if (cached) {
        if (cached.finish > cutoff) rows.push({ ...e, ...cached });
        continue;
      }
      // A stable offset can be reused within a day. Around transitions we
      // always resolve the actual civil time, including skipped wall times.
      if (clock && e.time && offset + e.duration * 60000 <= dayMs) {
        const id = 'offset|' + e.zone + '|' + day;
        let minutes = clock.get(id);
        if (minutes === undefined) {
          const zone = midnight.zone;
          minutes = zone.offset(t - dayMs);
          if (minutes !== zone.offset(t + 2 * dayMs)) minutes = null;
          if (clock.size >= 12000) clock.delete(clock.keys().next().value);
          clock.set(id, minutes);
        }
        if (minutes !== null) {
          start -= minutes * 60000;
          finish -= minutes * 60000;
          if (finish > cutoff) rows.push({ ...e, occurrence: day, start, finish, through: day });
          continue;
        }
      }
      const wall = D.fromMillis(start, { zone: 'utc' }).setZone(e.zone, { keepLocalTime: true });
      if (
        !wall.isValid ||
        wall.toISODate() !== day ||
        (e.time && (wall.hour * 60 + wall.minute) * 60000 !== offset)
      )
        continue;
      start = +wall;
      finish = e.time
        ? start + e.duration * 60000
        : +D.fromMillis(finish, { zone: 'utc' }).setZone(e.zone, { keepLocalTime: true });
    }
    const row = {
      occurrence: day,
      start,
      finish,
      through: utc
        ? new Date(finish - 1).toISOString().slice(0, 10)
        : D.fromMillis(finish - 1, { zone: e.zone }).toISODate(),
    };
    if (!utc && clock) {
      if (clock.size >= 12000) clock.delete(clock.keys().next().value);
      clock.set(e.zone + '|' + (t + offset) + '|' + (e.time ? e.duration : 'days' + span), row);
    }
    if (finish > cutoff) rows.push({ ...e, ...row });
  }
  return rows;
}
function between(e, from, to, clock) {
  if (e.day > to) return [];
  if (e.repeat === 'none')
    return e.end < from && (!e.time || +date(from, e.zone) >= occurrence(e, e.day).finish)
      ? []
      : [occurrence(e, e.day)];
  if (
    !e.count &&
    !e.fold &&
    !e.weekdays?.length &&
    ['weekly', 'daily'].includes(e.repeat) &&
    Number.isInteger(e.interval) &&
    e.interval > 0
  )
    return regular(e, from, to, clock);
  const a = date(e.day, e.zone),
    start = date(from, e.zone).minus({
      days: e.time ? Math.ceil(e.duration / 1440) : Math.round(date(e.end, e.zone).diff(a, 'days').days),
    });
  const lower = +date(from, e.zone),
    first = start.toISODate();
  const unit =
    { weekly: 'weeks', monthly: 'months', lastFriday: 'months', yearly: 'years' }[e.repeat] || 'days';
  let i = Math.max(0, Math.floor(start.diff(a, unit)[unit] / e.interval) - 1);
  const rows = [];
  let seen = 0;
  if (e.count) i = 0;
  const days =
    e.repeat === 'weekly' && e.weekdays?.length
      ? e.weekdays
      : e.repeat === 'weekdays'
        ? [1, 2, 3, 4, 5]
        : null;
  const step = days ? 'weeks' : unit;
  if (days && !e.count) i = Math.max(0, Math.floor(start.diff(a, 'weeks').weeks / e.interval) - 1);
  for (; rows.length < 10000; i++) {
    let d = a.plus({ [step]: i * e.interval });
    if (days) d = d.startOf('week');
    if (!d.isValid || d.toISODate() > to || (e.until && d.toISODate() > e.until)) break;
    if (e.repeat === 'lastFriday') {
      d = d.endOf('month');
      d = d.minus({ days: (d.weekday + 2) % 7 });
    }
    if (['monthly', 'yearly'].includes(e.repeat) && d.day !== a.day) continue;
    for (const n of days || [1]) {
      const day = (n === 1 ? d : d.plus({ days: n - 1 })).toISODate();
      if (day < e.day || day > to || (e.until && day > e.until)) continue;
      if (!e.count && day < first) continue;
      const r = occurrence(e, day);
      if (e.time && D.fromMillis(r.start, { zone: e.zone }).toFormat('HH:mm') !== e.time) continue;
      if (e.count && ++seen > e.count) return rows;
      if (r.finish > lower && !e.except.includes(day)) rows.push(r);
    }
  }
  return rows;
}
class Calendar {
  constructor(file, vault) {
    this.db = new DatabaseSync(file);
    this.db.exec(
      'PRAGMA secure_delete=ON;CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT);CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,body BLOB);CREATE TABLE IF NOT EXISTS history(id TEXT,rev INTEGER,body BLOB,PRIMARY KEY(id,rev));CREATE TABLE IF NOT EXISTS alarms(id TEXT PRIMARY KEY,due INTEGER,body BLOB);CREATE INDEX IF NOT EXISTS due ON alarms(due);CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,body BLOB);',
    );
    let k = this.meta('key');
    if (!k) {
      k = vault.seal(randomBytes(32).toString('base64'));
      this.meta('key', k);
    }
    this.key = Buffer.from(vault.open(k), 'base64');
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS hashes(digest TEXT PRIMARY KEY,id TEXT);CREATE TABLE IF NOT EXISTS claims(id TEXT PRIMARY KEY,expires INTEGER)',
    );
    this.events = new Map();
    this.cache = new Map();
    this.keys = new Map();
    this.repeats = new Set();
    this.trash = new Map();
    for (const row of this.db.prepare('SELECT * FROM events').iterate()) {
      const e = decrypt(this.key, row.body);
      if (e.id !== row.id) throw Error('Calendar record mismatch.');
      this.index({ ...e, count: e.count ?? 0, weekdays: e.weekdays ?? [], fold: e.fold ?? '' });
    }
    this.refresh();
  }
  keyOf(e) {
    if (e.uid) return e.uid;
    const { id, rev, updated, deleted, ...fields } = e;
    fields.checklist = e.checklist.map(({ text, done }) => ({ text, done }));
    return createHash('sha256')
      .update(
        JSON.stringify(
          Object.keys(fields)
            .sort()
            .map((k) => (k === 'title' ? e.title.toLowerCase() : fields[k])),
        ),
      )
      .digest('hex');
  }
  index(e) {
    this.cache.delete(e.id);
    this.changed?.add(e.id);
    const old = this.events.get(e.id);
    if (old && this.keys.get(this.keyOf(old)) === old.id) this.keys.delete(this.keyOf(old));
    this.rangeIndex?.update(old, e);
    if (e.deleted) this.trash.set(e.id, e);
    else this.trash.delete(e.id);
    this.events.set(e.id, e);
    if (!e.deleted) this.keys.set(this.keyOf(e), e.id);
    if (e.repeat !== 'none' && !e.deleted) this.repeats.add(e.id);
    else this.repeats.delete(e.id);
  }
  meta(k, v) {
    if (v !== undefined) this.db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)').run(k, v);
    return this.db.prepare('SELECT v FROM meta WHERE k=?').get(k)?.v;
  }
  atomic(fn) {
    if (this.tx) return fn();
    this.tx = new Map();
    try {
      this.db.exec('BEGIN IMMEDIATE');
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      if (this.db.isTransaction) this.db.exec('ROLLBACK');
      for (const [id, old] of this.tx) old ? this.events.set(id, old) : this.events.delete(id);
      this.trash.clear();
      this.rangeIndex = null;
      this.keys.clear();
      this.repeats.clear();
      for (const v of this.events.values()) this.index(v);
      throw e;
    } finally {
      this.tx = null;
    }
  }
  save(v, remove = false, restoredId) {
    const old = this.events.get(v.id);
    if (v.files?.some((f) => !this.db.prepare('SELECT 1 FROM files WHERE id=?').get(f.id)))
      throw Error('Missing event attachment.');
    if (v.id && (!old || old.rev !== v.rev)) throw Error('This event changed. Reopen it before editing.');
    const e = {
      ...normalize(v),
      id: old?.id || restoredId || randomUUID(),
      rev: (old?.rev || 0) + 1,
      updated: Date.now(),
      deleted: remove,
    };
    const used = new Set();
    for (const [i, row] of e.checklist.entries()) {
      const source = v.checklist[i];
      const candidates = (old?.checklist || []).filter((x) => x.text === row.text);
      const prior =
        old?.checklist.find((x) => x.id && x.id === source.id) ||
        (candidates.length === 1 ? candidates[0] : null);
      row.id = prior?.id && !used.has(prior.id) ? prior.id : randomUUID();
      used.add(row.id);
    }
    if (remove && !old) throw Error('Choose an existing event.');
    if (!old && !restoredId) {
      const existing =
        this.keys.get(this.keyOf(e)) || (e.uid.endsWith('@jarvis.local') && e.uid.split('@')[0]);
      if (existing && this.events.has(existing) && !this.events.get(existing).deleted)
        return this.events.get(existing);
    }
    return this.atomic(() => {
      if (!this.tx.has(e.id)) this.tx.set(e.id, old);
      const body = encrypt(this.key, e);
      this.db.prepare('INSERT OR REPLACE INTO events VALUES(?,?)').run(e.id, body);
      this.db.prepare('INSERT INTO history VALUES(?,?,?)').run(e.id, e.rev, body);
      const check = decrypt(this.key, this.db.prepare('SELECT body FROM events WHERE id=?').get(e.id).body);
      if (JSON.stringify(check) !== JSON.stringify(e)) throw Error('Calendar verification failed.');
      this.index(e);
      const timing = [
        'deleted',
        'done',
        'day',
        'time',
        'zone',
        'fold',
        'repeat',
        'interval',
        'weekdays',
        'count',
        'except',
        'until',
        'alerts',
      ];
      if (!old || timing.some((k) => JSON.stringify(old[k]) !== JSON.stringify(e[k]))) {
        if (old) {
          this.db.prepare('DELETE FROM claims WHERE id LIKE ?').run(e.id + ':%');
          this.db.prepare('DELETE FROM alarms WHERE id LIKE ? AND due>=0').run(e.id + ':%');
        }
        this.schedule(e);
      }
      return e;
    });
  }
  split(v, future = false) {
    const e = this.events.get(v.id),
      day = v.occurrence;
    if (
      !e ||
      e.deleted ||
      e.rev !== v.rev ||
      e.repeat === 'none' ||
      !day ||
      !between(e, day, day).some((x) => x.occurrence === day)
    )
      throw Error('Reopen the series first.');
    return this.atomic(() => {
      const standalone = { ...v, id: null, uid: '', artifacts: [], except: [] };
      if (!future) {
        this.save({ ...e, except: [...e.except, day] });
        return this.save({ ...standalone, repeat: 'none', count: 0, until: '' }, false, randomUUID());
      }
      if (day === e.day) return this.save(v);
      const until = date(day, e.zone).minus({ days: 1 }).toISODate();
      const remaining = e.count ? e.count - between({ ...e, except: [] }, e.day, until).length : 0;
      this.save({ ...e, count: 0, until, except: e.except.filter((x) => x < day) });
      return this.save(
        {
          ...standalone,
          count: e.count === Number(v.count) ? remaining : v.count,
          except: e.except.filter((x) => x >= day),
        },
        false,
        randomUUID(),
      );
    });
  }
  undo(id, rev) {
    const e = this.events.get(id);
    if (!e || e.rev !== rev) throw Error('Event changed. Reopen it.');
    const prev = this.db.prepare('SELECT body FROM history WHERE id=? AND rev=?').get(id, rev - 1);
    if (!prev) return this.save(e, true);
    const v = decrypt(this.key, prev.body);
    return this.save({ ...v, rev }, v.deleted);
  }
  list(from, to, q = '') {
    if (!date(from).isValid || !date(to).isValid || to < from || date(to).diff(date(from), 'days').days > 740)
      throw Error('Choose a range up to two years.');
    const expansions = new Map();
    const out = [],
      cutoff = date(from).minus({ days: 367 }).toISODate();
    this.rangeIndex ??= new (require('./calendar-index'))(this.events.values());
    for (const e of this.rangeIndex.range(this.events, from, to)) {
      if (
        e.deleted ||
        (q && ![e.title, e.location, e.notes, e.category].join(' ').toLowerCase().includes(q.toLowerCase()))
      )
        continue;
      if (
        e.repeat === 'none' &&
        (e.day > to ||
          (e.end < from &&
            (!e.time ||
              e.day < cutoff ||
              Math.ceil(e.duration / 1440) + 1 < (Date.parse(from) - Date.parse(e.day)) / 86400000)))
      )
        continue;
      const cache = this.cache.get(e.id);
      if (cache?.from === from && cache.to === to && cache.event === e) out.push(...cache.rows);
      else {
        const key =
          e.repeat !== 'none' &&
          JSON.stringify([
            e.day,
            e.end,
            e.time,
            e.zone,
            e.fold,
            e.duration,
            e.repeat,
            e.interval,
            e.weekdays,
            e.count,
            e.until,
            e.except,
          ]);
        let rows = key && expansions.get(key);
        if (rows) {
          rows = rows.map(({ occurrence, through, start, finish }) => ({
            ...e,
            occurrence,
            through,
            start,
            finish,
          }));
        } else {
          rows = between(e, from, to, (this.clock ??= new Map()));
          if (key) expansions.set(key, rows);
        }
        if (e.repeat !== 'none') this.cache.set(e.id, { event: e, from, to, rows });
        out.push(...rows);
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }
  compactRange(...range) {
    const series = new Map();
    const occurrences = this.list(...range).map((r) => {
      if (!series.has(r.id)) series.set(r.id, this.events.get(r.id));
      return [r.id, r.occurrence, r.through, r.start, r.finish];
    });
    return { events: [...series.values()], occurrences };
  }
  schedule(e, now = Date.now()) {
    if (e.deleted || e.done || !e.alerts.length || e.legacy) return;
    const today = D.fromMillis(now, { zone: e.zone });
    const add = this.db.prepare('INSERT OR IGNORE INTO alarms VALUES (?,?,?)');
    for (const offset of e.alerts) {
      const limit = e.repeat === 'none' ? e.day : today.plus({ minutes: offset, days: 35 }).toISODate();
      const from =
        e.repeat === 'none' ? e.day : today.plus({ minutes: offset }).minus({ days: 1 }).toISODate();
      for (const r of between(e, from, limit)) {
        const due = (e.time ? r.start : +date(r.occurrence + 'T09:00', e.zone)) - offset * 60000;
        if (due < e.updated - 1000) continue;
        add.run([e.id, r.occurrence, due].join(':'), due, encrypt(this.key, { id: e.id, day: r.occurrence }));
      }
    }
  }
  refresh(now = Date.now()) {
    const day = D.fromMillis(now).toISODate();
    if (this.meta('day') === day) return;
    this.expire(now);
    this.atomic(() => {
      for (const id of this.repeats) this.schedule(this.events.get(id), now);
      this.meta('day', day);
    });
  }
  acknowledge(ids) {
    this.atomic(() => {
      for (const id of ids) {
        this.db.prepare('UPDATE alarms SET due=-1 WHERE id=?').run(id);
        this.db.prepare('DELETE FROM claims WHERE id=?').run(id);
      }
    });
  }
  poll(now = Date.now(), lease = false) {
    this.refresh(now);
    if (!this.db.prepare('SELECT 1 FROM alarms WHERE due BETWEEN 0 AND ? LIMIT 1').get(now)) return [];
    return this.atomic(() => {
      const rows = this.db
        .prepare(
          'SELECT * FROM alarms WHERE due BETWEEN 0 AND ? AND id NOT IN (SELECT id FROM claims WHERE expires>?) ORDER BY due',
        )
        .all(now, now);
      const out = [];
      for (const r of rows) {
        const a = decrypt(this.key, r.body),
          e = this.events.get(a.id);
        if (lease && e && !e.deleted && !e.done && !e.except.includes(a.day))
          this.db.prepare('INSERT OR REPLACE INTO claims VALUES(?,?)').run(r.id, now + 60000);
        else this.acknowledge([r.id]);
        if (e && !e.deleted && !e.done && !e.except.includes(a.day))
          out.push({ ...e, occurrence: a.day, due: r.due, receipt: r.id });
      }
      return out;
    });
  }
  snooze(id, day, min) {
    const e = this.events.get(id);
    if (!e || e.deleted || !Number.isInteger(min) || min < 1 || min > 1440)
      throw Error('Choose a snooze interval.');
    this.db
      .prepare('INSERT INTO alarms VALUES(?,?,?)')
      .run(id + ':' + randomUUID(), Date.now() + min * 60000, encrypt(this.key, { id, day }));
  }
  addFile(name, data, image) {
    if (data.length > 10000000) throw Error('Use a file under 10 MB.');
    const digest = createHash('sha256').update(data).digest('hex');
    const match = this.db.prepare('SELECT id FROM hashes WHERE digest=?').get(digest);
    if (match) return { id: match.id, name, image };
    const id = randomUUID();
    this.atomic(() => {
      this.db
        .prepare('INSERT INTO files VALUES(?,?)')
        .run(id, encrypt(this.key, { data: data.toString('base64'), name, image }));
      this.db.prepare('INSERT INTO hashes VALUES(?,?)').run(digest, id);
    });
    return { id, name, image };
  }
  file(id) {
    return decrypt(this.key, this.db.prepare('SELECT body FROM files WHERE id=?').get(id).body);
  }
  expire(now = Date.now()) {
    for (const e of this.events.values())
      if (e.deleted && e.updated < now - 30 * 86400000) this.purge(e.id, e.rev);
  }
  purge(id, rev) {
    const e = this.events.get(id);
    if (!e?.deleted || e.rev !== rev) throw Error('Reopen deleted events.');
    this.atomic(() => {
      const candidates = new Set();
      for (const row of this.db.prepare('SELECT body FROM history WHERE id=?').iterate(id))
        for (const f of decrypt(this.key, row.body).files) candidates.add(f.id);
      this.db.prepare('DELETE FROM meta WHERE k=? OR k=?').run('copies:' + id, 'linked:' + id);
      for (const table of ['history', 'events'])
        this.db.prepare('DELETE FROM ' + table + ' WHERE id=?').run(id);
      this.db.prepare('DELETE FROM alarms WHERE id LIKE ?').run(id + ':%');

      for (const row of this.db.prepare('SELECT body FROM history').iterate()) {
        if (!candidates.size) break;
        for (const f of decrypt(this.key, row.body).files) candidates.delete(f.id);
      }
      for (const file of candidates) {
        this.db.prepare('DELETE FROM files WHERE id=?').run(file);
        this.db.prepare('DELETE FROM hashes WHERE id=?').run(file);
      }
    });
    this.trash.delete(id);
    this.events.delete(id);
    this.changed?.add(id);
  }
  backup(password, documents = []) {
    if (password.length < 12) throw Error('Use at least 12 characters.');
    const salt = randomBytes(16);
    const events = [...this.events.values()].filter((e) => !e.deleted && !e.legacy);
    const files = [...new Set(events.flatMap((e) => e.files.map((f) => f.id)))].map((id) => [
      id,
      this.file(id),
    ]);
    const bytes = Buffer.concat([
      salt,
      encrypt(scryptSync(password, salt, 32), { v: 2, events, files, documents }),
    ]);
    if (bytes.length > 100000000) throw Error('Backup exceeds the 100 MB restore limit.');
    return bytes;
  }
  inspect(bytes, password) {
    const data = decrypt(scryptSync(password, bytes.subarray(0, 16), 32), bytes.subarray(16));
    if (![1, 2].includes(data.v)) throw Error('Unsupported backup.');
    const files = new Map(data.files);
    const counts = { new: 0, recover: 0, existing: 0 };
    for (const e of data.events) {
      if (!/^[a-f0-9-]{36}$/.test(e.id) || e.deleted || e.legacy) throw Error('Invalid event.');
      const v = normalize(e);
      for (const f of v.files) if (!files.has(f.id)) throw Error('Missing attachment.');
      const old = this.events.get(e.id);
      counts[!old ? 'new' : old.deleted ? 'recover' : 'existing']++;
    }
    return { data, counts };
  }
  restore(bytes, password, replace = false) {
    const { data } = this.inspect(bytes, password);
    return this.atomic(() => {
      const incoming = data.events.filter(
        (e) => replace || !this.events.has(e.id) || this.events.get(e.id).deleted,
      );
      const refs = new Set(incoming.flatMap((e) => e.files.map((f) => f.id)));
      for (const [id, file] of data.files)
        if (refs.has(id)) {
          const old = this.db.prepare('SELECT body FROM files WHERE id=?').get(id);
          if (old && decrypt(this.key, old.body).data !== file.data) throw Error('Attachment conflict.');
          if (!old) {
            const digest = createHash('sha256').update(Buffer.from(file.data, 'base64')).digest('hex');
            this.db.prepare('INSERT INTO files VALUES(?,?)').run(id, encrypt(this.key, file));
            this.db.prepare('INSERT OR IGNORE INTO hashes VALUES(?,?)').run(digest, id);
          }
        }
      for (const e of data.events) {
        const old = this.events.get(e.id);
        if (!old) this.save({ ...e, id: null }, false, e.id);
        else if (old.deleted || replace) this.save({ ...e, rev: old.rev });
      }
    });
  }
  close() {
    this.db.close();
  }
}
module.exports = { encrypt, decrypt, Calendar, normalize, between, zone, date, url, defaults };
