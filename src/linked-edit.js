'use strict';
const { normalize } = require('./calendar');
const fields = ['title', 'location', 'notes', 'day', 'end', 'time', 'duration', 'alerts', 'checklist'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function edit(c, l, a, sync) {
  const project = l.workspace.active;
  const doc = l.data(a.id).at(-1);
  const e = c.events.get(doc?.event);
  if (
    l.workspace.private ||
    !doc ||
    doc.version !== a.version ||
    a.project !== project ||
    !e ||
    e.deleted ||
    e.legacy ||
    !e.artifacts.some((x) => x.id === doc.id && x.project === project)
  )
    throw Error('Reopen the latest linked document in its project.');
  if (e.repeat !== 'none') throw Error('Choose an occurrence or series in Calendar.');
  if (a.op === 'linkedPreview') {
    const current = Object.fromEntries(fields.map((k) => [k, e[k]])),
      suggested = {};
    const slot = doc.binding?.slot;
    if (
      slot === 1 &&
      doc.table?.slice(1).every((r) => r.length === 2 && /^(complete|pending)$/i.test(r[1]))
    ) {
      suggested.checklist = doc.table
        .slice(1)
        .map(([text, status]) => ({ text: String(text), done: /^complete$/i.test(status) }));
    }
    if (slot === 0) suggested.title = doc.title;
    if (
      slot === 2 &&
      doc.table?.length === 4 &&
      e.end === e.day &&
      doc.table[3][0] !== doc.binding.base.table[3][0]
    ) {
      suggested.day = suggested.end = doc.table[3][0];
    }
    return {
      current,
      suggested,
      rev: e.rev,
      event: e.id,
      zone: e.zone,
      conflicts: doc.binding?.conflicts || [],
    };
  }
  if (a.rev !== e.rev || a.event !== e.id) throw Error('Calendar changed. Preview the latest event.');
  if (a.op === 'linkedUndo') {
    if (!a.allowed) throw Error('Undo unavailable for this revision.');
    return sync(c.undo(e.id, e.rev)).rev;
  }
  const patch = a.patch;
  if (
    !patch ||
    !Object.keys(patch).length ||
    Object.keys(patch).some((k) => !fields.includes(k) || same(e[k], patch[k]))
  )
    throw Error('Select changed fields.');
  if (
    patch.checklist &&
    (!Array.isArray(patch.checklist) ||
      patch.checklist.some((x) => !x.text?.trim() || typeof x.done !== 'boolean'))
  )
    throw Error('Check each task and status.');
  if (require('./tasks').hasSecret(JSON.stringify(patch))) throw Error('Remove credentials before saving.');
  const next = { ...e, ...patch };
  if (next.day !== e.day || next.time !== e.time) next.fold = '';
  const clean = normalize(next);
  if (Object.keys(patch).some((k) => !same(clean[k], patch[k])))
    throw Error('Check field lengths, dates, task names and reminders.');
  return sync(c.save(next)).rev;
}
module.exports = { edit };
