'use strict';
const profiles = {
  jarvis: 'Be calm, warm and composed. Occasional gentle humor is welcome.',
  professional: 'Keep replies direct and professional. No banter.',
  friendly: 'Use an encouraging conversational tone.',
  focus: 'Only essential details, no small talk.',
  custom: 'Adapt to the requested style.',
};
function direction(p) {
  return (
    profiles[p.personality] +
    (p.shortReplies ? ' Lead with the answer. Keep it brief.' : '') +
    (p.noSir ? ' Do not use honorifics.' : '')
  );
}
function prefs(input, next) {
  if (Object.hasOwn(profiles, input.personality)) next.personality = input.personality;
  for (const k of [
    'noSir',
    'shortReplies',
    'breaks',
    'nights',
    'exportsEnabled',
    'adaptiveVoice',
    'learnSequences',
    'captionsOnly',
  ])
    if (typeof input[k] === 'boolean') next[k] = input[k];
  if (Number.isInteger(input.frequency) && input.frequency >= 1 && input.frequency <= 6)
    next.frequency = input.frequency;
  for (const k of ['quietStart', 'quietEnd'])
    if (Number.isInteger(input[k]) && input[k] >= 0 && input[k] < 24) next[k] = input[k];
  if (
    Number.isSafeInteger(input.focusUntil) &&
    input.focusUntil >= 0 &&
    input.focusUntil <= Date.now() + 86400000
  )
    next.focusUntil = input.focusUntil;
}
function command(raw, now = Date.now(), settings = {}) {
  const t = raw
    .toLowerCase()
    .replace(/[.!?]+$/, '')
    .trim();
  if (/^(?:check in less(?: often)?|fewer check.ins|kam bola karo|kam poocha karo)$/.test(t))
    return { frequency: Math.max(1, (settings.frequency || 3) - 1) };
  if (/^(?:check in more(?: often)?|more check.ins|zyada poocha karo)$/.test(t))
    return { frequency: Math.min(6, (settings.frequency || 3) + 1) };
  if (/^(?:stop (?:the )?progress updates|updates band karo)$/.test(t)) return { updates: false };
  if (/^(?:resume progress updates|updates chalu karo)$/.test(t)) return { updates: true };
  if (/^(?:stop (?:the )?late night check.ins|raat ko mat poochna)$/.test(t)) return { nights: false };
  if (/^(?:stop calling me sir|don['’]?t call me sir)$/.test(t)) return { noSir: true };
  if (/^call me sir$/.test(t)) return { noSir: false };
  if (/^(?:keep (?:your )?(?:answers|replies) short(?:er)?|short answers|short mein bolo)$/.test(t))
    return { shortReplies: true, concise: true };
  if (/^(?:detailed answers|longer replies)$/.test(t)) return { shortReplies: false, concise: false };
  if (/^(?:stop suggesting breaks|don['’]?t suggest breaks(?: again)?)$/.test(t)) return { breaks: false };
  if (/^(?:only show captions|captions only|sirf captions)$/.test(t)) return { captionsOnly: true };
  if (/^(?:resume normal mode|normal mode|end focus mode)$/.test(t))
    return { focusUntil: 0, captionsOnly: false, personality: 'jarvis' };
  const m = t.match(/^(?:jarvis,? )?(?:focus mode|do not disturb|don['’]?t disturb me)(?: for (.+))?$/);
  if (m) {
    const duration = m[1]
      ? require('./utilities').parseUtility('set a timer for ' + m[1])?.duration
      : 3600000;
    if (!duration || duration > 86400000) throw Error('Choose a focus duration of up to 24 hours.');
    return { focusUntil: now + duration };
  }
  const p = t.match(
    /^(?:use |switch to )?(professional|friendly|jarvis|focus|custom) (?:personality|style)$/,
  );
  if (p) return { personality: p[1] };
}
function tone(p, failed, invitation, now = new Date()) {
  if (!p.adaptiveVoice || p.tone !== 'calm') return p.tone;
  if (failed || invitation?.kind === 'night' || now.getHours() >= 22 || now.getHours() < 7) return 'gentle';
  if (p.personality === 'friendly' && !invitation) return 'bright';
  return 'calm';
}
module.exports = { profiles, prefs, command, direction, tone };

// Neutral statements about actual progress only. Never narrate page or model text.
function progress(p, view, previous) {
  const hi = p.language === 'hinglish',
    stats = view.progress;
  const signature = JSON.stringify([view.job, view.title, stats?.complete, stats?.count, stats?.i]);
  if (signature === previous) return;
  let text;
  if (stats?.count > 0)
    text = hi
      ? stats.total + ' mein se ' + stats.count + ' sources check ho gaye.'
      : stats.count + ' of ' + stats.total + ' sources checked.';
  else if (stats?.jobs && Number.isInteger(stats.complete))
    text = hi
      ? stats.total + ' mein se ' + stats.complete + ' steps poore hue.'
      : stats.complete + ' of ' + stats.total + ' steps completed.';
  else if (/retry|reconnect|recover/i.test(view.title))
    text = hi
      ? 'Connection mein dikkat hai. Dobara koshish kar raha hoon.'
      : 'The connection was interrupted. I’m trying again.';
  else if (/research|source|search|checking/i.test(view.title))
    text = hi ? 'Main sources check kar raha hoon.' : 'I’m checking the available sources.';
  else if (/export|pdf|saving/i.test(view.title))
    text = hi ? 'File taiyaar ho rahi hai.' : 'I’m preparing the file.';
  else
    text = hi
      ? 'Kaam jaari hai. Aap beech mein badlav bata sakte hain.'
      : 'Still working. You can interrupt me with a correction.';
  return { signature, text };
}
module.exports.progress = progress;
