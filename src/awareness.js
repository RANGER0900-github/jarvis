'use strict';
const day = 86400000;
const apps = [
  'Calculator',
  'File Explorer',
  'Paint',
  'Notepad',
  'Clock',
  'Windows Settings',
  'Snipping Tool',
];
const allowed = new Set(apps);
function permitted(p) {
  return !!(p.awareness && p.desktop && p.projectTools && p.background !== false);
}
function recent(rows, now) {
  return rows.filter(
    (r) =>
      allowed.has(r.from) &&
      allowed.has(r.to) &&
      r.from !== r.to &&
      Array.isArray(r.times) &&
      now - r.times.at(-1) < 30 * day,
  );
}
// Only app identifiers from a fixed allowlist enter this transition model.
class Patterns {
  constructor(library) {
    this.library = library;
  }
  list(now = Date.now()) {
    const rows = this.library.patterns();
    const fresh = recent(rows, now);
    if (rows.length !== fresh.length) this.library.patterns(fresh);
    return fresh;
  }
  reset() {
    this.last = null;
    this.pending = null;
  }
  forget() {
    this.reset();
    this.library.patterns([]);
  }
  configure(from, to, mode) {
    const rows = this.list(),
      row = rows.find((r) => r.from === from && r.to === to);
    if (!row || !['suggest', 'auto', 'mute'].includes(mode) || row.times.length < 3)
      throw Error('That suggestion has changed.');
    row.mode = mode;
    this.library.patterns(rows);
    this.reset();
  }
  sample(app, now = Date.now()) {
    if (!allowed.has(app)) {
      this.reset();
      return;
    }
    if (this.last?.app === app && now - this.last.at < 90000) {
      this.last.at = now;
      return;
    }
    const prev = this.last;
    this.last = { app, at: now };
    const rows = this.list(now);
    if (prev && prev.app !== app && now - prev.at < 90000) {
      let row = rows.find((r) => r.from === prev.app && r.to === app);
      if (!row) {
        row = { from: prev.app, to: app, times: [], mode: 'suggest' };
        rows.push(row);
      }
      if (!row.times.length || now - row.times.at(-1) >= 5 * 60000) {
        row.times = [...row.times, now].slice(-12);
        this.library.patterns(rows);
      }
    }
    const row = rows
      .filter(
        (r) =>
          r.from === app &&
          r.mode !== 'mute' &&
          r.times.filter((t) => now - t <= 7 * day).length >= 3 &&
          (!r.used || now - r.used >= day),
      )
      .sort(
        (a, b) => Number(b.mode === 'auto') - Number(a.mode === 'auto') || b.times.length - a.times.length,
      )[0];
    this.pending = row && { ...row, expires: now + 65000 };
    return this.pending;
  }
  claim(r, now = Date.now()) {
    const rows = this.list(now);
    const match = rows.find((x) => x.from === r.from && x.to === r.to && x.mode === r.mode);
    if (!match || this.last?.app !== r.from || r.expires < now || now - match.used < day) return false;
    match.used = now;
    this.library.patterns(rows);
    this.reset();
    return true;
  }
}
function quiet(p, context, now = Date.now()) {
  return p.focusUntil > now || p.personality === 'focus' || (p.awareness && context?.quiet);
}
module.exports = { Patterns, permitted, quiet, apps };
