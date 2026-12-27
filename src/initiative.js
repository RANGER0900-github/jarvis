'use strict';
const { randomUUID } = require('node:crypto');
const minute = 60000;
// Suggestions are local, bounded and opt-in. Only fixed actions are available.
function suggest({
  now = Date.now(),
  activeSince,
  settings: p,
  artifact,
  pattern,
  learned,
  unfinished,
  lowBattery,
  busy,
  idleSeconds,
  preview = false,
}) {
  if (busy) return;
  const state = p.checkIns || {};
  const date = new Date(now),
    h = date.getHours();
  const day = date.getFullYear() + '-' + date.getMonth() + '-' + date.getDate();
  const today = state.day === day;
  if (
    !preview &&
    (!p.proactive ||
      idleSeconds >= 90 ||
      now - activeSince < 5 * minute ||
      now < state.until ||
      (today && state.count >= (p.frequency || 3)))
  )
    return;
  const hi = p.language === 'hinglish';
  const base = { id: randomUUID(), expires: now + 90000, day, project: p.project };
  function offer(kind, text, hinglish, label, action) {
    return {
      ...base,
      kind,
      text: hi ? hinglish : text,
      action,
      labels: [label, hi ? 'Baad mein' : 'Later', hi ? 'Aaj nahi' : 'Quiet today'],
    };
  }
  if (!preview && p.nights !== false && h >= 1 && h < 4 && (!today || !state.night)) {
    return offer(
      'night',
      'Sir, it’s ' +
        h +
        ':' +
        String(date.getMinutes()).padStart(2, '0') +
        ' AM. I think we both need some sleep. Shall I keep quiet until morning?',
      'Sir, raat ke ' + h + ' baj gaye hain. Hum dono ko thoda sona chahiye. Subah tak chup rahun?',
      hi ? 'Subah tak' : 'Until 8 AM',
      'quiet',
    );
  }
  const start = p.quietStart ?? 23,
    end = p.quietEnd ?? 8;
  if (!preview && (start > end ? h >= start || h < end : h >= start && h < end)) return;
  if (!preview && lowBattery && (!today || !state.battery))
    return offer(
      'battery',
      'Battery is at 20 percent or less. Open battery saver settings?',
      'Battery bees percent ya usse kam hai. Battery saver settings kholun?',
      hi ? 'Kholo' : 'Open settings',
      'battery',
    );
  if (!preview && learned?.project === p.project && learned && learned.expires > now) {
    const lines = learned.lines.join(' → ');
    return {
      ...offer(
        'routine',
        'Save these repeated steps as a routine? ' + lines,
        'Ye steps routine mein save karun? ' + lines,
        hi ? 'Save karo' : 'Remember',
        'rememberRoutine',
      ),
      learned,
    };
  }
  if (!preview && pattern?.mode === 'suggest' && pattern.expires > now) {
    return {
      ...offer(
        'routine',
        'You often open ' + pattern.to + ' after ' + pattern.from + '. Open it now?',
        pattern.from + ' ke baad aksar ' + pattern.to + ' kholte hain. Abhi kholun?',
        hi ? 'Kholo' : 'Open once',
        'open',
      ),
      pattern,
    };
  }
  if (
    !preview &&
    p.exportsEnabled !== false &&
    artifact &&
    p.files !== false &&
    p.projectTools !== false &&
    ['report', 'guide', 'research', 'sip'].includes(artifact.kind) &&
    now - artifact.at < 15 * minute &&
    now - artifact.at >= minute &&
    state.lastArtifact !== artifact.id
  ) {
    return {
      ...offer(
        'export',
        'Sir, I can turn the result you just made into a PDF. Want me to do that?',
        'Sir, is result ki PDF bana doon?',
        hi ? 'PDF banao' : 'Create PDF',
        'pdf',
      ),
      artifactId: artifact.id,
      version: artifact.version,
    };
  }
  if (!preview && unfinished && !state.goals)
    return offer(
      'goals',
      'You have unfinished goals in this project. Review them?',
      'Is project ke pending goals dekhein?',
      hi ? 'Dikhao' : 'Review',
      'goals',
    );
  if (!preview && (p.breaks === false || now - activeSince < 50 * minute)) return;
  return offer(
    'break',
    preview
      ? 'Sir, would you like a five-minute break timer?'
      : p.personality === 'friendly'
        ? 'Even my circuits could use a stretch. Five-minute break?'
        : p.personality === 'professional'
          ? 'Start a five-minute break timer?'
          : 'Sir, you’ve been active for a while. Want a five-minute break timer?',
    'Sir, paanch minute ka break timer laga doon?',
    hi ? 'Timer lagao' : 'Start timer',
    'timer',
  );
}
function remember(p, offer, index, now = Date.now()) {
  const last = p.checkIns || {};
  const next = new Date(now);
  next.setHours(offer.action === 'quiet' && index === 0 ? 8 : 24, 0, 0, 0);
  const same = offer.day === last.day;
  p.checkIns = {
    day: offer.day,
    count: (same ? last.count || 0 : 0) + (index === undefined ? 1 : 0),
    battery: offer.kind === 'battery' || (same && last.battery),
    goals: offer.kind === 'goals' || (same && last.goals),
    night: offer.kind === 'night' || (same && last.night),
    lastArtifact: offer.artifactId || last.lastArtifact,
    until:
      index === 2 || (index === 0 && offer.action === 'quiet')
        ? +next
        : now + (index === 1 ? 30 : 120) * minute,
  };
}
function response(offer, text) {
  const t = text
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/, '');
  if (/^(?:yes|yes please|sure|go ahead|do it|haan|ha|kar do|theek hai)$/.test(t)) return 0;
  if (/^(?:no|later|no thanks|not now|baad mein|abhi nahi|nahi)$/.test(t)) return 1;
  if (/^(?:quiet today|aaj nahi)$/.test(t)) return 2;
  return offer.labels.findIndex((l) => l.toLowerCase() === t);
}
module.exports = { suggest, remember, response };
