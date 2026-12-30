'use strict';

const fields = [
  'title',
  'location',
  'notes',
  'day',
  'end',
  'time',
  'duration',
  'alerts',
  'checklist',
  'links',
];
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
  const series = require('./series-edits');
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
    current.checklist = current.checklist.map(({ text, done }) => ({ text, done }));
    const history = series.read(c, e, doc, project);
    return {
      undo: history?.undone === false,
      redo: history?.undone === true,
      recurring: e.repeat !== 'none',
      documents:
        e.repeat === 'none'
          ? []
          : e.artifacts
              .filter((x) => x.project === project)
              .map((x) => l.data(x.id).at(-1))
              .filter((x) => x?.event === e.id)
              .map(({ id, title, version }) => ({ id, title, version })),
      current,
      suggested,
      rev: e.rev,
      event: e.id,
      zone: e.zone,
      conflicts: doc.binding?.conflicts || [],
    };
  }
  if (a.rev !== e.rev || a.event !== e.id) throw Error('Calendar changed. Preview the latest event.');
  if (['linkedUndo', 'linkedRedo'].includes(a.op)) return series.run(c, l, e, doc, a, null, sync);
  if (a.op !== 'linkedApply') throw Error('Unknown linked action.');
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
  return series.run(c, l, e, doc, a, patch, sync);
}
module.exports = { edit };
