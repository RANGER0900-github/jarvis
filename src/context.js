'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { hasSecret, privateIntent } = require('./tasks');
const estimate = (s) => Math.ceil(Buffer.byteLength(s || '') / 3) + 6;
function excerpt(text, limit) {
  if (text.length <= limit) return text;
  const n = Math.floor((limit - 20) / 2);
  return text.slice(0, n) + ' …[excerpt]… ' + text.slice(-n);
}
function budget(profile, settings, model) {
  const window = Number(profile.windows?.[model]) || Number(profile.contextWindow) || 16384;
  return Math.max(256, Math.min(settings.contextBudget || 12000, Math.floor(window * 0.75)));
}
function pack(messages, limit, reserved = 0) {
  const cost = (m) => estimate(m.content),
    total = messages.reduce((n, m) => n + cost(m), reserved);
  const pressure = total / limit;
  const target = Math.max(
    0,
    Math.floor(limit * (pressure >= 0.95 ? 0.22 : pressure >= 0.85 ? 0.32 : pressure >= 0.7 ? 0.45 : 1)) -
      reserved,
  );
  const rest = [],
    removed = [],
    seen = new Set();
  let used = 0,
    full = false;
  for (let i = messages.length - 2; i >= 0; i -= 2) {
    const pair = messages.slice(i, i + 2);
    const key = JSON.stringify(pair);
    if (pressure >= 0.5 && seen.has(key)) {
      removed.unshift(...pair);
      continue;
    }
    seen.add(key);
    let size = cost(pair[0]) + cost(pair[1]);
    if (!rest.length && size > target && target > 128) {
      for (let k = 0; k < 2; k++)
        pair[k] = { ...pair[k], content: excerpt(pair[k].content, Math.floor((target - 24) / 2)) };
      size = cost(pair[0]) + cost(pair[1]);
    }
    if (full || used + size > target) {
      full = true;
      removed.unshift(...pair);
    } else {
      used += size;
      rest.unshift(...pair);
    }
  }
  return { rest, removed, pressure, used };
}
function safe(text) {
  return !hasSecret(text) && !privateIntent(text);
}
function checkpoint(lib, key, summary, turns) {
  if (!lib?.dir) return;
  const file = path.join(lib.dir(), 'history.sqlite');
  if (!summary && !fs.existsSync(file)) return;
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && (!stat.isFile() || stat.nlink !== 1 || stat.size > 32 * 1024 * 1024))
    throw Error('Invalid checkpoint path');
  const db = new (require('node:sqlite').DatabaseSync)(file);
  try {
    db.exec(
      'PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS snapshots(id INTEGER PRIMARY KEY, scope TEXT, summary TEXT, tail TEXT); CREATE INDEX IF NOT EXISTS scope_id ON snapshots(scope,id);',
    );
    if (!key) {
      db.exec('DELETE FROM snapshots');
      return;
    }
    if (!summary) {
      db.prepare('DELETE FROM snapshots WHERE scope=?').run(key);
      return;
    }
    if (turns === undefined) {
      const row = db
        .prepare('SELECT summary,tail FROM snapshots WHERE scope=? ORDER BY id DESC LIMIT 1')
        .get(key);
      if (row?.summary !== summary) return;
      const tail = JSON.parse(row.tail.startsWith('vault:') ? lib.vault.open(row.tail.slice(6)) : row.tail);
      if (
        Array.isArray(tail) &&
        tail.length % 2 === 0 &&
        tail.every(
          (m, i) =>
            m.role === (i % 2 ? 'assistant' : 'user') && typeof m.content === 'string' && safe(m.content),
        )
      )
        return tail;
      return;
    }
    const data = JSON.stringify(turns.slice(-6));
    const payload = lib.vault ? 'vault:' + lib.vault.seal(data) : data;
    db.exec('BEGIN IMMEDIATE');
    db.prepare('INSERT INTO snapshots(scope,summary,tail) VALUES(?,?,?)').run(key, summary, payload);
    db.prepare(
      'DELETE FROM snapshots WHERE scope=? AND id NOT IN (SELECT id FROM snapshots WHERE scope=? ORDER BY id DESC LIMIT 3)',
    ).run(key, key);
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}
module.exports = { estimate, excerpt, budget, pack, checkpoint, safe };
