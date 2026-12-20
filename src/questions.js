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
  if (/^(?:build|make|create|design) (?:a )?(?:visual|design|creative) brief$/i.test(t))
    return { need: 'design', title: 'Create visual brief', scope: 'studio' };
  const rem = t.match(/^(?:remind me|(?:set|create) (?:a )?reminder)(?: to (.+))?$/i);
  if (rem && parseUtility(t)?.kind !== 'reminder')
    return { need: 'reminder', scope: 'utility', title: 'Set reminder', message: rem[1] };
  if (
    /^(?:help me (?:choose|plan|decide|design|organize)|guide me (?:through|in)|ask me questions (?:about|to plan)|plan with me) .{2,500}$/i.test(
      t,
    ) &&
    !privateIntent(t)
  )
    return { need: 'advice', scope: 'model', request: t, title: 'Plan together' };
  const guide = t.match(
    /^(?:find|recommend|suggest)(?: me)? (?:a |an |the )?(?:good|best|suitable) (.{2,80})$/i,
  );
  if (
    guide &&
    !/\b(?:prices?|deals?|send|share|if|then|link|discord|close|open|cheapest|latest)\b/i.test(t) &&
    !privateIntent(t) &&
    !/\b(?:budget|under|below|within|for|how|way|ways|places?|movies?|songs?|recipes?|restaurants?|news|rates?|interest|hotels?|flights?|tips|time|route)\b|[₹$£]|\d{4}/i.test(
      guide[1],
    ) &&
    (/^(?:find|recommend|suggest)(?: me)? (?:a |an )/i.test(t) || /^(?:recommend|suggest)/i.test(t))
  )
    return { need: 'brief', scope: 'studio', title: 'Compare recommendations', product: guide[1] };
}
function form(d, lang, partial = {}) {
  const hi = lang === 'hinglish',
    field = (key, type, label, extra = {}) => ({ key, type, label, ...extra });
  const spec = {
    design: [
      hi ? 'Title, rang aur image chuniye.' : 'Choose a title, accent and optional image.',
      [
        field('title', 'text', 'Title'),
        field('color', 'color', 'Accent'),
        field('image', 'image', 'Reference image'),
      ],
    ],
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
  if (!spec) return;
  const fields = spec[1].filter((f) => !partial[f.key]);
  const prompt =
    d.need === 'brief' && fields.length === 1
      ? partial.uses
        ? hi
          ? 'Budget kitna hai?'
          : 'What is your budget?'
        : hi
          ? 'Kis kaam ke liye?'
          : 'What will you use it for?'
      : spec[0];
  return { version: 1, prompt, fields };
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
    case 'design': {
      const title = plain(v.title, 80);
      const color = v.color || '#7963ff';
      if (!/^#[0-9a-f]{6}$/i.test(color)) throw Error('Choose a valid color.');
      if (
        v.image &&
        (typeof v.image !== 'string' ||
          v.image.length > 320000 ||
          !/^data:image\/jpeg;base64,\/9j\/[a-z0-9+/]+=*$/i.test(v.image))
      )
        throw Error('Choose a smaller photo.');
      return { title, color, image: v.image || '' };
    }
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
  if (d.need === 'brief' && /^no limit$/i.test(t)) return { budget: 'No limit' };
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
    case 'design':
      return { title: t };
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
      if (!budget)
        return /^(?:gaming|programming|editing|studies|general use|photography|travel|office|sports|work|music|school|college)(?:(?:,? | and | aur )(?:gaming|programming|editing|studies|work|music|travel|office|both))*$/i.test(
          t,
        )
          ? { uses: t }
          : undefined;
      const uses = t
        .replace(budget[0], ' ')
        .replace(/\b(?:around|about|under|for|both|budget|and|aur|is|my|mera|hai)\b|,/gi, ' ')
        .trim();
      return uses ? { uses, budget: budget[0].trim() } : { budget: budget[0].trim() };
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
function design(fields) {
  const { title, color, image } = resolve({ need: 'design' }, fields);
  const escape = title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const html =
    '<style>body{margin:0;color:#f8f6ff;font:16px system-ui;background:#10111b}article{margin:6vw;padding:6vw;background:linear-gradient(145deg,' +
    color +
    '47,transparent);border-radius:24px}small{letter-spacing:.18em}h1{font-size:clamp(30px,6vw,80px);letter-spacing:-.055em;overflow-wrap:anywhere}figure{margin:0;border-radius:20px;overflow:hidden;min-height:12vh;background:' +
    color +
    '}img{width:100%;display:block}footer{margin-top:18px;font-family:monospace}</style><article><small>CREATIVE DIRECTION &nbsp; / &nbsp; 01</small><h1>' +
    escape +
    '</h1><figure>' +
    (image ? '<img alt="Selected reference" src="' + image + '">' : '') +
    '</figure><footer>ACCENT &nbsp; ' +
    color +
    '</footer></article>';
  return { kind: 'app', title, html };
}
module.exports = { design, identify, form, resolve, spoken, item };
