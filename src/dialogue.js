'use strict';
const { marketFor, markets } = require('./connectors');
const { clean } = require('./planner');
const { hasSecret, privateIntent } = require('./tasks');

// Choices are produced by trusted tools. Interpret replies as data for one
// pending question only. Never route provider text or a listing as a command.
function question(need, message, choices = []) {
  return Object.assign(Error(message), { waiting: true, need, choices });
}
function choicesFor(j, s) {
  switch (s.need) {
    case 'market':
      return Object.entries(markets).map(([key, [, label]]) => ({ key, label }));
    case 'source':
      return j.steps[s.data.source].output.sources.map((url, i) => ({
        key: url,
        label: i + 1 + '. ' + new URL(url).hostname,
      }));
    case 'offer':
      return j.steps[s.data.price].output.rows.map((row, i) => ({
        key: i,
        label: row.store + ' · ' + row.currency + ' ' + row.price,
      }));
    default:
      return s.choices || [];
  }
}
const numbers = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
];
function selection(s, text, choices) {
  const t = text
    .toLowerCase()
    .replace(/^(?:use|choose|pick|select|go with|send|take|the|use the|choose the|pick the|send the) /, '')
    .replace(/^the /, '')
    .replace(/^(?:option|number|source|offer) /, '')
    .replace(/ (?:one|link|option|offer|source|wala|please|bhejo)$/, '')
    .trim();
  if (s.need === 'market') {
    const country = marketFor(text) || { us: 'US', in: 'IN', gb: 'GB', ca: 'CA' }[t];
    if (
      country &&
      text.split(/\s+/).length <= 5 &&
      /^(?:(?:in|use|for|check|try|the) )*(?:india|canada|uk|britain|united kingdom|usa?|united states|bharat|inr|usd|cad|gbp|gb|ca)(?: please)?$/i.test(
        text,
      )
    )
      return choices.findIndex((c) => c.key === country);
  }
  if (/^\d{1,2}$/.test(t)) return Number(t) - 1;
  if (numbers.includes(t)) return numbers.indexOf(t);
  if (/^(?:pehla|pehli|doosra|dusra|teesra)$/.test(t)) return /^p/.test(t) ? 0 : /^d/.test(t) ? 1 : 2;
  if (t.length < 3) return -1;
  const matches = choices.filter(
    (c) =>
      c.label.toLowerCase() === t ||
      c.label.toLowerCase().split(' · ')[0].replace(/^@/, '') === t.replace(/^@/, ''),
  );
  return matches.length === 1 ? choices.indexOf(matches[0]) : -1;
}
function answer(q, j, s, index, product) {
  if (q.running(j) || j.status !== 'waiting' || s.status !== 'waiting' || s.committed)
    throw Error('This question has already changed.');
  const choice = choicesFor(j, s)[index];
  if (!choice && !product) throw Error('Choose a listed option.');
  switch (s.need) {
    case 'savedDocument':
      s.reference = choice.key;
      break;
    case 'windowsTarget':
      s.deviceKey = choice.key;
      break;
    case 'mcp':
      s.selected = choice.key;
      break;
    case 'contact':
      s.contact = choice.key;
      break;
    case 'advice':
      s.value = product || choice.key;
      break;
    case 'format':
      s.value = choice.key;
      break;
    case 'duration':
      s.value = product || choice.key;
      break;
    case 'market':
      s.market = choice.key;
      break;
    case 'product':
      if (
        !product ||
        privateIntent(product) ||
        hasSecret(product) ||
        /\b(?:discord|send|share|email|bhejo|then)\b/i.test(product)
      )
        throw Error('Give just the product name.');
      s.product = product;
      delete s.variant;
      break;
    case 'variant':
      s.variant = choice.key;
      break;
    case 'source':
      j.steps[s.data.source].output.url = choice.key;
      break;
    case 'offer':
      j.steps[s.data.price].index = choice.key;
      break;
    default:
      throw Error('This request needs a different reply.');
  }
  q.control({ op: 'resume', id: j.id, step: s.id });
}
function reply(q, raw) {
  const t = clean(raw)
    .replace(/[.!?]+$/, '')
    .trim();
  const waiting = q.list().filter((j) => j.status === 'waiting' && !j.saved);
  const candidates = [];
  const prompt = q.prompt;
  q.prompt = null;
  for (const j of waiting)
    for (const s of j.steps) {
      if (s.status !== 'waiting' || !s.need) continue;
      let product =
        s.need === 'product'
          ? t.match(/^(?:look for|try|search for|model is|the model is) (.{1,180})$/i)?.[1]
          : null;
      const fresh =
        prompt?.id === j.id &&
        prompt.step === s.id &&
        (!prompt.questionId || prompt.questionId === s.questionId) &&
        Date.now() < prompt.until;
      // Only a short, immediate answer to the question Jarvis actually asked
      // can be taken as a bare product name. Leave new requests alone.
      if (!fresh) continue;
      if (s.form) {
        const fields = require('./questions');
        const values = fields.spoken(s.data, t);
        if (!values) continue;
        try {
          const all = { ...s.partial, ...values };
          if (s.need === 'brief' && (!all.uses || !all.budget)) {
            if (hasSecret(t) || privateIntent(t)) throw Error('Keep private details out of public searches.');
            s.partial = all;
          } else s.fields = fields.resolve(s.data, all);
        } catch (e) {
          q.prompt = prompt;
          throw e;
        }
        q.control({ op: 'resume', id: j.id, step: s.id });
        return true;
      }
      if (
        s.need === 'product' &&
        !product &&
        t.length <= 100 &&
        t.split(/\s+/).length <= 9 &&
        /^[\p{L}\d][\p{L}\d .+&'-]*$/u.test(t) &&
        !privateIntent(t) &&
        !hasSecret(t) &&
        !/\b(?:please|tell|what|where|when|why|how|which|who|is|was|can|will|show|start|give|find|look|cancel|pause|stop|resume|continue|retry|skip|change|set|turn|research|ask|create|do|export|save|play|send|share|discord|open|close|no|yes|my|hello|help|thanks|nahi|bajao|kholo|banao|karo|batao|kya)\b/i.test(
          t,
        ) &&
        require('./router').plan(t, 'offline', j.language).scope === 'hint'
      )
        product = t;
      if (s.need === 'duration') {
        if (/^\d+$/.test(t)) {
          q.prompt = prompt;
          throw Error(
            j.language === 'hinglish'
              ? 'Seconds, minutes ya hours? Jaise ' + t + ' minutes.'
              : 'Seconds, minutes or hours? Try “' + t + ' minutes”.',
          );
        }
        const duration = t.replace(/^for /i, '').replace(/\b(?:mins?|minute ka)$/i, 'minutes');
        if (
          /^[\w -]{1,40}(?:seconds?|minutes?|hours?)$/i.test(duration) &&
          require('./router').plan('Set a timer for ' + duration, 'offline', 'english').action?.kind ===
            'timer'
        )
          product = duration;
      }
      const choices = choicesFor(j, s);
      const index = selection(s, t, choices);
      if (
        s.need === 'advice' &&
        !choices[index] &&
        /^my answer (?:is )?.+/i.test(t) &&
        t.length < 240 &&
        !hasSecret(t) &&
        !privateIntent(t)
      )
        product = t.replace(/^my answer (?:is )?/i, '');
      if (product || choices[index]) candidates.push({ j, s, index, product });
    }
  if (candidates.length > 1) throw Error('More than one request matches. Choose the one you mean below.');
  if (!candidates.length) return false;
  const { j, s, index, product } = candidates[0];
  answer(q, j, s, index, product);
  return true;
}
function summary(q) {
  const pending = q.list().filter((j) => !j.saved && !['completed', 'cancelled'].includes(j.status));
  if (!pending.length) return 'Nothing is running right now.';
  return (
    pending
      .slice(0, 3)
      .map((j) => {
        const s =
          j.steps.find((s) => s.status === 'running' || s.status === 'approval') ||
          j.steps.find((s) => s.status !== 'completed');
        return (
          (s?.stage || s?.title || j.query.slice(0, 50)) +
          ' · ' +
          j.status +
          ' · ' +
          j.steps.filter((s) => s.status === 'completed').length +
          ' of ' +
          j.steps.length +
          '.'
        );
      })
      .join(' ') + (pending.length > 3 ? ' And ' + (pending.length - 3) + ' more.' : '')
  );
}
module.exports = { question, reply, answer, choicesFor, summary };
