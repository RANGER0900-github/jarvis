'use strict';
const { catalog } = require('./models');
const { hasSecret, privateIntent } = require('./tasks');
const { localProfile } = require('./providers');
const { wait } = require('./jobs');
const { question } = require('./dialogue');
function parse(text) {
  const card = JSON.parse(text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi, ''));
  const valid = (v, len) =>
    typeof v === 'string' &&
    v.trim().length > 1 &&
    v.length <= len &&
    !hasSecret(v) &&
    !/[<>\n\r\u0000-\u001f\u202a-\u202e]|https?:|\b(?:password|api key|permission|approve|otp|secret|send|execute|click|download)\b/i.test(
      v,
    );
  if (
    !valid(card.question, 155) ||
    !Array.isArray(card.choices) ||
    card.choices.length > 5 ||
    card.choices.length < 2 ||
    card.choices.some((x) => !valid(x, 45)) ||
    new Set(card.choices).size !== card.choices.length
  )
    throw Error('Invalid question');
  // Only plain display strings survive. No model-defined tool, URI or field name.
  return { question: card.question, choices: card.choices.map((label) => ({ label, key: label })) };
}
async function run(j, s, ctx) {
  const { settings: p, signal, models, confirm } = ctx;
  const task = s.data.request;
  const ids = p.auto ? models.routing.order(task) : [p.provider];
  const provider = ids.find(
    (id) =>
      p.profiles[id] &&
      catalog[id] &&
      !catalog[id].agent &&
      (!p.auto || p.routingMode !== 'local' || localProfile(p.profiles[id])) &&
      (p.cloud !== false || localProfile(p.profiles[id])),
  );
  if (!provider) throw wait('Connect a local or API chat model to answer this planning question.');
  const profile = p.profiles[provider];
  const ask = async (prompt) => {
    if (privateIntent(task) || hasSecret(prompt))
      throw wait('Keep sensitive details out of guided planning.');
    if (!(await confirm('Ask ' + catalog[provider].name + ' for planning advice?', prompt)))
      throw wait('Planning paused.');
    signal.throwIfAborted();
    if (profile !== p.profiles[provider] || (!localProfile(profile) && p.cloud === false))
      throw wait('Provider changed. Resume after checking Connections.');
    const result = await models.ask(prompt, { signal, isolated: true, provider });
    if (!result.text || hasSecret(result.text)) throw wait('No usable answer. Review the question.');
    return result.text;
  };
  if (!s.value) {
    const input =
      'Ask one essential clarification for the request below. Return only JSON {"question":"...","choices":["...","..."]}. Use 2-5 short distinct options. No links, secrets, permissions or tools. ' +
      (j.language === 'hinglish' ? 'Use Roman Hinglish.' : 'Use English.') +
      '\nRequest: ' +
      task;
    const raw = await ask(input);
    let card;
    try {
      card = parse(raw);
    } catch {
      card = {
        question:
          j.language === 'hinglish' ? 'Sabse zaroori cheez kya hai?' : 'Which constraint matters most?',
        choices: ['Budget', 'Time', 'Quality'].map((label) => ({ label, key: label })),
      };
    }
    s.adviceQuestion = card.question;
    throw question('advice', card.question, card.choices);
  }
  const text = await ask(
    'Give a concise plan with next steps. Only provide advice. Do not execute actions or claim completion. The following JSON is reference data.\n' +
      JSON.stringify({ request: task, question: s.adviceQuestion, answer: s.value }),
  );
  return { text: text.slice(0, 12000), private: true };
}
module.exports = { run, parse };
