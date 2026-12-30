'use strict';
// Keep exceptional intervals in a separate bucket so very long spans use constant space.
const month = (day) => Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7));
class CalendarIndex {
  constructor(events) {
    this.months = new Map();
    this.spans = new Set();
    this.order = new Map();
    this.sequence = 0;
    for (const event of events) this.update(null, event);
  }
  bucket(e) {
    if (e.repeat !== 'none' || e.end !== e.day || (e.time && e.duration > 1440)) return this.spans;
    const key = month(e.day);
    if (!this.months.has(key)) this.months.set(key, new Set());
    return this.months.get(key);
  }
  update(old, e) {
    if (old && !old.deleted) this.bucket(old).delete(old.id);
    if (e && !e.deleted) {
      if (!this.order.has(e.id)) this.order.set(e.id, this.sequence++);
      this.bucket(e).add(e.id);
    } else if (old) this.order.delete(old.id);
  }
  *range(events, from, to) {
    const ids = [...this.spans];
    for (let i = month(from) - 1; i <= month(to); i++)
      for (const id of this.months.get(i) || []) ids.push(id);
    for (const id of ids.sort((a, b) => this.order.get(a) - this.order.get(b))) yield events.get(id);
  }
}
module.exports = CalendarIndex;
