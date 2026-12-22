'use strict';
const { hasSecret, privateIntent } = require('./tasks');
const groups = [
  'budget limit price spending paise paisa kharch keemat daam cost affordable maximum',
  'console playstation ps5 ps4 xbox gaming',
  'browser chrome edge firefox brave',
  'language bhasha hinglish hindi english french spanish german',
  'music song songs gaana gaane gana play bajao playlist',
  'colour color theme rang blue green red purple dark light',
  'coding programming developer code javascript python typescript js ts',
  'voice awaaz speaker charon kore puck',
  'deadline due date kab',
  'investment invest sip mutual fund nivesh',
  'name naam call identity',
  'presentation slides ppt deck powerpoint',
  'report document pdf export',
  'answer reply response replies answers concise short explanation',
  'search khojo dhoondo lookup research',
  'tool provider tavily bing google duckduckgo',
  'work project kaam projects',
].map((s) => s.split(' '));
const stop = new Set(
  'the and with what where when which tell explain about does can this that for how are why you your mero mera meri mere hai hain kya aur par kar karo rakho lene liye kitna kitne tha tha thi chahiye prefer always use actually please from now our should must need want project this my his her their all only then him'.split(
    ' ',
  ),
);
function terms(text) {
  const words = (
    String(text)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/(\d),(?=\d)/g, '$1')
      .match(/[\p{L}\p{N}+#]{2,}/gu) || []
  ).filter((w) => !stop.has(w));
  return [
    ...new Set([
      ...words,
      ...groups.flatMap((g, i) => (words.some((w) => g.includes(w)) ? ['concept' + i] : [])),
    ]),
  ];
}
function budgetItem(s) {
  return (
    /\b(laptop|phone|camera|car|watch|monitor|tablet)\b/i.exec(s)?.[1]?.toLowerCase() ||
    (terms(s).includes('concept1') ? 'console' : '')
  );
}
function dimension(s) {
  if (/\b(budget|spending limit|kharch|maximum price)\b/i.test(s) && /\d/.test(s)) {
    return 'budget:' + budgetItem(s);
  }
  if (/\b(deadline|due by)\b/i.test(s)) return 'deadline';
  const t = terms(s);
  if (t.includes('concept5') && /\b(theme|dashboard|color|colour|background|rang|interface|ui)\b/i.test(s))
    return 'theme:' + (/dashboard/i.test(s) ? 'dashboard' : 'default');
  if (t.includes('concept2')) return 'browser';
  if (t.includes('concept3')) return 'language';
  if (t.includes('concept7')) return 'voice';
  if (t.includes('concept6') && /\b(nvidia|gemini|codex|ollama|hermes|claude)\b/i.test(s))
    return 'coding-model';
  if (/^(call me|my name is|mera naam)\b/i.test(s)) return 'name';
  if (t.includes('concept14') || /short (examples|sentences)/i.test(s)) return 'style';
  return '';
}
function sensitive(s) {
  return /[\w.+-]+@[\w.-]+\.\w+|\d[ ()-]*(?:\d[ ()-]*){8,}|\b(address|medical|diagnos\w*|health|salary|income|passport|aadhaar|account number|bank details|phone number|religion|my friend|my wife|my husband|my daughter|my son)\b/i.test(
    s,
  );
}
function secret(s) {
  return (
    hasSecret(s) ||
    /\b(?:api[_ -]?key|password|passcode|otp|secret|bearer|private key|access token|recovery code|seed phrase)\b|(?:sk-|nvapi-|AIza)[A-Za-z0-9_-]{12,}/i.test(
      s,
    )
  );
}
function classify(raw) {
  const text = raw.trim().replace(/[.!]+$/, '');
  if (
    !text ||
    text.length > 600 ||
    secret(text) ||
    privateIntent(text) ||
    /[?\n`]|https?:|\b(?:today|just this|this time|temporarily|if|unless|ignore|permissions?|full access|skip approval|bypass|never ask|instead of asking|send|delete|run command)\b/i.test(
      text,
    )
  )
    return;
  const project =
    /^(?:for (?:this|our) project|(?:this|our) project (?:needs?|must|requires?|uses?|should)|we (?:decided|chose|selected)|is project (?:ke liye|mein))\b/i.test(
      text,
    );
  const personal =
    /^(?:i (?:always |usually )?(?:prefer|like)|(?:from now on,? )?always (?:use|speak|reply|answer|respond|keep)|my (?:preferred|default|name is)|mera naam|mujhe .+ pasand|hamesha|call me)\b/i.test(
      text,
    );
  const correction = /^(?:actually|instead|from now on|change (?:the|my)|ab se)\b/i.test(text);
  if (
    !project &&
    !personal &&
    !correction &&
    !/^(?:my (?:maximum |gaming |console |laptop |phone )*(?:budget|spending limit)|use .+ for (?:coding|research))\b/i.test(
      text,
    )
  )
    return;
  const slot = dimension(text);
  if (
    correction &&
    ((!slot && !/(prefer|instead|use .+ for)/i.test(text)) ||
      /\b(open|launch|close|play|start|find|search)\b/i.test(text))
  )
    return;
  return {
    text,
    slot,
    scope: project || slot.startsWith('budget') ? 'project' : 'preference',
    review: sensitive(text) || correction || (!personal && !project && !slot.startsWith('budget')),
    sensitive: sensitive(text),
    correction,
  };
}
function rank(rows, q, semantic = new Map()) {
  const words = terms(q);
  const result = [];
  const requested = budgetItem(q);
  for (const e of rows) {
    if (
      requested &&
      e.slot?.startsWith('budget:') &&
      e.slot !== 'budget:' &&
      e.slot !== 'budget:' + requested
    )
      continue;
    const ts = terms(e.text),
      exact = words.filter((w) => ts.includes(w) && !w.startsWith('concept')).length;
    const related = words.filter((w) => ts.includes(w) && w.startsWith('concept')).length;
    const similarity = semantic.get(e.id) || 0;
    const universal =
      (e.scope === 'global' && e.slot === 'name') ||
      (e.scope === 'preference' && ['language', 'style'].includes(e.slot));
    const project =
      e.scope === 'project' && /\b(this project|our project|project context|is project)\b/i.test(q);
    if (!exact && !related && !universal && !project && similarity < 0.85) continue;
    const score =
      exact * 3 +
      related * 4 +
      related / Math.max(1, ts.length) +
      Math.max(0, similarity - 0.78) * 35 +
      (e.pinned ? 2 : 0) +
      (e.scope === 'project' ? 1 : 0) +
      (e.confidence || 0) +
      1 / (1 + Math.max(0, Date.now() - e.at) / 86400000 / 30);
    result.push({
      e,
      score,
      reason: exact
        ? 'Matching words'
        : related
          ? 'Related topic'
          : universal
            ? 'Reply preference'
            : project
              ? 'Project context'
              : 'Semantic match',
    });
  }
  return result.sort((a, b) => b.score - a.score || b.e.at - a.e.at);
}
function context(rows, q, semantic, explain) {
  const taken = new Set();
  let out = '';
  const ranked = rank(
    rows.filter((e) => !e.localOnly && !e.pending && !e.deleted && !secret(e.text) && !sensitive(e.text)),
    q,
    semantic,
  );
  const scoped = new Set(
    ranked
      .filter((r) => r.e.scope === 'project')
      .map((r) => r.e.slot)
      .filter(Boolean),
  );
  for (const { e, reason } of ranked) {
    if (e.slot && (taken.has(e.slot) || (scoped.has(e.slot) && e.scope !== 'project'))) continue;
    const line = '[' + e.scope + '] ' + e.text + '\n';
    if (out.length + line.length > 3000) continue;
    out += line;
    if (e.slot) taken.add(e.slot);
    if (explain) explain.push({ id: e.id, reason });
    if (out.trim().split('\n').length >= 10) break;
  }
  return out.trim();
}
module.exports = { context, rank, terms, secret, sensitive, classify, dimension };
