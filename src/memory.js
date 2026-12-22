'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { promisify } = require('node:util');
const { terms, context, dimension, secret, sensitive, classify, rank } = require('./recall');
const day = 86400000;
const scopes = ['global', 'preference', 'project'];
function seal(key, value) {
  const nonce = crypto.randomBytes(12),
    c = crypto.createCipheriv('aes-256-gcm', key, nonce);
  const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
  return Buffer.concat([nonce, c.getAuthTag(), body]);
}
function open(key, bytes) {
  const b = Buffer.from(bytes),
    c = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
  c.setAuthTag(b.subarray(12, 28));
  return JSON.parse(Buffer.concat([c.update(b.subarray(28)), c.final()]).toString());
}
async function backupKey(password, salt) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 256)
    throw Error('Choose a backup password of 12–256 characters.');
  return promisify(crypto.scrypt)(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 67108864 });
}
function checkFile(f) {
  const st = fs.lstatSync(f, { throwIfNoEntry: false });
  if (st && (!st.isFile() || st.nlink !== 1)) throw Error('Unsafe memory path.');
  return st;
}
class Memory {
  constructor(w, vault) {
    this.w = w;
    this.why = [];
    this.private = false;
    this.session = crypto.randomUUID();
    this.rows = new Map();
    this.generation = 0;
    const dir = path.dirname(w.root),
      file = path.join(dir, 'memory-v1.sqlite');
    checkFile(file);
    this.db = new DatabaseSync(file);
    try {
      this.db.exec(
        'PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT); CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY,body BLOB); CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,body BLOB);',
      );
      const k = this.meta('key');
      if (!k) this.set('key', vault.seal(crypto.randomBytes(32).toString('base64')));
      this.key = Buffer.from(vault.open(this.meta('key')), 'base64');
      if (this.key.length !== 32) throw Error('Invalid vault key');
      this.indexRows = new Map();
      this.general = new Set();
      this.idx = new DatabaseSync(':memory:');
      this.idx.exec('PRAGMA temp_store=MEMORY; CREATE VIRTUAL TABLE words USING fts5(id UNINDEXED,tokens)');
      this.insert = this.idx.prepare('INSERT INTO words VALUES(?,?)');
      this.put = this.db.prepare('INSERT OR REPLACE INTO entries VALUES(?,?)');
      this.migrate(vault);
      this.reload();
      this.prune();
    } catch (e) {
      this.close();
      throw e;
    }
  }
  meta(k) {
    return this.db.prepare('SELECT v FROM meta WHERE k=?').get(k)?.v;
  }
  set(k, v) {
    this.db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)').run(k, v);
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  migrate(vault) {
    const w = this.w,
      original = w.active,
      files = [],
      records = [],
      sessions = [];
    if (this.meta('migrated')) return;
    const { Library } = require('./library');
    try {
      const projects = w.projects();
      for (const project of projects) {
        w.active = project;
        const lib = new Library(w);
        lib.vault = vault;
        for (const scope of project === projects[0] ? scopes : ['project']) {
          const f = w.memoryPath(scope);
          if (!checkFile(f)) continue;
          files.push(f);
          for (const row of w.items(scope)) {
            if (secret(row.text)) throw Error('Remove credentials from legacy memories before migration.');
            records.push({
              ...row,
              scope,
              slot: dimension(row.text),
              project: scope === 'project' ? project : '',
              revision: 1,
              source: row.source || 'user',
              at: row.at || Date.now(),
            });
          }
        }
        const f = lib.file('summaries'),
          history = path.join(lib.dir(), 'history.sqlite');
        if (checkFile(f)) files.push(f);
        if (checkFile(history)) files.push(history);
        for (const [key, summary] of Object.entries(lib.notes())) {
          if (typeof summary !== 'string' || secret(summary)) throw Error('Review legacy summaries.');
          sessions.push({
            project,
            key,
            summary,
            tail: require('./context').checkpoint(lib, key, summary) || [],
            at: Date.now(),
          });
        }
      }
    } finally {
      w.active = original;
    }
    if (files.length) {
      const backup = path.join(path.dirname(w.root), 'memory-before-v7-' + crypto.randomUUID() + '.enc');
      const data = files.map((f) => [path.relative(w.root, f), fs.readFileSync(f).toString('base64')]);
      fs.writeFileSync(backup, seal(this.key, data), { flag: 'wx', mode: 0o600, flush: true });
      if (open(this.key, fs.readFileSync(backup)).length !== files.length)
        throw Error('Memory backup failed.');
    }
    this.transaction(() => {
      for (const r of records)
        this.db.prepare('INSERT INTO entries VALUES(?,?)').run(r.id, seal(this.key, r));
      for (const s of sessions) this.writeSession(s);
      if (this.db.prepare('SELECT count(*) n FROM entries').get().n !== records.length)
        throw Error('Memory migration mismatch');
      for (const r of records)
        if (
          open(this.key, this.db.prepare('SELECT body FROM entries WHERE id=?').get(r.id).body).text !==
          r.text
        )
          throw Error('Memory verification failed.');
      this.set('migrated', '1');
    });
    for (const f of files)
      try {
        fs.unlinkSync(f);
      } catch {
        this.set('warning', 'Legacy files could not be removed. Review your Workspace folder.');
      }
  }
  prune() {
    this.transaction(() => {
      for (const { id, body } of this.db.prepare('SELECT * FROM sessions').all())
        if (open(this.key, body).at <= Date.now() - day * Number(this.meta('retention') || 30))
          this.db.prepare('DELETE FROM sessions WHERE id=?').run(id);
      if (!this.rows.size) return;
      for (const e of this.rows.values())
        if (!this.unexpired(e)) {
          const dead = { id: e.id, deleted: true, at: Date.now() };
          this.put.run(dead.id, seal(this.key, dead));
          this.index(dead);
        }
    });
  }
  reload() {
    this.identities = new Map();
    this.slots = new Map();
    const restricted = [];
    this.rows.clear();
    this.indexRows.clear();
    this.general.clear();
    this.idx.exec('DELETE FROM words;BEGIN');
    for (const { id, body } of this.db.prepare('SELECT * FROM entries').iterate()) {
      const r = open(this.key, body);
      if (r.id !== id) throw Error('Memory mismatch');
      // Repair legacy imports from 7.0 that did not enforce the local-only rule.
      if (!r.deleted && !r.localOnly && sensitive(r.text)) {
        r.localOnly = true;
        restricted.push(r);
      }
      this.index(r);
    }
    this.idx.exec('COMMIT');
    if (restricted.length)
      this.transaction(() => {
        for (const r of restricted) this.put.run(r.id, seal(this.key, r));
        for (const project of new Set(restricted.map((r) => r.project))) this.clearSessions(project);
      });
    this.why = [];
    this.generation++;
    this.resetVectors?.();
  }
  identity(r) {
    return JSON.stringify([r.scope, r.project, !!r.pending, r.text.trim().toLowerCase()]);
  }
  matching(slot) {
    if (!slot || this.private) return [];
    return [...(this.slots.get(slot) || [])]
      .map((id) => this.rows.get(id))
      .filter((e) => this.visible(e) && !e.pending);
  }
  index(r) {
    const old = this.rows.get(r.id);
    if (old && !old.deleted) {
      const identity = this.identity(old);
      if (this.identities.get(identity) === r.id) this.identities.delete(identity);
      if (old.slot) this.slots.get(old.slot)?.delete(old.id);
    }
    if (!r.deleted && r.slot) {
      if (!this.slots.has(r.slot)) this.slots.set(r.slot, new Set());
      this.slots.get(r.slot).add(r.id);
    }
    if (!r.deleted) this.identities.set(this.identity(r), r.id);
    if (this.indexRows.has(r.id))
      this.idx.prepare('DELETE FROM words WHERE rowid=?').run(this.indexRows.get(r.id));
    this.indexRows.delete(r.id);
    this.general.delete(r.id);
    if (!r.deleted && ['language', 'style', 'name'].includes(r.slot)) this.general.add(r.id);
    this.rows.set(r.id, r);
    if (!r.deleted) this.indexRows.set(r.id, this.insert.run(r.id, terms(r.text).join(' ')).lastInsertRowid);
  }
  visible(e) {
    return (
      e &&
      !e.deleted &&
      (!e.project || e.project === this.w.active) &&
      (e.pinned || !e.expires || e.expires > Date.now())
    );
  }
  all() {
    return this.private
      ? []
      : [...this.rows.values()]
          .filter((x) => this.visible(x))
          .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.at - a.at);
  }
  candidates(q, manual = false) {
    if (this.private) return [];
    const words = terms(q).slice(0, 40);
    const hits = words.length
      ? this.idx
          .prepare('SELECT id FROM words WHERE words MATCH ? ORDER BY rank')
          .iterate(words.map((x) => '"' + x + '"').join(' OR '))
      : [];
    const out = new Map();
    for (const { id } of hits) {
      const e = this.rows.get(id);
      if (this.visible(e) && (manual || !e.localOnly)) out.set(id, e);
      if (out.size >= 250) break;
    }
    if (!manual)
      for (const e of /\b(this project|our project|project context|is project)\b/i.test(q)
        ? this.rows.values()
        : Array.from(this.general, (id) => this.rows.get(id)))
        if (
          this.visible(e) &&
          !e.localOnly &&
          (['language', 'style', 'name'].includes(e.slot) ||
            (e.scope === 'project' && /\b(this project|our project|project context|is project)\b/i.test(q)))
        )
          out.set(e.id, e);
    return [...out.values()];
  }
  search(q, scores = new Map()) {
    if (this.private) return [];
    if (!q) return this.all();
    const list = new Set(this.candidates(q, true));
    for (const id of scores.keys()) {
      const e = this.rows.get(id);
      if (this.visible(e) && !e.pending && !e.localOnly) list.add(e);
    }
    return rank([...list], q, scores).map((x) => x.e);
  }
  context(q, scores = new Map()) {
    this.why = [];
    if (this.private || secret(q)) return '';
    const list = new Set(this.candidates(q));
    for (const id of scores.keys()) {
      const e = this.rows.get(id);
      if (this.visible(e)) list.add(e);
    }
    return context([...list], q, scores, this.why);
  }
  async recall(q) {
    const g = this.generation,
      p = this.w.active;
    const scores = this.semantic && !this.private && !secret(q) ? await this.semantic.query(q) : new Map();
    return p === this.w.active && g === this.generation ? this.context(q, scores) : '';
  }
  commit(r, old, suggestion) {
    const consumed = suggestion && { id: suggestion.id, deleted: true, at: Date.now() };
    const invalidate =
      old && !old.pending && (old.text !== r.text || r.localOnly !== old.localOnly || r.deleted);
    this.transaction(() => {
      this.put.run(r.id, seal(this.key, r));
      if (consumed) this.put.run(consumed.id, seal(this.key, consumed));
      if (invalidate) this.clearSessions(old.project);
    });
    this.index(r);
    if (consumed) this.index(consumed);
    this.generation++;
    this.why = [];
    this.resetVectors?.();
    if (invalidate) this.invalidate?.();
    return r;
  }
  save({
    text,
    scope = 'project',
    id,
    remove = false,
    localOnly,
    source = 'user',
    pending = false,
    suggestedScope,
    target,
    suggestion,
    slot,
    category,
    pinned,
    expires,
    revision,
  }) {
    if (this.private) throw Error('End private mode to save memories.');
    if (!scopes.includes(scope)) throw Error('Unknown memory scope.');
    const old = this.rows.get(id);
    if (
      (id || remove) &&
      (!this.visible(old) || old.scope !== scope || (revision && revision !== old.revision))
    )
      throw Error('Memory changed. Refresh Workspace.');
    if (remove) return this.commit({ id, deleted: true, at: Date.now() }, old);
    text = String(text || '').trim();
    if (!text || text.length > 600 || secret(text))
      throw Error('Use 1–600 characters without passwords or credentials.');
    const project = scope === 'project' ? this.w.active : '';
    const same = this.rows.get(this.identities.get(this.identity({ scope, project, pending, text })));
    if (this.visible(same) && same.id !== id) {
      if (suggestion) {
        this.save({ ...suggestion, remove: true });
        return same;
      }
      if (id) throw Error('That memory already exists. Edit the existing record instead.');
      if (localOnly && !same.localOnly) return this.save({ ...same, localOnly: true });
      return same;
    }
    const now = Date.now();
    const r = {
      id: id || crypto.randomUUID(),
      scope,
      project,
      text,
      source,
      slot: slot ?? dimension(text),
      category: category || old?.category || (/^Goal · /.test(text) ? 'goal' : scope),
      confidence: source === 'automatic' ? 0.95 : 1,
      at: now,
      revision: (old?.revision || 0) + 1,
      pending,
      ...(pending ? { suggestedScope, target } : {}),
      localOnly: sensitive(text) || pending || (localOnly ?? old?.localOnly ?? false),
      pinned: pinned ?? old?.pinned ?? false,
      expires: expires ?? old?.expires ?? 0,
    };
    if (old) {
      const { versions, ...prev } = old;
      r.versions = [prev, ...(versions || [])].slice(0, 10);
    }
    return this.commit(r, old, suggestion);
  }
  learn(raw) {
    if (this.private) return;
    const c = classify(raw);
    if (!c) return;
    const duplicate = this.rows.get(
      this.identities.get(this.identity({ ...c, project: c.scope === 'project' ? this.w.active : '' })),
    );
    if (this.visible(duplicate)) return { unchanged: true };
    const matching = this.matching(c.slot).filter(
      (e) => !e.pending && e.slot && e.slot === c.slot && (c.correction || e.scope === c.scope),
    );
    if (matching.some((e) => e.text.toLowerCase() === c.text.toLowerCase())) return { unchanged: true };
    const prev = matching.length === 1 ? matching[0] : null;
    const pending = !!(c.review || matching.length > 1 || prev?.pinned || prev?.localOnly);
    if (c.sensitive) return { review: true, text: c.text, scope: c.scope, category: 'relationship' };
    const e = this.save({
      ...c,
      scope: pending ? 'project' : c.scope,
      suggestedScope: prev?.scope || c.scope,
      target: prev ? { id: prev.id, revision: prev.revision, scope: prev.scope } : null,
      id: pending ? undefined : prev?.id,
      source: 'automatic',
      pending,
    });
    return {
      id: e.id,
      scope: pending ? e.suggestedScope || c.scope : e.scope,
      text: e.text,
      revision: e.revision,
      pending,
    };
  }
  clearSessions(project) {
    if (!project) this.db.exec('DELETE FROM sessions');
    else
      this.db
        .prepare('DELETE FROM sessions WHERE id LIKE ? ESCAPE char(92)')
        .run(project.replace(/[\\%_]/g, '\\$&') + '/%');
  }
  writeSession(s) {
    this.db
      .prepare('INSERT OR REPLACE INTO sessions VALUES(?,?)')
      .run(s.project + '/' + s.key, seal(this.key, s));
  }
  notes() {
    const out = Object.create(null);
    if (!this.private)
      for (const { body } of this.db.prepare('SELECT body FROM sessions').iterate()) {
        const s = open(this.key, body);
        if (s.project === this.w.active && s.at > Date.now() - day * Number(this.meta('retention') || 30))
          out[s.key] = s.summary;
      }
    return out;
  }
  structure(key) {
    if (this.private) return;
    const row = this.db.prepare('SELECT body FROM sessions WHERE id=?').get(this.w.active + '/' + key);
    if (!row) return;
    const s = open(this.key, row.body);
    return s.at > Date.now() - day * Number(this.meta('retention') || 30) ? s.structure : undefined;
  }
  checkpoint(key, summary, tail) {
    const project = this.w.active;
    if (this.private) return;
    if (!key) return this.clearSessions(project);
    const id = project + '/' + key;
    if (!summary) return this.db.prepare('DELETE FROM sessions WHERE id=?').run(id);
    if (tail === undefined) {
      const r = this.db.prepare('SELECT body FROM sessions WHERE id=?').get(id);
      if (r) {
        const s = open(this.key, r.body);
        if (s.summary === summary && s.at > Date.now() - day * Number(this.meta('retention') || 30))
          return s.tail;
      }
      return;
    }
    const structure =
      tail.length >= 2
        ? require('./checkpoints').build(this.structure(key), tail.at(-2).content, tail.at(-1).content)
        : undefined;
    this.writeSession({ project, key, summary, structure, tail: tail.slice(-6), at: Date.now() });
  }
  async backup(password) {
    if (this.private) throw Error('End private mode to export memories.');
    const salt = crypto.randomBytes(16),
      key = await backupKey(password, salt);
    if (this.private) throw Error('End private mode to export memories.');
    const bytes = Buffer.concat([
      Buffer.from('JRM1'),
      salt,
      seal(
        key,
        [...this.rows.values()]
          .filter((e) => !e.deleted && !e.pending && this.unexpired(e))
          .map(({ versions, ...current }) => current),
      ),
    ]);
    if (bytes.length > 128e6) throw Error('Memory backup exceeds the 128 MB restore limit.');
    return bytes;
  }
  unexpired(e) {
    return !e.expires || e.pinned || e.expires > Date.now();
  }
  async readBackup(bytes, password) {
    if (bytes.length > 128e6 || bytes.subarray(0, 4).toString() !== 'JRM1') throw Error('Invalid backup.');
    const key = await backupKey(password, bytes.subarray(4, 20));
    let list;
    try {
      list = open(key, bytes.subarray(20));
    } catch {
      throw Error('Wrong password or damaged backup.');
    }
    if (
      !Array.isArray(list) ||
      list.some(
        (e) =>
          !scopes.includes(e.scope) ||
          typeof e.id !== 'string' ||
          typeof e.text !== 'string' ||
          !e.text.trim() ||
          e.text.length > 600 ||
          secret(e.text) ||
          typeof e.project !== 'string' ||
          (e.scope === 'project') !== !!e.project,
      )
    )
      throw Error('Invalid memory data.');
    return list;
  }
  restore(list) {
    if (this.private) throw Error('End private mode to restore memories.');
    const imported = new Set();
    let count = 0;
    const projects = new Set(this.w.projects());
    this.transaction(() => {
      for (const e of list) {
        if (
          imported.has(e.id) ||
          this.rows.has(e.id) ||
          (e.project && !projects.has(e.project)) ||
          !this.unexpired(e)
        )
          continue;
        const r = {
          id: e.id,
          scope: e.scope,
          project: e.project,
          text: e.text,
          at: Number(e.at) || Date.now(),
          revision: 1,
          pinned: !!e.pinned,
          localOnly: true,
          slot: dimension(e.text),
          category: [...scopes, 'episode', 'goal', 'relationship'].includes(e.category)
            ? e.category
            : e.scope,
          source: 'restore',
          confidence: 1,
          expires: Number(e.expires) || 0,
        };
        this.put.run(r.id, seal(this.key, r));
        imported.add(e.id);
        count++;
      }
    });
    this.reload();
    return count;
  }
  close() {
    clearTimeout(this.timer);
    this.semantic?.close();
    this.idx?.close();
    this.db.close();
    this.key?.fill(0);
  }
}
function tombstone(m, id) {
  return seal(m.key, { id, deleted: true, at: Date.now() });
}
module.exports = { Memory, tombstone };
