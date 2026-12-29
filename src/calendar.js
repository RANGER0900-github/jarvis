'use strict';
const { DatabaseSync } = require('node:sqlite');
const { DateTime: D } = require('luxon');
const { randomUUID, randomBytes, createCipheriv, createDecipheriv, scryptSync } = require('node:crypto');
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
    artifacts: (v.artifacts || [])
      .slice(0, 100)
      .map((x) => ({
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
  const start = date(day + 'T' + (e.time || '00:00'), e.zone);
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
function between(e, from, to) {
  if (e.day > to || (e.until && e.until < from)) return [];
  if (e.repeat === 'none')
    return e.end < from && (!e.time || +date(from, e.zone) >= occurrence(e, e.day).finish)
      ? []
      : [occurrence(e, e.day)];
  const a = date(e.day, e.zone),
    start = date(from, e.zone).minus({
      days: e.time ? Math.ceil(e.duration / 1440) : Math.round(date(e.end, e.zone).diff(a, 'days').days),
    });
  const unit =
    { weekly: 'weeks', monthly: 'months', lastFriday: 'months', yearly: 'years' }[e.repeat] || 'days';
  let i = Math.max(0, Math.floor(start.diff(a, unit)[unit] / e.interval) - 1);
  const rows = [];
  for (; rows.length < 5000; i++) {
    let d = a.plus({ [unit]: i * e.interval });
    if (e.repeat === 'lastFriday') {
      d = d.endOf('month');
      d = d.minus({ days: (d.weekday + 2) % 7 });
    }
    const day = d.toISODate();
    if (!day || day > to || (e.until && day > e.until)) break;
    if (
      day < e.day ||
      day < start.toISODate() ||
      e.except.includes(day) ||
      (e.repeat === 'weekdays' && d.weekday > 5) ||
      (['monthly', 'yearly'].includes(e.repeat) && d.day !== a.day)
    )
      continue;
    const r = occurrence(e, day);
    if (r.finish > +date(from, e.zone)) rows.push(r);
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
    this.events = new Map();
    this.keys = new Map();
    this.repeats = new Set();
    for (const row of this.db.prepare('SELECT * FROM events').iterate()) {
      const e = decrypt(this.key, row.body);
      if (e.id !== row.id) throw Error('Calendar record mismatch.');
      this.index(e);
    }
    this.refresh();
  }
  keyOf(e) {
    return e.uid || JSON.stringify([e.title.toLowerCase(), e.day, e.time, e.zone]);
  }
  index(e) {
    const old = this.events.get(e.id);
    if (old && this.keys.get(this.keyOf(old)) === old.id) this.keys.delete(this.keyOf(old));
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
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      for (const [id, old] of this.tx) old ? this.events.set(id, old) : this.events.delete(id);
      this.keys.clear();
      this.repeats.clear();
      for (const v of this.events.values()) this.index(v);
      throw e;
    } finally {
      this.tx = null;
    }
  }
  save(v, remove = false) {
    const old = this.events.get(v.id);
    if (v.id && (!old || old.rev !== v.rev)) throw Error('This event changed. Reopen it before editing.');
    const e = {
      ...normalize(v),
      id: old?.id || randomUUID(),
      rev: (old?.rev || 0) + 1,
      updated: Date.now(),
      deleted: remove,
    };
    if (remove && !old) throw Error('Choose an existing event.');
    if (!old) {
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
      if (old) this.db.prepare('DELETE FROM alarms WHERE id LIKE ? AND due>=0').run(e.id + ':%');
      this.schedule(e);
      return e;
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
    const out = [],
      cutoff = date(from).minus({ days: 367 }).toISODate();
    for (const e of this.events.values()) {
      if (
        e.deleted ||
        (q && ![e.title, e.location, e.notes, e.category].join(' ').toLowerCase().includes(q.toLowerCase()))
      )
        continue;
      if (e.repeat === 'none' && (e.day > to || (e.end < from && (!e.time || e.day < cutoff)))) continue;
      out.push(...between(e, from, to));
    }
    return out.sort((a, b) => a.start - b.start);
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
        const due = +date(r.occurrence + 'T' + (e.time || '09:00'), e.zone) - offset * 60000;
        if (due < e.updated - 1000) continue;
        add.run([e.id, r.occurrence, due].join(':'), due, encrypt(this.key, { id: e.id, day: r.occurrence }));
      }
    }
  }
  refresh(now = Date.now()) {
    const day = D.fromMillis(now).toISODate();
    if (this.meta('day') === day) return;
    this.atomic(() => {
      for (const id of this.repeats) this.schedule(this.events.get(id), now);
      this.meta('day', day);
    });
  }
  poll(now = Date.now()) {
    this.refresh(now);
    if (!this.db.prepare('SELECT 1 FROM alarms WHERE due BETWEEN 0 AND ? LIMIT 1').get(now)) return [];
    return this.atomic(() => {
      const rows = this.db.prepare('SELECT * FROM alarms WHERE due BETWEEN 0 AND ? ORDER BY due').all(now);
      const out = [];
      for (const r of rows) {
        const a = decrypt(this.key, r.body),
          e = this.events.get(a.id);
        this.db.prepare('UPDATE alarms SET due=-1 WHERE id=?').run(r.id);
        if (e && !e.deleted && !e.done && !e.except.includes(a.day))
          out.push({ ...e, occurrence: a.day, due: r.due });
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
    const id = randomUUID();
    this.db
      .prepare('INSERT INTO files VALUES(?,?)')
      .run(id, encrypt(this.key, { data: data.toString('base64'), name, image }));
    return { id, name, image };
  }
  file(id) {
    return decrypt(this.key, this.db.prepare('SELECT body FROM files WHERE id=?').get(id).body);
  }
  backup(password) {
    if (password.length < 12) throw Error('Use at least 12 characters.');
    const salt = randomBytes(16);
    const files = Array.from(this.db.prepare('SELECT * FROM files').iterate(), (r) => [
      r.id,
      decrypt(this.key, r.body),
    ]);
    return Buffer.concat([
      salt,
      encrypt(scryptSync(password, salt, 32), {
        v: 1,
        events: [...this.events.values()].filter((e) => !e.deleted && !e.legacy),
        files,
      }),
    ]);
  }
  restore(bytes, password) {
    const data = decrypt(scryptSync(password, bytes.subarray(0, 16), 32), bytes.subarray(16));
    if (data.v !== 1) throw Error('Unsupported backup.');
    return this.atomic(() => {
      for (const [id, file] of data.files)
        this.db.prepare('INSERT OR IGNORE INTO files VALUES(?,?)').run(id, encrypt(this.key, file));
      for (const e of data.events)
        if (!this.events.has(e.id)) this.save({ ...e, id: null, uid: e.uid || e.id });
    });
  }
  close() {
    this.db.close();
  }
}
module.exports = { Calendar, normalize, between, zone, date, url, defaults };
