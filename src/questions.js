'use strict';
const { parseUtility } = require('./utilities');
const { hasSecret, privateIntent } = require('./tasks');
const purposes = ['Gaming', 'Programming', 'Editing', 'Studies', 'General use'];
// A field supplies data to a fixed tool. Never turn user answers into tool names.
function identify(text) {
  const t = text.trim().replace(/[.!?]+$/, '');
  if (/^(?:set|change|adjust) (?:the )?(?:system )?volume(?: to)?$/i.test(t))
    return { need: 'volume', scope: 'desktop', title: 'Set volume' };
  if (/^(?:play (?:a song |music )?on youtube|youtube par gaana bajao|youtube play)$/i.test(t))
    return { need: 'song', scope: 'browser', title: 'Play on YouTube' };
  if (/^(?:deep )?research(?: (?:on|about))?$/i.test(t))
    return { need: 'topic', scope: 'studio', title: 'Research public sources', deep: /^deep/i.test(t) };
  const rem = t.match(/^(?:remind me|(?:set|create) (?:a )?reminder)(?: to (.+))?$/i);
  if (rem && parseUtility(t)?.kind !== 'reminder')
    return { need: 'reminder', scope: 'utility', title: 'Set reminder', message: rem[1] };
  const guide = t.match(
    /^(?:find|recommend|suggest)(?: me)? (?:a |an |the )?(?:good|best|suitable) (.{2,80})$/i,
  );
  if (
    guide &&
    !/\b(?:prices?|deals?|send|share|if|then|link|discord|close|open|cheapest|latest)\b/i.test(t) &&
    !privateIntent(t) &&
    /\b(?:laptops?|computers?|phones?|monitors?|cameras?|tablets?|headphones?|earbuds?|keyboards?|printers?|desktops?|chairs?|bikes?|watches?|tvs?|speakers?|routers?|consoles?)\b/i.test(
      t,
    )
  )
    return { need: 'brief', scope: 'studio', title: 'Compare recommendations', product: guide[1] };
}
function form(d, lang) {
  const hi = lang === 'hinglish',
    field = (key, type, label, extra = {}) => ({ key, type, label, ...extra });
  const spec = {
    volume: [
      hi ? 'Volume kitna rakhu?' : 'What volume should I set?',
      [field('volume', 'range', 'Volume %', { min: 0, max: 100, value: 30 })],
    ],
    song: [
      hi ? 'Kaunsa gaana bajaun?' : 'What should I play on YouTube?',
      [field('song', 'text', 'Song or artist')],
    ],
    topic: [
      hi ? 'Kis topic par research karun?' : 'What should I research?',
      [field('topic', 'text', 'Public research topic')],
    ],
    reminder: [
      hi ? 'Reminder kab lagaun?' : 'When should I remind you?',
      [
        ...(!d.message ? [field('message', 'text', 'Remind me to')] : []),
        field('date', 'date', 'Date'),
        field('time', 'time', 'Time'),
      ],
    ],
    brief: [
      hi ? 'Kis kaam ke liye aur kitna budget?' : 'What will you use it for, and what’s your budget?',
      [
        field('uses', 'multi', 'Priorities', { options: purposes }),
        field('budget', 'text', 'Budget with currency or no limit'),
      ],
    ],
  }[d.need];
  if (spec) return { version: 1, prompt: spec[0], fields: spec[1] };
}
function plain(x, max = 180) {
  if (typeof x !== 'string' || !x.trim() || x.length > max || hasSecret(x) || /[\r\n]/.test(x))
    throw Error('Enter a short answer without credentials.');
  return x.trim();
}
function publicInput(x) {
  const v = plain(x);
  if (privateIntent(v) || /\b(?:then|send|share|discord|password|api key)\b/i.test(v))
    throw Error('Enter only the public search words.');
  return v;
}
function resolve(d, v, now = Date.now()) {
  if (!v || typeof v !== 'object') throw Error('Answer the question first.');
  switch (d.need) {
    case 'volume': {
      const n = plain(v.volume, 4);
      if (!/^\d{1,3}$/.test(n) || +n > 100) throw Error('Choose 0 to 100 percent.');
      return { volume: +n };
    }
    case 'song':
    case 'topic':
      return { [d.need]: publicInput(v[d.need]) };
    case 'reminder': {
      const text = plain(d.message || v.message);
      let dueAt;
      if (v.when) {
        const a = parseUtility('remind me to call ' + plain(v.when), now);
        if (a?.kind === 'reminder') dueAt = a.dueAt || now + a.duration;
      } else {
        const stamp = plain(v.date) + 'T' + plain(v.time);
        if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(stamp)) throw Error('Choose a date and time.');
        const date = new Date(stamp);
        if (
          [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()].join(
            '-',
          ) === stamp.split(/[-T:]/).map(Number).join('-')
        )
          dueAt = +date;
      }
      if (!(dueAt > now && dueAt - now <= 366 * 86400000))
        throw Error('Choose a future time within one year.');
      return { text, dueAt };
    }
    case 'brief': {
      const uses = Array.isArray(v.uses) ? v.uses.map((x) => publicInput(x)) : [publicInput(v.uses)];
      if (!uses.length || uses.length > 6) throw Error('Pick at least one priority.');
      return { uses, budget: publicInput(v.budget) };
    }
    default:
      throw Error('Unknown question.');
  }
}
function spoken(d, text) {
  const t = text.trim();
  if (
    /^(?:cancel|stop|pause|resume|retry|start|play|open|close|turn|set|change|send|share|show|tell|create|read|forget|remember|take a note|what|how|why|no|yes|nahi|haan)\b/i.test(
      t,
    )
  )
    return;
  switch (d.need) {
    case 'song':
    case 'topic':
      return { [d.need]: t };
    case 'volume': {
      const m = t.match(/^(\d{1,3})\s*(?:%|percent)?$/i);
      if (m) return { volume: m[1] };
      break;
    }
    case 'reminder': {
      if (d.message && /^(in |at |today |tomorrow |(?:on )?\w+day )/i.test(t)) return { when: t };
      const m = t.match(/^(?:to )?(.+?) ((?:tomorrow at|today at|in|at) .+)$/i);
      if (m && !d.message) return { message: m[1], when: m[2] };
      break;
    }
    case 'brief': {
      const budget = t.match(
        /(?:₹|rs\.?|inr|cad|usd|£|\$)?\s*\d[\d,.]*\s*(?:k|lakh|rupees|dollars)?\b|no limit/i,
      );
      if (!budget) return;
      const uses = t
        .replace(budget[0], ' ')
        .replace(/\b(?:around|about|under|for|both|budget|and|aur)\b|,/gi, ' ')
        .trim();
      if (uses) return { uses, budget: budget[0].trim() };
    }
  }
}
function item(d, v) {
  if (d.need === 'song')
    return {
      scope: 'browser',
      action: { kind: 'youtube', engine: 'youtube', query: v.song, title: d.title },
    };
  if (d.need === 'volume')
    return {
      scope: 'desktop',
      action: { kind: 'desktop', op: 'volume', mode: 'set', value: v.volume, title: d.title },
    };
  if (d.need === 'reminder') {
    if (v.dueAt <= Date.now()) throw Error('That reminder time has passed. Revise the request.');
    return { scope: 'utility', action: { kind: 'reminder', title: d.title, ...v } };
  }
  if (d.need === 'topic' || d.need === 'brief')
    return {
      scope: 'studio',
      op: 'research',
      title: d.title,
      query: v.topic || [d.product, ...v.uses, 'budget', v.budget].join(' '),
    };
}
module.exports = { identify, form, resolve, spoken, item };
