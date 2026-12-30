'use strict';
const { randomUUID } = require('node:crypto');
const { encrypt, decrypt, date, between } = require('./calendar');
function journal(c, id, value) {
  const key = 'linked:' + id;
  if (value) c.meta(key, encrypt(c.key, value).toString('base64'));
  const raw = c.meta(key);
  return raw && decrypt(c.key, Buffer.from(raw, 'base64'));
}
function read(c, e, doc, project) {
  const j = journal(c, e.id);
  if (j?.rev !== e.rev || j.project !== project || j.doc !== doc.id || j.version !== doc.version) return;
  if (j.child && c.events.get(j.child)?.rev !== j.childRev) return;
  return j;
}
function revision(c, id, rev) {
  const row = c.db.prepare('SELECT body FROM history WHERE id=? AND rev=?').get(id, rev);
  if (!row) throw Error('Event history no longer available.');
  return decrypt(c.key, row.body);
}
// Store the intended copies with the Calendar commit. Publishing a copy is
// idempotent, even if the process stopped after writing only some documents.
function publish(c, l, id) {
  const key = 'copies:' + id;
  const raw = c.meta(key);
  if (!raw) return;
  const { project, docs } = decrypt(c.key, Buffer.from(raw, 'base64'));
  if (project !== l.workspace.active || l.workspace.private) return;
  const event = c.events.get(id);
  if (
    !event ||
    event.deleted ||
    docs.some((doc) => !event.artifacts.some((r) => r.id === doc.id && r.project === project))
  )
    throw Error('Calendar links changed. Review pending copies.');
  for (const doc of docs) {
    const existing = l.data(doc.id);
    if (!existing.length) l.store(doc.id, [doc]);
    const saved = l.data(doc.id)[0];
    if (JSON.stringify(saved) !== JSON.stringify(doc))
      throw Error('Document changed while copying. Original preserved.');
  }
  c.db.prepare('DELETE FROM meta WHERE k=?').run(key);
}
function recover(c, l) {
  if (!l || l.workspace.private) return;
  for (const { k } of c.db.prepare("SELECT k FROM meta WHERE k LIKE 'copies:%'").all())
    publish(c, l, k.slice(7));
}
function run(c, l, e, doc, a, patch, sync) {
  const project = l.workspace.active,
    created = [];
  let j = read(c, e, doc, project);
  const undo = a.op === 'linkedUndo',
    redo = a.op === 'linkedRedo';
  if ((undo || redo) && (!a.allowed || !j || j.undone !== redo))
    throw Error('Undo or redo unavailable for this revision.');
  c.atomic(() => {
    if (undo || redo) {
      for (const ref of j.copies)
        if (l.data(ref.id).at(-1)?.version !== ref.version)
          throw Error('A copied document changed. Review it before undoing.');
      c.save({ ...revision(c, e.id, undo ? j.before : j.after), rev: e.rev });
      if (j.child) {
        const child = c.events.get(j.child);
        j.childRev = c.save(child, undo).rev;
      }
      j.undone = undo;
    } else {
      j = { project, doc: doc.id, before: e.rev, copies: [], undone: false };
      const recurring = e.repeat !== 'none';
      if (recurring && !['single', 'future', 'series'].includes(a.scope))
        throw Error('Choose an occurrence, future dates or the whole series.');
      const split = recurring && a.scope !== 'series';
      let base = e;
      if (split) {
        const day = a.occurrence;
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
          !date(day, e.zone).isValid ||
          !between(e, day, day).some((x) => x.occurrence === day)
        )
          throw Error('Select an actual occurrence.');
        if (a.scope === 'future' && day === e.day)
          throw Error('Choose the whole series for a change starting on the first date.');
        const span = date(e.end, e.zone).diff(date(e.day, e.zone), 'days').days;
        base = { ...e, occurrence: day, day, end: date(day, e.zone).plus({ days: span }).toISODate() };
      }
      const next = { ...base, ...patch };
      if (next.day !== base.day || next.time !== base.time) next.fold = '';
      const clean = require('./calendar').normalize(next);
      if (Object.keys(patch).some((k) => JSON.stringify(clean[k]) !== JSON.stringify(patch[k])))
        throw Error('Check field lengths, dates, task names and reminders.');
      if (!split) c.save(next);
      else {
        let child = c.split(next, a.scope === 'future');
        const group = randomUUID();
        for (const ref of a.copies || []) {
          if (!e.artifacts.some((r) => r.id === ref.id && r.project === project))
            throw Error('Review document selection.');
          const original = l.data(ref.id).at(-1);
          if (
            !original ||
            original.version !== ref.version ||
            original.event !== e.id ||
            j.copies.some((x) => x.source === ref.id)
          )
            throw Error('Document changed. Preview again.');
          const { collection, slot, tracked, ...content } = original;
          const copy = {
            ...content,
            group,
            event: child.id,
            binding: original.binding ? { ...original.binding, rev: 0 } : undefined,
            id: randomUUID(),
            at: Date.now(),
            version: 1,
          };
          require('./connected').inspect(copy);
          if (
            Buffer.byteLength(JSON.stringify(copy)) > 1800000 ||
            require('./tasks').hasSecret(JSON.stringify(copy))
          )
            throw Error('Check document size or sensitive content before copying.');
          created.push(copy);
          j.copies.push({ project, id: copy.id, title: copy.title, version: copy.version, source: ref.id });
        }
        if (created.length) {
          child = c.save({ ...child, artifacts: j.copies });
          c.meta('copies:' + child.id, encrypt(c.key, { project, docs: created }).toString('base64'));
        }
        j.child = child.id;
        j.childRev = child.rev;
      }
      j.after = c.events.get(e.id).rev;
    }
    j.rev = c.events.get(e.id).rev;
    j.version = doc.version;
    journal(c, e.id, j);
  });
  if (created.length) {
    try {
      publish(c, l, j.child);
    } catch {
      throw Error('Event saved. Document copies are pending. Reopen Calendar to retry.');
    }
  }
  if (j.child && !undo) sync(c.events.get(j.child));
  sync(c.events.get(e.id));
  j.version = l.data(doc.id).at(-1)?.version;
  for (const copy of j.copies) copy.version = l.data(copy.id).at(-1)?.version;
  journal(c, e.id, j);
  return j.rev;
}
module.exports = { run, read, recover };
