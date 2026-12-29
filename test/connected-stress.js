'use strict';
const { Calendar, normalize, between } = require('../src/calendar');
const { parse } = require('../src/calendar-tools');
const assert = require('node:assert/strict');
const { DateTime: D } = require('luxon');
const vault = { seal: (x) => x, open: (x) => x };
const c = new Calendar(':memory:', vault);
const quick = process.argv.includes('--quick');
const n = quick ? 1000 : 10000;
const start = new Date(2028, 9, 1, 12);
const forms = [
  (h) => 'Kal subah ' + h + ' baje gym',
  (h) => 'tomorrow at ' + h + ' am meeting',
  (h) => 'Add a workshop tomorrow at ' + h + ' am',
  (h) => 'kal subah ' + h + ' baje class',
  (h) => 'Schedule meeting tomorrow at ' + h + ' am',
];
const zones = Intl.supportedValuesOf('timeZone')
  .filter((z) => !z.includes('Apia'))
  .slice(0, 50);
const cases = new Set();
for (let i = 0; i < n / 5; i++) {
  const h = 1 + (i % 11);
  const q =
    forms[i % forms.length](h) +
    ' team ' +
    String.fromCharCode(65 + (Math.floor(i / 26) % 26), 65 + (i % 26));
  const a = parse(q, start);
  cases.add(q);
  assert.equal(a?.event?.time, String(h).padStart(2, '0') + ':00', q);
  assert.equal(a.event.day, '2028-10-02', q);
}
console.log('Distinct parametrized English and Hinglish utterances', cases.size);
for (let i = 0; i < n; i++) {
  const interval = (i % 7) + 1,
    zone = zones[i % zones.length];
  const start = D.fromISO('2031-01-01T11:15', { zone }).plus({ days: i % 300 });
  const sample = normalize({
    title: 'Workshop',
    day: start.toISODate(),
    time: '11:15',
    repeat: 'weekly',
    interval,
    zone,
    count: 4,
  });
  const actual = between(sample, sample.day, start.plus({ days: 200 }).toISODate());
  assert.equal(actual.length, 4);
  for (const [j, row] of actual.entries()) assert.equal(row.start, +start.plus({ days: 7 * j * interval }));
}
console.log('Weekly series', n, 'time zones', zones.length);
const now = Date.now() + 120000;
const e = c.save({ title: 'Delivery', day: '2035-03-01', alerts: [] });
for (let i = 0; i < n / 100; i++) {
  c.atomic(() => {
    for (let k = 0; k < 100; k++) c.snooze(e.id, e.day, 1);
  });
  const claimed = c.poll(now, true);
  assert.equal(claimed.length, 100);
  c.acknowledge(claimed.slice(50).map((r) => r.receipt));
  assert.equal(c.poll(now + 30000, true).length, 0);
  const recovered = c.poll(now + 61000, true);
  assert.equal(recovered.length, 50);
  c.acknowledge(recovered.map((r) => r.receipt));
}
assert.equal(c.poll(now + 130000, true).length, 0);
console.log('Claimed reminders', n, 'recovered after expiry', n / 2);
c.close();
