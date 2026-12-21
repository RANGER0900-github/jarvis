'use strict';
const prompts = {
  primary: 'official documentation',
  current: 'latest official announcement',
  cost: 'pricing fees total cost',
  limits: 'limitations tradeoffs independent review',
  data: 'published statistics dataset',
  evidence: 'research study methodology',
};
function validate(raw) {
  const plan = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/gi, ''));
  if (
    !Array.isArray(plan) ||
    plan.length < 1 ||
    plan.length > 2 ||
    new Set(plan).size !== plan.length ||
    plan.some((x) => typeof x !== 'string' || !Object.hasOwn(prompts, x))
  )
    throw Error('Invalid research plan');
  return plan;
}
async function strategy(ctx, query) {
  const { models, settings: p, signal } = ctx;
  const fallback = /price|cost|budget|rate/i.test(query) ? ['primary', 'cost'] : ['primary', 'limits'];
  if (!models?.ask || !ctx.confirm || !require('./context').safe(query)) return fallback;
  const providers = p.auto ? models.routing.order(query) : [p.provider];
  const provider = providers.find(
    (id) =>
      p.profiles?.[id] &&
      require('./models').catalog[id] &&
      !require('./models').catalog[id].agent &&
      (p.cloud !== false || require('./providers').localProfile(p.profiles[id])),
  );
  if (!provider) return fallback;
  const prompt =
    'Choose one or two complementary research angles. Return only a JSON array of IDs from ' +
    Object.keys(prompts).join(', ') +
    '. Topic: ' +
    query.slice(0, 600);
  if (!(await ctx.confirm('Plan public searches with ' + provider + '?', prompt))) return [];
  signal.throwIfAborted();
  try {
    return validate((await models.ask(prompt, { provider, signal, isolated: true })).text);
  } catch (e) {
    signal.throwIfAborted();
    if (e.waiting) throw e;
    return fallback;
  }
}
module.exports = { validate, strategy, prompts };
