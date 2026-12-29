'use strict';
const assert = require('node:assert/strict');
const { Calendar, between, normalize } = require('../src/calendar');
const { DateTime: D } = require('luxon');
const { parse } = require('../src/calendar-tools');
const { parse: batch } = require('../src/collection');
const c = new Calendar(':memory:', { seal: (x) => x, open: (x) => x });
const sample = { title: 'Race', day: '2030-01-03', alerts: [], zone: 'UTC' };
const quick = process.argv.includes('--quick'),
  count = quick ? 1000 : 100000;
console.time('calendar');
const now = new Date(2028, 11, 1, 12);
for (let i = 0; i < count / 2; i++) {
  const x = parse(
    (i % 2 ? 'Kal subah 7 baje gym ' : 'tomorrow at 7 am gym ') +
      'group ' +
      String.fromCharCode(65 + (i % 26)),
    now,
  );
  assert.equal(x.event.time, '07:00');
  assert.equal(x.event.day, '2028-12-02');
}
for (const zone of Intl.supportedValuesOf('timeZone'))
  assert.equal(normalize({ ...sample, zone }).zone, zone);
for (let i = 0; i < count / 20; i++)
  assert.equal(batch('Prepare a checklist, a budget and a timeline for project ' + i).length, 3);
console.log('parsing passed');
const days = Array.from({ length: 7300 }, (_, i) => D.fromISO('2027-01-01').plus({ days: i }).toISODate());
c.atomic(() => {
  for (let i = 0; i < count; i++) c.save({ ...sample, title: 'Race ' + i, day: days[i % days.length] });
});
assert.equal(c.events.size, count);
const times = [];
for (let i = 0; i < 20; i++) {
  const t = performance.now();
  c.list(days[0], days[730], 'Race 172');
  times.push(performance.now() - t);
}
console.log({ events: count, searchP95ms: times.sort((a, b) => a - b)[18] });
const recurring = normalize({ ...sample, repeat: 'daily' });
const to = D.fromISO(sample.day).plus({ days: 999 }).toISODate();
for (let i = 0; i < count / 100; i++) assert.equal(between(recurring, sample.day, to).length, 1000);
console.log('occurrences passed', count * 10);
const e = c.save({ ...sample, title: 'Delivery', alerts: [] });
for (let batch = 0; batch < count / 100; batch++) {
  c.atomic(() => {
    for (let i = 0; i < 1000; i++) c.snooze(e.id, e.day, 1);
  });
  const due = Date.now() + 120000;
  assert.equal(c.poll(due).length, 1000);
  assert.equal(c.poll(due).length, 0);
  c.db.exec('DELETE FROM alarms WHERE due=-1');
}
c.close();
console.log('simulated snooze deliveries', count * 10);
console.timeEnd('calendar');
