'use strict';
const { date } = require('./calendar');
function templates(e) {
  return [
    {
      kind: 'report',
      title: e.title,
      body: [
        e.day + ' ' + (e.time || 'All day'),
        e.location,
        e.notes,
        ...e.links,
        ...e.checklist.map((x) => (x.done ? '[x] ' : '[ ] ') + x.text),
      ]
        .filter(Boolean)
        .join('\n'),
    },
    {
      kind: 'table',
      title: e.title + ' · Checklist',
      rowIds: e.checklist.length ? ['header', ...e.checklist.map((x) => x.id)] : undefined,
      table: [
        ['Preparation', 'Status'],
        ...(e.checklist.length
          ? e.checklist.map((x) => [x.text, x.done ? 'Complete' : 'Pending'])
          : [
              ['Confirm time and venue', 'Pending'],
              ['Prepare documents', 'Pending'],
              ['Check transport', 'Pending'],
            ]),
      ],
    },
    {
      kind: 'table',
      title: e.title + ' · Timeline',
      table: [
        ['Date', 'Milestone'],
        ...[
          [7, 'Review requirements'],
          [1, 'Prepare essentials'],
          [0, e.title],
        ].map(([n, t]) => [date(e.day, e.zone).minus({ days: n }).toISODate(), t]),
      ],
    },
  ];
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function refresh(l, e) {
  if (!l || l.workspace.private || e.deleted) return;
  for (const ref of e.artifacts) {
    if (ref.project !== l.workspace.active) continue;
    const doc = l.data(ref.id).at(-1);
    if (doc?.event !== e.id || !doc.binding || doc.binding.rev === e.rev) continue;
    const { slot, base } = doc.binding;
    const next = templates(e)[slot];
    if (!next) continue;
    const merged = { ...doc },
      conflicts = [];
    for (const key of ['title', 'body', 'table']) {
      if (same(base[key], next[key])) continue;
      if (same(doc[key], base[key])) {
        merged[key] = next[key];
        if (key === 'table') merged.rowIds = next.rowIds;
      } else if (
        key === 'table' &&
        slot === 1 &&
        base.rowIds?.every(Boolean) &&
        next.rowIds?.every(Boolean)
      ) {
        const ids = doc.rowIds || base.rowIds;
        if (ids.length !== doc.table?.length || new Set(ids).size !== ids.length) {
          conflicts.push('Checklist rows changed in both versions');
          continue;
        }
        const table = [],
          rowIds = [];
        for (const [i, id] of next.rowIds.entries()) {
          const original = base.table[base.rowIds.indexOf(id)],
            local = doc.table[ids.indexOf(id)],
            remote = next.table[i];
          if (!original || !local) {
            table.push(local || remote);
            rowIds.push(id);
            continue;
          }
          const row = local.map((value, col) => {
            if (value === original[col]) return remote[col];
            if (remote[col] !== original[col] && value !== remote[col])
              conflicts.push('Task ' + local[0] + ' · column ' + (col + 1));
            return value;
          });
          table.push(row);
          rowIds.push(id);
        }
        for (const [i, id] of ids.entries()) {
          if (next.rowIds.includes(id) || same(doc.table[i], base.table[base.rowIds.indexOf(id)])) continue;
          table.push(doc.table[i]);
          rowIds.push(id);
          conflicts.push('Removed task · ' + doc.table[i][0]);
        }
        merged.table = table;
        merged.rowIds = rowIds;
      } else if (
        key === 'table' &&
        slot !== 1 &&
        doc.table?.length === next.table?.length &&
        base.table?.length === next.table.length
      ) {
        merged.table = doc.table.map((row, i) =>
          row.map((val, j) => {
            if (val === base.table[i][j]) return next.table[i][j];
            if (base.table[i][j] !== next.table[i][j] && val !== next.table[i][j])
              conflicts.push('Row ' + (i + 1) + ', column ' + (j + 1));
            return val;
          }),
        );
      } else if (!same(doc[key], next[key])) conflicts.push(key);
    }
    merged.binding = { slot, base: next, rev: e.rev, conflicts };
    const active = l.active;
    const saved = l.save(merged, doc.id, doc.version);
    if (active?.id !== doc.id) l.active = active;
    ref.version = saved.version;
    ref.title = saved.title;
  }
}
function inspect(a) {
  if (a.design) require('../ui/design').check(a.design);
  if (a.kind === 'app' && !/<(?:html|body|main|div|section|canvas)\b/i.test(a.html))
    throw Error('Invalid application markup.');
  if (
    a.table &&
    (!Array.isArray(a.table) ||
      !a.table[0]?.length ||
      a.table.some(
        (row) =>
          !Array.isArray(row) ||
          row.length !== a.table[0].length ||
          row.some((x) => !['number', 'string'].includes(typeof x)),
      ))
  )
    throw Error('Check table columns.');
  if (
    a.sources?.length &&
    [...String(a.body).matchAll(/\[(\d+)\]/g)].some((m) => +m[1] < 1 || +m[1] > a.sources.length)
  )
    throw Error('Check source numbers.');
  return a;
}
module.exports = { templates, refresh, inspect };
