'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomInt, randomUUID } = require('node:crypto');

const small =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const tens = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const digits = new Map([...tens.map((word, i) => [word, i * 10]), ...small.map((word, i) => [word, i])]);

// Convert spoken numbers without accepting arbitrary JS literals or code.
function numberWords(input) {
  const words =
    input
      .toLowerCase()
      .replace(/\b([a-z]+)-(?=[a-z]+\b)/g, '$1 ')
      .match(/[a-z]+|\d*\.?\d+|[^\s]/g) || [];
  const output = [];
  for (let i = 0; i < words.length; ) {
    if (!digits.has(words[i])) {
      output.push(words[i++]);
      continue;
    }
    let total = 0,
      group = 0;
    do {
      const n = digits.get(words[i++]);
      group += n;
      if (n >= 20 && digits.get(words[i]) < 10) group += digits.get(words[i++]);
      if (words[i] === 'hundred') {
        group *= 100;
        i++;
      } else if (!['thousand', 'million'].includes(words[i])) break;
      if (['thousand', 'million'].includes(words[i])) {
        total += group * (words[i++] === 'million' ? 1e6 : 1e3);
        group = 0;
      }
      if (words[i] === 'and') i++;
    } while (digits.has(words[i]));
    let value = String(total + group);
    if (words[i] === 'point' && digits.get(words[i + 1]) < 10) {
      i++;
      value += '.';
      while (digits.get(words[i]) < 10) value += digits.get(words[i++]);
    }
    output.push(value);
  }
  return output.join(' ');
}

const format = (n, maximumSignificantDigits = 12) =>
  new Intl.NumberFormat('en-US', { maximumSignificantDigits }).format(n);
const clock = (time, opts = {}) =>
  new Date(time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', ...opts });
const when = (time) =>
  new Date(time).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
const counted = (n, name) => `${format(n)} ${name}${n === 1 ? '' : 's'}`;

// Recursive-descent arithmetic with a bounded input size and no variable lookup.
function calculate(input) {
  const expression = numberWords(input)
    .replace(/\b(plus|added to)\b/g, '+')
    .replace(/\b(minus|negative)\b/g, '-')
    .replace(/\b(times|x|multiplied by)\b/g, '*')
    .replace(/\b(divided by|over)\b/g, '/')
    .replace(/\bsquare root of\b/g, 'sqrt')
    .replace(/\bsquared\b/g, '^ 2')
    .replace(/\bcubed\b/g, '^ 3')
    .replace(/\bto the power(?: of)?\b/g, '^')
    .replace(/\bpercent\b/g, '%')
    .replace(/% of\b/g, '% *')
    .replaceAll('×', '*')
    .replaceAll('÷', '/')
    .replaceAll('−', '-');
  if (!/^[0-9.()+\-*/^% ]+$/.test(expression.replace(/\b(?:pi|sqrt)\b/g, '1'))) return;
  const tokens = expression.split(' ');
  let i = 0;
  function take(token) {
    if (tokens[i] !== token) return false;
    i++;
    return true;
  }
  function factor() {
    if (take('-')) return -factor();
    if (take('+')) return factor();
    let value;
    if (take('(')) {
      value = sum();
      if (!take(')')) return NaN;
    } else if (take('pi')) value = Math.PI;
    else if (take('sqrt')) value = Math.sqrt(factor());
    else value = Number(tokens[i++]);
    if (take('%')) value /= 100;
    if (take('^')) value **= factor();
    return value;
  }
  function product() {
    let n = factor();
    while (i < tokens.length) {
      if (take('*')) n *= factor();
      else if (take('/')) n /= factor();
      else break;
    }
    return n;
  }
  function sum() {
    let n = product();
    while (i < tokens.length) {
      if (take('+')) n += product();
      else if (take('-')) n -= product();
      else break;
    }
    return n;
  }
  const result = sum();
  if (i === tokens.length && Number.isFinite(result)) return format(result);
}

// Scale and offset relative to a base unit in each dimension. Volume is US customary.
const units = new Map();
function unit(group, names, scale, offset = 0) {
  const [label, ...aliases] = names.split('|');
  for (const alias of [label, ...aliases]) units.set(alias, { group, label, scale, offset });
}
unit('length', 'meters|meter|metre|metres|m', 1);
unit('length', 'kilometers|kilometer|kilometre|kilometres|km', 1000);
unit('length', 'centimeters|centimeter|centimetre|centimetres|cm', 0.01);
unit('length', 'millimeters|millimeter|millimetre|millimetres|mm', 0.001);
unit('length', 'miles|mile|mi', 1609.344);
unit('length', 'yards|yard|yd', 0.9144);
unit('length', 'feet|foot|ft', 0.3048);
unit('length', 'inches|inch|in', 0.0254);
unit('weight', 'kilograms|kilogram|kg|kgs|kilo|kilos', 1000);
unit('weight', 'grams|gram|g', 1);
unit('weight', 'pounds|pound|lbs|lb', 453.59237);
unit('weight', 'ounces|ounce|oz', 28.349523125);
unit('volume', 'liters|liter|litre|litres|l', 1);
unit('volume', 'milliliters|milliliter|millilitre|millilitres|ml', 0.001);
unit('volume', 'US gallons|us gallons|us gallon|gallon|gallons|gal', 3.785411784);
unit('volume', 'US cups|us cups|cup|cups', 0.2365882365);
unit('speed', 'miles per hour|mph', 1.609344);
unit('speed', 'kilometers per hour|km/h|kph|km per hour', 1);
unit('temperature', 'degrees Celsius|celsius|c|centigrade', 1);
unit('temperature', 'degrees Fahrenheit|fahrenheit|f', 5 / 9, (-32 * 5) / 9);
unit('temperature', 'kelvin|k', 1, -273.15);
unit('time', 'days|day|d', 86400);
unit('time', 'hours|hour|hrs|hr|h', 3600);
unit('time', 'minutes|minute|mins|min', 60);
unit('time', 'seconds|second|secs|sec|s', 1);

function conversion(input) {
  let text = input
    .toLowerCase()
    .replace(/\bdegrees?\b|°/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const reversed = text.match(/^how many (.+?) (?:are (?:there )?)?in (.+)$/);
  if (reversed) text = reversed[2] + ' to ' + reversed[1];
  text = text.replace(/^(?:convert|what is|what's) /, '').replace(/^an? /, 'one ');
  const match = text.match(/^(.+) (?:to|in|into) (.+)$/);
  if (!match) return;
  const to = units.get(match[2]);
  if (!to) return;
  const fromParts = match[1].match(/^(.+?)(?: |(?<=\d))(us (?:gallons?|cups?)|[a-z/]+(?: per hour)?)$/);
  if (!fromParts) return;
  const from = units.get(fromParts[2]);
  if (!from || from.group !== to.group) return;
  const value = Number(numberWords(fromParts[1]).replace(/^(?:negative |minus |- )/, '-'));
  if (!Number.isFinite(value)) return;
  const base = value * from.scale + from.offset;
  if (from.group === 'temperature' && base < -273.1500001) return 'That is below absolute zero.';
  const result = (base - to.offset) / to.scale;
  if (!Number.isFinite(result)) return;
  const number = format(result, Number.isInteger(result) ? 12 : 7);
  let label = to.label;
  if (/^-?1$/.test(number) && !label.includes(' per ')) {
    label = label.startsWith('degrees ')
      ? label.replace('degrees', 'degree')
      : label.replace('feet', 'foot').replace('inches', 'inch').replace(/s$/, '');
  }
  return `${number} ${label}`;
}

function parseDuration(input) {
  const text = numberWords(input.replace(/(\d)-(?=[a-z])/gi, '$1 '))
    .replace(/^an? (?=(?:hour|minute|second|day)\b)/, '1 ')
    .replace(/(\d+) (hours?|minutes?|seconds?|days?) and (?:a )?half\b/g, '$1.5 $2')
    .replace(/(\d+) and (?:a )?half\b/g, '$1.5')
    .replace(/\bhalf (?:an? )?/g, '0.5 ')
    .replace(/\b(?:a )?quarter (?:of )?(?:an? )?/g, '0.25 ')
    .replace(/\ban?\b/g, '1')
    .replace(/ and /g, ' ');
  const parts = text.split(' ');
  let seconds = 0;
  for (let i = 0; i < parts.length; i += 2) {
    const suffix = parts[i + 1];
    const unit = units.get(suffix === 'm' ? 'min' : suffix);
    if (!unit || unit.group !== 'time') return;
    seconds += Number(parts[i]) * unit.scale;
  }
  if (seconds >= 1 && seconds <= 366 * 86400) return Math.round(seconds * 1000);
}

function durationText(ms) {
  let remaining = Math.max(0, Math.ceil(ms / 1000));
  const parts = [];
  for (const [name, length] of [
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
    ['second', 1],
  ]) {
    const n = Math.floor(remaining / length);
    if (n) parts.push(counted(n, name));
    remaining %= length;
  }
  return parts.join(' ') || '0 seconds';
}

function parseTime(input, now) {
  const text = input
    .toLowerCase()
    .replace(/([ap])\.?\s*m\.?$/, '$1m')
    .replace(/\bo['’]?clock\b/, '')
    .replace(/\bnoon\b/, '12 pm')
    .replace(/\bmidnight\b/, '12 am');
  const day = text.match(/\b(today|tomorrow|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  const time = numberWords(
    text
      .replace(/\b(on|at)\b/g, '')
      .replace(day?.[0] || '', '')
      .replace(/\boh\b/g, 'zero'),
  );
  const match = time.match(/^(\d{1,2})(?: (?:: )?(?:0 )?(\d{1,2}))?(?: ([ap]m))?$/);
  if (!match) return;
  let hour = Number(match[1]);
  const minute = Number(match[2] || 0);
  if (hour > 23 || minute > 59) return;
  if (match[3]) {
    if (hour < 1 || hour > 12) return;
    hour = (hour % 12) + (match[3] === 'pm' ? 12 : 0);
  }
  const date = new Date(now);
  const weekDay = 'sunday monday tuesday wednesday thursday friday saturday'.split(' ').indexOf(day?.[0]);
  const offset = weekDay >= 0 ? (weekDay + 7 - date.getDay()) % 7 : Number(day?.[0] === 'tomorrow');
  date.setDate(date.getDate() + offset);
  date.setHours(hour, minute, 0, 0);
  if (date <= now && day?.[0] !== 'today') date.setDate(date.getDate() + (weekDay >= 0 ? 7 : 1));
  if (date > now && date.getHours() === hour && date.getMinutes() === minute) return date.getTime();
}

function schedule(text, now) {
  const timer = text.match(
    /^(?:(?:start|set|create) )?(?:an? )?(?:timer (?:for )?(.+?)|(.+?) timer)(?: (?:named|called|for) (.+))?$/i,
  );
  if (timer) {
    const duration = parseDuration(timer[1] || timer[2]);
    if (duration)
      return { kind: 'timer', title: 'Set timer', duration, text: timer[3] || durationText(duration) };
    if (/^(?:(?:start|set|create) )?(?:a )?timer\b|^(?:start|set|create) (?!.*\breminder\b)/i.test(text)) {
      return {
        kind: 'hint',
        title: 'Timer',
        text: 'Try “set a timer for ten minutes”. Use a duration from one second to 366 days.',
      };
    }
  }
  const alarm = text.match(/^(?:(?:(?:set|create) )?(?:an? )?alarm|wake me up) (?:for )?(.+)$/i);
  if (alarm) {
    const duration = /^in /i.test(alarm[1]) && parseDuration(alarm[1].slice(3));
    if (duration) return { kind: 'reminder', title: 'Set alarm', duration, text: 'Time to wake up!' };
    const dueAt = parseTime(alarm[1], now);
    if (dueAt) return { kind: 'reminder', title: 'Set alarm', dueAt, text: 'Time to wake up!' };
    return { kind: 'hint', title: 'Alarm', text: 'Try “set an alarm for 7:30 AM”.' };
  }
  const reminder = text.match(/^(?:remind me|(?:set|create) (?:a )?reminder) (.+)$/i);
  if (!reminder) return;
  let message, time;
  const suffix =
    reminder[1].match(
      /^to (.+?) ((?:today|tomorrow|(?:on )?(?:mon|tues|wednes|thurs|fri|satur|sun)day) at .+)$/i,
    ) || reminder[1].match(/^to (.+) ((?:in|at) .+)$/i);
  const prefix = reminder[1].match(/^(.+?) to (.+)$/i);
  if (suffix) [, message, time] = suffix;
  else if (prefix) [, time, message] = prefix;
  if (time) {
    time = time.replace(/^for /i, '');
    const duration = /^in /i.test(time) && parseDuration(time.slice(3));
    const dueAt = !duration && parseTime(time, now);
    if (duration || dueAt) {
      return {
        kind: 'reminder',
        title: 'Set reminder',
        text: message,
        ...(duration ? { duration } : { dueAt }),
      };
    }
  }
  return {
    kind: 'hint',
    title: 'Reminder',
    text: 'Try “remind me to call Sam in ten minutes” or “remind me tomorrow at 9 AM to call Sam”.',
  };
}

const zoneNames = {
  ...Object.fromEntries(
    Intl.supportedValuesOf('timeZone').map((zone) => [
      zone.split('/').at(-1).replaceAll('_', ' ').toLowerCase(),
      zone,
    ]),
  ),
  'new york': 'America/New_York',
  'san francisco': 'America/Los_Angeles',
  'los angeles': 'America/Los_Angeles',
  london: 'Europe/London',
  chicago: 'America/Chicago',
  berlin: 'Europe/Berlin',
  paris: 'Europe/Paris',
  india: 'Asia/Kolkata',
  delhi: 'Asia/Kolkata',
  mumbai: 'Asia/Kolkata',
  dubai: 'Asia/Dubai',
  singapore: 'Asia/Singapore',
  tokyo: 'Asia/Tokyo',
  sydney: 'Australia/Sydney',
  utc: 'UTC',
};

function parseUtility(input, now = Date.now()) {
  if (typeof input !== 'string' || input.length > 2048) return null;
  const clean = input
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:hey )?jarvis,? /i, '')
    .replace(/^(?:please )?(?:(?:can|could|would) you )?(?:please )?/i, '');
  const note =
    clean.match(/^(?:take|save|make|write|add) (?:a |this )?note(?: that)?(?:[: ,]+)(.+)$/i) ||
    clean.match(/^remember that (.+)$/i);
  if (note) return { kind: 'note', title: 'Save note', text: note[1] };
  const text = clean.replace(/[?!.]+$/, '').replace(/,? please$/i, '');
  const lower = text.toLowerCase().replaceAll('’', "'");
  if (/^(?:hi|hello|hey|good (?:morning|afternoon|evening)|how are you)(?: jarvis)?$/.test(lower)) {
    return { kind: 'greet', title: 'Hello' };
  }
  if (/^(?:flip|toss) (?:a |the )?coin$/.test(lower)) return { kind: 'coin', title: 'Flip a coin' };
  if (/^roll (?:a |the )?di(?:e|ce)$/.test(lower)) return { kind: 'dice', title: 'Roll a die' };
  if (
    /^(?:what(?:'s| is) (?:the |today'?s )?date(?: today)?|what day is (?:it(?: today)?|today)|today'?s date|date)$/.test(
      lower,
    )
  ) {
    return { kind: 'date', title: 'Today' };
  }
  const time = lower
    .replace(/ (?:right )?now$/, '')
    .match(
      /^(?:what time is it|(?:what is|what's|tell me) the (?:current )?time|time)(?: (?:in |at )?(.+))?$/,
    );
  if (time && (!time[1] || Object.hasOwn(zoneNames, time[1]))) {
    return { kind: 'clock', title: 'Time', zone: time[1] ? zoneNames[time[1]] : null };
  }
  if (
    /^(?:how (?:long|much time)(?: is)? (?:left|remaining)(?: (?:on|for) (?:my |the )?timer)?|check (?:my |the )?timer)$/.test(
      lower,
    )
  ) {
    return { kind: 'status', title: 'Timer status', target: 'timer' };
  }
  const status = lower.match(
    /^(?:show|read|what is|what's|when is|when's) (?:my |the )?(?:(?:last|latest) (note)|next (reminder|timer|alarm))$/,
  );
  if (status)
    return {
      kind: 'status',
      title: status[1] ? 'Latest note' : 'Next ' + status[2],
      target: status[1] || status[2],
    };
  const list = lower.match(
    /^(?:(?:list|read|show|show me|what are) )?(?:all )?(?:my |the )?(?:active |pending )?(timer|reminder|alarm|note)s$/,
  );
  if (list) return { kind: 'list', title: 'Show ' + list[1] + 's', target: list[1] };
  const cancel = lower.match(
    /^(cancel|delete|clear|remove|stop) (?:(all) )?(?:my |the )?(?:(last|latest|most recent) )?(timer|reminder|alarm|note)(s?)$/,
  );
  if (cancel) {
    const [, , all, last, target, plural] = cancel;
    const which = all ? 'all' : last ? 'last' : 'only';
    const verb = target === 'note' ? 'Delete' : 'Cancel';
    const title = verb + ' ' + (all ? 'all ' : last ? 'last ' : '') + target + (all || plural ? 's' : '');
    return { kind: 'cancel', title, which, target, confirm: title + '?' };
  }
  const scheduled = schedule(text, now);
  if (scheduled) return scheduled;
  const converted = conversion(text);
  if (converted) return { kind: 'convert', title: 'Conversion', text: converted };
  const math = lower.replace(/^(?:calculate|compute|what is|what's|how much is|solve) /, '');
  if (
    math.length <= 512 &&
    /[+*/^%×÷−-]|\dx\d|\b(?:plus|added|minus|times|x|divided|over|multiplied|percent|squared|cubed|power|sqrt|square root|pi)\b/.test(
      math,
    )
  ) {
    const result = calculate(math);
    if (result) return { kind: 'calculate', title: 'Calculation', text: result };
    if (/^(?:calculate|compute|solve) /.test(lower))
      return {
        kind: 'hint',
        title: 'Calculation',
        text: 'I couldn’t evaluate that expression. Check the numbers and operators.',
      };
  }
  return null;
}

function valid(entry) {
  return (
    entry &&
    typeof entry.id === 'string' &&
    typeof entry.text === 'string' &&
    typeof entry.title === 'string' &&
    Number.isSafeInteger(entry.createdAt) &&
    (entry.kind === 'note'
      ? entry.dueAt === null
      : ['timer', 'reminder'].includes(entry.kind) && Number.isSafeInteger(entry.dueAt))
  );
}

class Utilities {
  constructor({ dataDir, onAlert = () => {} }) {
    this.file = path.join(dataDir, 'utilities.json');
    this.onAlert = onAlert;
    this.entries = [];
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (!Array.isArray(saved) || !saved.every(valid)) throw new Error('Invalid entries');
      this.entries = saved;
    } catch (error) {
      // Never overwrite an unreadable list of personal notes.
      this.unreadable = error.code !== 'ENOENT';
    }
    this.schedule();
  }

  list() {
    return this.entries.map((entry) => ({ ...entry }));
  }

  save(next) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = this.file + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(next), { mode: 0o600, flush: true });
    fs.renameSync(temp, this.file);
    if (fs.readFileSync(this.file, 'utf8') !== JSON.stringify(next))
      throw Error('The saved reminder list changed. Check it before trying again.');
    this.entries = next;
  }

  schedule() {
    clearTimeout(this.timeout);
    const due = this.entries.reduce((first, entry) => Math.min(first, entry.dueAt ?? Infinity), Infinity);
    if (due === Infinity || this.disposed) return;
    // Recheck after suspend or a wall clock change. Avoid Node's ~25 day timeout limit.
    this.timeout = setTimeout(
      () => {
        const now = Date.now();
        const due = this.entries.filter((e) => e.dueAt !== null && e.dueAt <= now);
        if (due.length) {
          const pending = this.entries.filter((e) => e.dueAt === null || e.dueAt > now);
          try {
            this.save(pending);
          } catch {
            this.entries = pending;
          }
        }
        this.schedule();
        for (const entry of due) {
          const text = entry.kind === 'timer' ? `Time’s up! ${entry.text}.` : entry.text;
          this.onAlert({ title: entry.title, text, detail: when(entry.dueAt) });
        }
      },
      Math.min(60_000, Math.max(0, due - Date.now())),
    );
    this.timeout.unref();
  }

  async run(action) {
    const now = Date.now();
    switch (action.kind) {
      case 'clock':
        return { text: clock(now, action.zone ? { timeZone: action.zone, timeZoneName: 'short' } : {}) };
      case 'date':
        return { text: new Date(now).toLocaleDateString('en-US', { dateStyle: 'full' }) };
      case 'greet':
        return { text: 'Hello! What can I do for you?' };
      case 'coin':
        return { text: randomInt(2) ? 'Heads.' : 'Tails.' };
      case 'dice':
        return { text: `You rolled a ${randomInt(1, 7)}.` };
      case 'calculate':
      case 'convert':
      case 'hint':
        return { text: action.text };
    }
    if (this.unreadable)
      return { failed: true, text: 'I can’t read utilities.json. Your saved data has been left untouched.' };
    const entries = this.entries.filter((e) => (e.title === 'Alarm' ? 'alarm' : e.kind) === action.target);
    if (action.kind === 'list' || action.kind === 'status') {
      if (!entries.length) return { text: `You have no ${action.target}s.` };
      if (action.target === 'note') entries.reverse();
      else entries.sort((a, b) => a.dueAt - b.dueAt);
      const [first] = entries;
      if (action.kind === 'status') {
        if (action.target === 'note') return { text: first.text };
        if (action.target === 'timer')
          return { text: durationText(first.dueAt - now) + ' remaining.', detail: first.text };
        return { text: when(first.dueAt) + '. ' + first.text };
      }
      const lines = entries.map((entry) =>
        entry.dueAt ? `${entry.text} · ${when(entry.dueAt)}` : entry.text,
      );
      return {
        text: `You have ${counted(lines.length, action.target)}. ${lines[0]}`,
        detail: lines.slice(1).join('\n'),
      };
    }
    try {
      if (action.kind === 'cancel') {
        if (!entries.length) return { text: `You have no ${action.target}s.` };
        if (action.which === 'only' && entries.length > 1)
          return { text: `You have several ${action.target}s. Try “delete my last ${action.target}”.` };
        const removed = new Set(action.which === 'all' ? entries : entries.slice(-1));
        this.save(this.entries.filter((e) => !removed.has(e)));
        this.schedule();
        return { text: `Removed ${counted(removed.size, action.target)}.` };
      }
      if (!['timer', 'reminder', 'note'].includes(action.kind)) throw new Error('Unknown action');
      const dueAt = action.kind === 'note' ? null : (action.dueAt ?? now + action.duration);
      if (dueAt !== null && (!Number.isSafeInteger(dueAt) || dueAt <= now))
        return { text: 'Please specify a time in the future.' };
      const title =
        action.kind === 'timer'
          ? 'Timer'
          : action.kind === 'note'
            ? 'Note'
            : action.title === 'Set alarm'
              ? 'Alarm'
              : 'Reminder';
      const entry = { id: randomUUID(), kind: action.kind, title, text: action.text, createdAt: now, dueAt };
      this.save([...this.entries, entry]);
      this.schedule();
      if (!dueAt)
        return { verified: true, evidence: 'persisted note', text: 'Note saved.', detail: entry.text };
      if (entry.kind === 'timer')
        return {
          verified: true,
          evidence: 'persisted timer',
          text: `Timer set for ${durationText(action.duration)}.`,
          detail: `Ends ${when(dueAt)}`,
        };
      return {
        verified: true,
        evidence: 'persisted deadline',
        text: `${title} set for ${when(dueAt)}.`,
        detail: entry.text,
      };
    } catch {
      return { failed: true, text: 'I couldn’t save that change. Check your local storage and try again.' };
    }
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timeout);
  }
}

module.exports = { parseUtility, Utilities };
