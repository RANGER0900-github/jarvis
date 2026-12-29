'use strict';
const { parentPort } = require('node:worker_threads');
const { Calendar } = require('./calendar');
const calendar = Object.assign(Object.create(Calendar.prototype), { events: new Map(), cache: new Map() });
parentPort.on('message', ({ id, changes, range }) => {
  try {
    for (const [key, event] of changes) {
      calendar.cache.delete(key);
      if (event && !event.deleted) calendar.events.set(key, event);
      else calendar.events.delete(key);
    }
    // A series can span hundreds of rows with the same notes, links and files.
    parentPort.postMessage({ id, rows: calendar.compactRange(...range) });
  } catch (e) {
    parentPort.postMessage({ id, error: e.message });
  }
});
