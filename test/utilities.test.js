'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { parseUtility, Utilities } = require('../src/utilities');

const local = (day, hour, minute = 0) => new Date(2026, 0, day, hour, minute).getTime();
const now = local(7, 11, 30); // Wednesday
const parse = (input) => parseUtility(input, now);

function fixtures(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now });
  const dataDir = fs.mkdtempSync(path.join(process.cwd(), '.jarvis-test-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const alerts = [];
  const open = () => {
    const tools = new Utilities({ dataDir, onAlert: (alert) => alerts.push(alert) });
    t.after(() => tools.dispose());
    return tools;
  };
  return { dataDir, open, alerts };
}

test('typed and spoken timers, fractions, labels, common abbreviations', () => {
  const cases = [
    ['Jarvis, set a timer for five minutes.', 300],
    ['start a timer for one and a half hours', 5400],
    ['start a twenty-five minute timer called Tea', 1500],
    ['timer for half an hour', 1800],
    ['set a timer for a quarter of an hour', 900],
    ['set a timer for 1h30m', 5400],
    ['could you please set a 5-minute timer?', 300],
    ['set a timer for ninety seconds', 90],
    ['set timer for 1 hour and thirty minutes and five seconds', 5405],
    ['start a timer for two point five minutes', 150],
    ['set a timer for an hour', 3600],
    ['twenty second timer', 20],
  ];
  for (const [request, seconds] of cases) {
    const command = parse(request);
    assert.equal(command.kind, 'timer', request);
    assert.equal(command.duration, seconds * 1000, request);
    assert.deepEqual(command, JSON.parse(JSON.stringify(command)), request);
  }
  assert.equal(parse(cases[2][0]).text, 'Tea');
  for (const request of [
    'timer for bananas',
    'timer for zero seconds',
    'timer for 5000 days',
    'timer for -1 minute',
  ]) {
    assert.equal(parse(request).kind, 'hint', request);
  }
});

test('relative reminders keep the message intact, including prepositions', () => {
  for (const input of [
    'remind me in 5 minutes to go to the store',
    'remind me to go to the store in five minutes',
  ]) {
    assert.deepEqual(parse(input), {
      kind: 'reminder',
      title: 'Set reminder',
      duration: 300000,
      text: 'go to the store',
    });
  }
  assert.equal(parse('remind me to check in at work in twenty seconds').text, 'check in at work');
  assert.equal(parse('wake me up in half an hour').duration, 1800000);
  assert.equal(parse('remind me to read a book').kind, 'hint');
});

test('local appointments, midnight, noon, AM/PM and weekly rollover', () => {
  const cases = [
    ['remind me to call Sam tomorrow at 8 AM', local(8, 8)],
    ['remind me tomorrow at eight a m to call Sam', local(8, 8)],
    ['remind me to call Sam at three fifteen pm', local(7, 15, 15)],
    ['remind me to call Sam at 12:05 p.m.', local(7, 12, 5)],
    ['remind me to call Sam on Wednesday at seven a m', local(14, 7)],
    ['remind me Friday at 15:00 to call Sam', local(9, 15)],
    ['remind me to call Sam at noon', local(7, 12)],
    ['set a reminder for 12 AM to call Sam', local(8, 0)],
    ['set a reminder for 07:45 to call Sam', local(8, 7, 45)],
  ];
  for (const [request, dueAt] of cases) {
    const command = parse(request);
    assert.equal(command.dueAt, dueAt, request);
    assert.equal(command.text, 'call Sam', request);
  }
  assert.equal(parse('set an alarm for midnight').dueAt, local(8, 0));
  assert.equal(parse('wake me up at six oh five').dueAt, local(8, 6, 5));
  assert.equal(parse('set an alarm for 25:01').kind, 'hint');
  assert.equal(parse('set an alarm for 7:60').kind, 'hint');
  assert.equal(parse('set an alarm for today at 7:00').kind, 'hint');
});

test('safe arithmetic handles precedence, spoken numbers and percentages', () => {
  const cases = [
    ['what is 2 + 3 × 5?', '17'],
    ['what is 2x3', '6'],
    ['calculate (2+3)*5', '25'],
    ['how much is three point five times four', '14'],
    ['calculate 2^3^2', '512'],
    ['what is two to the power of three', '8'],
    ['what is ten squared', '100'],
    ['what is square root of sixteen', '4'],
    ['what is negative eight divided by four', '-2'],
    ['what is 15 percent of 220', '33'],
    ['calculate twenty percent of two thousand three hundred and fifty', '470'],
    ['what is 0.1 + 0.2?', '0.3'],
  ];
  for (const [request, value] of cases) {
    const command = parse(request);
    assert.equal(command.kind, 'calculate', request);
    assert.equal(command.text, value, request);
  }
  for (const expr of ['1/0', '2+process.exit(4)', 'sqrt(-1)', '2+(3', '3*4)', '2^^3', '5+', '2^9999']) {
    assert.notEqual(parse('calculate ' + expr)?.kind, 'calculate', expr);
  }
});

test('conversions respect dimensions and local US volume units', () => {
  for (const [request, value] of [
    ['convert 212 degrees Fahrenheit to Celsius', '100 degrees Celsius'],
    ['what is -40°C in Fahrenheit', '-40 degrees Fahrenheit'],
    ['convert 273.15 kelvin to celsius', '0 degrees Celsius'],
    ['how many feet are in one mile', '5,280 feet'],
    ['convert 1 foot to inches', '12 inches'],
    ['convert 5 in to cm', '12.7 centimeters'],
    ['convert 3 feet to yards', '1 yard'],
    ['how many ounces are in 5 pounds', '80 ounces'],
    ['what is one gallon in cups', '16 US cups'],
    ['how many seconds are in an hour', '3,600 seconds'],
    ['convert five kilometers into meters', '5,000 meters'],
  ])
    assert.equal(parse(request)?.text, value, request);
  assert.equal(parse('convert 2 feet to pounds'), null);
  assert.match(parse('convert -500 celsius to kelvin').text, /absolute zero/);
});

test('unknown requests leave room for Windows, browser and optional AI routing', () => {
  for (const input of [
    null,
    undefined,
    [],
    {},
    '',
    'hello world',
    'time in Sydney Opera House',
    'play hello by adele on YouTube',
    'open notepad',
    'read my screen',
    'set volume to 80 percent',
    'go to the next tab',
    'type what is 4 plus 4',
    'tell me a story',
    'open calculator',
    '0'.repeat(2049),
  ]) {
    assert.equal(parse(input), null, String(input));
  }
});

test('notes are local, listed newest first and preserved across restarts', async (t) => {
  const { open } = fixtures(t);
  const first = open();
  await first.run(parse('save a note: Buy milk.'));
  await first.run(parse('take a note that I need to phone Ben!'));
  first.dispose();
  const tools = open();
  const records = tools.list();
  assert.deepEqual(
    records.map((r) => r.text),
    ['Buy milk.', 'I need to phone Ben!'],
  );
  for (const record of records) {
    assert.equal(record.dueAt, null);
    assert.equal(record.kind, 'note');
    assert.ok(record.id);
    assert.equal(record.createdAt, now);
  }
  records[0].text = 'mutation outside class';
  const response = await tools.run(parse('show my notes'));
  assert.match(response.text, /phone Ben/);
  assert.equal(response.detail, 'Buy milk.');
  const ambiguous = parse('delete my note');
  assert.ok(ambiguous.confirm);
  await tools.run(ambiguous);
  assert.equal(tools.list().length, 2);
  const latest = parse('delete my last note');
  assert.ok(latest.confirm);
  await tools.run(latest);
  assert.deepEqual(
    tools.list().map((r) => r.text),
    ['Buy milk.'],
  );
  await tools.run(parse('delete all notes'));
  assert.equal(open().list().length, 0);
});

test('timers and reminders alert once, survive restart, cancel safely', async (t) => {
  const { open, alerts } = fixtures(t);
  const first = open();
  await first.run(parse('set timer for five seconds called Tea'));
  await first.run(parse('remind me to stretch in 5 seconds'));
  await first.run(parse('set timer for ten seconds'));
  await first.run(parse('set an alarm for 8 pm'));
  await first.run(parse('take a note keep me'));
  assert.equal(first.list().length, 5);
  const cancel = parse('cancel my last timer');
  assert.ok(cancel.confirm);
  await first.run(cancel);
  await first.run(parse('cancel all alarms'));
  assert.equal(first.list().length, 3);
  t.mock.timers.tick(4999);
  assert.equal(alerts.length, 0);
  first.dispose();
  t.mock.timers.tick(5000);
  assert.equal(alerts.length, 0);
  const second = open();
  t.mock.timers.tick(1);
  assert.deepEqual(
    alerts.map((a) => a.title),
    ['Timer', 'Reminder'],
  );
  assert.match(alerts[0].text, /Tea/);
  assert.equal(alerts[1].text, 'stretch');
  assert.deepEqual(
    second.list().map((e) => e.text),
    ['keep me'],
  );
  second.dispose();
  open();
  t.mock.timers.tick(100000);
  assert.equal(alerts.length, 2);
});

test('timers recheck long delays and updating the list reschedules the earliest one', async (t) => {
  const { open, alerts } = fixtures(t);
  const tools = open();
  await tools.run(parse('timer for 35 days'));
  await tools.run(parse('timer for 2 minutes'));
  t.mock.timers.tick(60000);
  assert.equal(alerts.length, 0);
  t.mock.timers.tick(60000);
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].text, /2 minutes/);
  assert.equal(tools.list().length, 1);
  await tools.run(parse('cancel all timers'));
  t.mock.timers.tick(36 * 86400000);
  assert.equal(alerts.length, 1);
});

test('a corrupt store is not silently overwritten, unrelated commands still work', async (t) => {
  const { dataDir, open } = fixtures(t);
  const file = path.join(dataDir, 'utilities.json');
  fs.writeFileSync(file, '{broken');
  const tools = open();
  assert.match((await tools.run(parse('save a note something'))).text, /untouched/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
  assert.equal((await tools.run(parse('what is 1+2'))).text, '3');
});

test('local clock, supported zones, date, greeting, coin and dice', async (t) => {
  const { open } = fixtures(t);
  const tools = open();
  for (const input of [
    'hello',
    'what time is it?',
    'what is the date?',
    'roll a die',
    'flip a coin',
    'what time is it in London?',
  ]) {
    assert.ok((await tools.run(parse(input))).text, input);
  }
  assert.match((await tools.run(parse('what day is it?'))).text, /Wednesday/);
  assert.match((await tools.run(parse('tell me the time'))).text, /11:30/);
  assert.equal(parse('what time is it in new york').zone, 'America/New_York');
});

test('status uses the soonest deadline and the most recently recorded note', async (t) => {
  const { open } = fixtures(t);
  const tools = open();
  for (const request of [
    'start a timer for two minutes called Wash',
    'start a timer for an hour and a half',
    'remind me to rest in 5 minutes',
    'remind me to eat lunch in 30 minutes',
    'save a note bring a towel',
    'remember that I parked on level 4',
  ]) {
    const command = parse(request);
    assert.notEqual(command.kind, 'hint', request);
    await tools.run(command);
  }
  t.mock.timers.tick(30000);
  assert.deepEqual(await tools.run(parse('How much time is left on my timer?')), {
    text: '1 minute 30 seconds remaining.',
    detail: 'Wash',
  });
  assert.match((await tools.run(parse('What’s my next reminder?'))).text, /rest/);
  assert.equal((await tools.run(parse('Read my last note'))).text, 'I parked on level 4');
  assert.equal(parse('What time is it right now?').kind, 'clock');
  assert.equal(parse('What day is it today?').kind, 'date');
  assert.equal(parse('What time is it in Vancouver?').zone, 'America/Vancouver');
  assert.equal(parse('set a reminder for today at 3 pm to start a timer').kind, 'reminder');
});
