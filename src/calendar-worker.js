'use strict';
const { parentPort } = require('node:worker_threads');
const { Calendar } = require('./calendar');
const calendar = Object.assign(Object.create(Calendar.prototype), { events: new Map(), cache: new Map() });
const views = new Map();
let prefetch, previous;
function remember(key, rows) {
  if (rows.occurrences.length > 10000) return;
  views.delete(key);
  views.set(key, rows);
  if (views.size > 5) views.delete(views.keys().next().value);
}
parentPort.on('message', ({ id, changes, range }) => {
  try {
    clearImmediate(prefetch);
    if (changes.length) views.clear();
    for (const [key, event] of changes) {
      calendar.rangeIndex?.update(calendar.events.get(key), event);
      calendar.cache.delete(key);
      if (event && !event.deleted) calendar.events.set(key, event);
      else calendar.events.delete(key);
    }
    // A series can span hundreds of rows with the same notes, links and files.
    const key = JSON.stringify(range);
    const rows = views.get(key) || calendar.compactRange(...range);
    if (!range[2]) remember(key, rows);
    parentPort.postMessage({ id, rows });
    const day = 86400000,
      base = new Date(Date.parse(range[0]) + 8 * day);
    if (
      !range[2] &&
      base.getUTCDate() === 1 &&
      rows.occurrences.length < 5000 &&
      Date.parse(range[1]) - Date.parse(range[0]) <= 53 * day
    ) {
      const step = previous && range[0] < previous ? -1 : 1;
      previous = range[0];
      const shift = (n) => Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + n, 1);
      const iso = (t) => new Date(t).toISOString().slice(0, 10);
      const next = [iso(shift(step) - 8 * day), iso(shift(step + 1) + 14 * day), range[2]];
      const token = JSON.stringify(next);
      if (!views.has(token))
        prefetch = setImmediate(() => {
          try {
            remember(token, calendar.compactRange(...next));
          } catch {
            /* A requested view is always retried. */
          }
        });
    }
  } catch (e) {
    parentPort.postMessage({ id, error: e.message });
  }
});
