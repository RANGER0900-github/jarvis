'use strict';
// The model can classify spans of the user's objective and link their outputs.
// It never supplies an address, a tool argument, or executable text.
const Ajv = require('ajv');
const { hasSecret, privateIntent } = require('./tasks');
const { sensitive, secret } = require('./recall');
const { catalog, isLocalChat } = require('./models');
const { localProfile } = require('./providers');
const types = ['research', 'compare', 'export', 'command', 'draft', 'clarify'];
const schema = {
  type: 'array',
  minItems: 1,
  maxItems: 32,
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['quote', 'kind', 'deps'],
    properties: {
      quote: { type: 'string', minLength: 1, maxLength: 2400 },
      kind: { enum: types },
      deps: {
        type: 'array',
        maxItems: 31,
        uniqueItems: true,
        items: { type: 'integer', minimum: 0, maximum: 30 },
      },
    },
  },
};
const valid = new Ajv().compile(schema);
const separator =
  /^(?:\s|[,;.]|\b(?:and|then|finally|also|meanwhile|next|aur|phir|in parallel|after that)\b)*$/i;
const action =
  /^(?:collect|gather|investigate|look up|research|find|summari[sz]e|compare|prepare|compile|put together|make|create|check|retrieve|organize|assemble|analy[sz]e|explore|evaluate|list|turn|export|please|monitor|watch|track|plan a workflow)\b/i;
const boundary =
  /\s*[,;]\s*(?=(?:(?:and|then|finally|meanwhile) )?[a-z])|\s+(?:and then|then|and|also|meanwhile|finally|in parallel|aur phir|phir)\s+(?=(?:schedule|add|collect|gather|investigate|look up|research|find|summari[sz]e|compare|prepare|compile|put|make|create|check|retrieve|organize|assemble|analy[sz]e|explore|evaluate|list|turn|export|save|open|read|inspect|set|calculate|convert|monitor|watch|track|remind|notify|alert|send|close|delete|click|play|build|generate)\b)/gi;
const unsafe =
  /\b(?:unless|except|only if|if|otherwise|never|without|do not|don.t|not|instead of|delete|send|purchase|order|forward|share|pay|upload|message|type|paste|password|discord|mcp)\b/i;
const local =
  /\b(?:my (?:files?|downloads|inbox|documents?|contacts?|invoices?|screen|emails?|desktop)|local files?|clipboard|this (?:window|screen|document)|[a-z]:\\)/i;
function objective(q) {
  return q
    .replace(/^plan a workflow[: ]+/i, '')
    .replace(/^please\s+/i, '')
    .replace(
      /^([^,;]+?) ke baare me(?:in)? (ek|do|teen|chaar|paanch|\d+) sources? (?:dhoondo|dhundo|khojo)\b/i,
      (_, topic, n) =>
        'Collect ' +
        ({ ek: 1, do: 2, teen: 3, chaar: 4, paanch: 5 }[n.toLowerCase()] || n) +
        ' sources about ' +
        topic,
    )
    .replace(/(?:,? (?:phir|aur)) (?:ek )?table banao\b/gi, ', summarize them in a table')
    .replace(
      /(?:,? (?:phir|aur)) (excel|pdf|xlsx|csv|html|pptx) me(?:in)? (?:export|save) karo\b/gi,
      ' and export to $1',
    );
}
function wants(q, p) {
  if (
    !p.autonomy ||
    require('./windows-settings').parse(q) ||
    hasSecret(q) ||
    /^(?:ask |type |dictate |remember |remind me |take a note |write code |save a note )/i.test(q)
  )
    return false;
  if (/^plan a workflow[: ]/i.test(q)) return true;
  if (
    /^(?:please )?(?:collect|gather|retrieve|find) (?:the |all )?(?:media|images?|videos?|photos?|pictures?)\b/i.test(
      q,
    )
  )
    return false;
  q = objective(q);
  if (/^(?:export|summari[sz]e)\b/i.test(q) && split(q).length === 1) return false;
  return (
    /^(?:survey |study |identify |monitor https:|watch https:|track https:)/i.test(q) ||
    (action.test(q) &&
      (/\b(?:summari[sz]e|group by|in parallel|then|finally|meanwhile|export|notify|alert|remind me when)\b/i.test(
        q,
      ) ||
        /^(collect|gather|investigate|compile|assemble|evaluate|retrieve|explore)\b/i.test(q)) &&
      !unsafe.test(q))
  );
}
const problem = (message) => Object.assign(Error(message), { waiting: true });
function split(q) {
  const out = [];
  let start = 0,
    parallel = false;
  function add(end) {
    const quote = q
      .slice(start, end)
      .trim()
      .replace(/^(?:(?:and|then|finally|meanwhile) )+/i, '');
    if (!quote) return;
    let kind = 'clarify';
    if (
      /^(?:collect|gather|investigate|look up|research|find|explore|evaluate|check|retrieve)\b/i.test(quote)
    )
      kind = 'research';
    else if (
      /^(?:summari[sz]e|compare|compile|combine|group|organize|analy[sz]e|prepare|make|build|create|assemble|put|turn)\b/i.test(
        quote,
      )
    )
      kind = 'compare';
    if (/\b(pdf|excel|xlsx|pptx|powerpoint|html|csv)\b/i.test(quote) && kind !== 'research') kind = 'export';
    if (/^(?:set|convert|calculate|play|open|start|show|read|list|inspect)\b/i.test(quote)) kind = 'command';
    if (
      kind === 'compare' &&
      (parallel || !out.length) &&
      /^(?:create|write|prepare|make|build) /i.test(quote)
    )
      kind = 'draft';
    if (/^(?:schedule|add) /i.test(quote)) kind = 'command';
    let deps = parallel || !out.length ? [] : [out.length - 1];
    if (kind === 'export' && out.at(-1)?.kind === 'compare') deps = [out.length - 1];
    else if (kind === 'compare' || kind === 'export')
      deps = out.flatMap((x, i) => (x.kind === 'research' ? [i] : []));
    out.push({ quote, kind, deps });
  }
  for (const match of q.matchAll(boundary)) {
    add(match.index);
    parallel =
      /meanwhile|parallel|also/i.test(match[0]) ||
      /^meanwhile /i.test(q.slice(match.index + match[0].length));
    start = match.index + match[0].length;
  }
  add(q.length);
  return out;
}
const formatOf = (s) => s.match(/\b(pdf|excel|xlsx|pptx|powerpoint|html|csv)\b/i)?.[1]?.toUpperCase();
const publicTopic = (s) =>
  !hasSecret(s) && !secret(s) && !sensitive(s) && !local.test(s) && !privateIntent(s) && !unsafe.test(s);
function compile(q, rows, p) {
  if (!valid(rows) || unsafe.test(q) || !publicTopic(q))
    throw problem('Separate private or conditional instructions from public research.');
  let offset = 0;
  const steps = [],
    ids = [];
  const add = (tool, title, data, deps, group) => {
    if (steps.length >= 32) throw problem('Split this into smaller requests.');
    const id = steps.length + 1;
    steps.push({ id, tool, title, data, deps: [...new Set([0, ...deps])], group, status: 'queued' });
    return id;
  };
  for (const [i, { quote, kind, deps }] of rows.entries()) {
    const start = q.indexOf(quote, offset);
    if (
      start < 0 ||
      !separator.test(q.slice(offset, start)) ||
      deps.some((d) => d >= i) ||
      split(quote).length > 1
    )
      throw problem('The plan omitted or combined instructions. Please separate the steps.');
    const connector = q.slice(offset, start);
    offset = start + quote.length;
    const refs = deps.map((n) => ids[n]);
    if (i && /\b(then|finally|after that|phir)\b/i.test(connector)) refs.push(...ids);
    if (i && !deps.length && !/\b(meanwhile|in parallel|also|simultaneously)\b/i.test(q))
      refs.push(ids[i - 1]);
    let id;
    const fmt = formatOf(quote);
    if (kind === 'research') {
      if (
        !/^(?:collect|gather|investigate|look up|research|find|explore|evaluate|check|retrieve|compare|study|survey|review|identify|compile|analy[sz]e)\b/i.test(
          quote,
        ) ||
        /\b(?:open|run|install|click|download|save|notify|alert|remind|export|monitor|watch|track)\b/i.test(
          quote,
        )
      )
        throw problem('Which public topic should I research?');
      if (
        /\b(?:and|then|also)\s+(?:archive|run|transfer|post|print|rename|move|sign|book|schedule|email|edit|publish|install|launch)\b/i.test(
          quote,
        )
      )
        throw problem('Separate the additional action from public research.');
      const n = quote
        .match(
          /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:independent |public )?sources?\b/i,
        )?.[1]
        ?.toLowerCase();
      const count = n
        ? Number(n) || 'zero one two three four five six seven eight nine ten'.split(' ').indexOf(n)
        : 1;
      if (count < 1 || count > 10) throw problem('Choose between one and ten public sources.');
      id = add(
        'research',
        'Checking public sources',
        { query: quote, deep: true, minSources: count },
        refs,
        i,
      );
    } else if (kind === 'draft') {
      const item = require('./router').plan(quote, 'offline', p.language);
      if (
        fmt ||
        refs.length ||
        !/^(?:create|write|prepare|make|build) /i.test(quote) ||
        !(
          (item.scope === 'studio' && ['report', 'guide', 'chart', 'visual'].includes(item.op)) ||
          (item.scope === 'collection' && item.batch?.length)
        )
      )
        throw problem('Specify a standalone draft or the research to use.');
      id = add(
        'command',
        item.title,
        { scope: item.scope, action: item.op || item.scope, text: quote },
        [],
        i,
      );
    } else if (kind === 'command') {
      const item = require('./router').plan(quote, 'offline', p.language);
      if (
        (!(item.scope === 'calendar' && ['show', 'free', 'create', 'relative'].includes(item.action?.op)) &&
          (!['utility', 'browser', 'desktop'].includes(item.scope) ||
            ![
              'time',
              'date',
              'convert',
              'calculate',
              'timer',
              'youtube',
              'open',
              'launch',
              'volume',
              'weather',
              'list',
              'read',
              'controls',
              'fields',
              'tables',
            ].includes(item.action?.op || item.action?.kind))) ||
        fmt
      )
        throw problem('This command needs a separate explicit request.');
      id = add(
        'command',
        item.title,
        { scope: item.scope, action: item.action.op || item.action.kind, text: quote },
        refs,
        i,
      );
    } else if (kind === 'compare' || kind === 'export') {
      if (
        (kind === 'export' && !fmt) ||
        !/^(?:summari[sz]e|compare|combine|compile|group|organize|analy[sz]e|prepare|make|build|create|assemble|put|turn|export|save|generate|present|synthesi[sz]e|produce)\b/i.test(
          quote,
        )
      )
        throw problem('What should I create from these results?');
      const inputs = [...new Set(refs.filter((n) => ['research', 'synthesis'].includes(steps[n - 1]?.tool)))];
      if (!inputs.length) throw problem('Which research results should I use?');
      id =
        inputs.length === 1 && steps[inputs[0] - 1].tool === 'synthesis' && kind === 'export'
          ? inputs[0]
          : add('synthesis', 'Combining verified sources', { inputs, instruction: quote }, refs, i);
    } else throw problem('Please clarify “' + quote.slice(0, 100) + '”. No other steps have run.');
    if (fmt) {
      if ((quote.match(/\b(pdf|excel|xlsx|pptx|powerpoint|html|csv)\b/gi) || []).length !== 1)
        throw problem('Specify each export in its own step.');
      if (steps[id - 1].tool === 'research')
        id = add('synthesis', 'Preparing source table', { inputs: [id], instruction: quote }, [id], i);
      id = add(
        'command',
        'Export ' + fmt,
        { scope: 'studio', text: 'Export as ' + fmt, source: id },
        [...refs, id],
        i,
      );
    }
    ids.push(id);
  }
  if (!separator.test(q.slice(offset)) || !steps.length)
    throw problem('The plan missed part of your request.');
  return steps;
}
function prepare(j, p) {
  if (!p.autonomy) return j;
  if (require('./conditions').matches(j.query)) return j;
  if (
    new Set(j.steps.map((x) => x.group)).size > 1 &&
    j.steps.some((x) => x.tool === 'clarify') &&
    /\b(?:meanwhile|in parallel|at the same time|saath mein)\b/i.test(j.query) &&
    !/\b(?:unless|except|only|if|otherwise|never|without|not|don.t|instead|avoid|before|until)\b/i.test(
      j.query,
    )
  ) {
    j.scopedClarification = true;
    return j;
  }
  const page = require('./watches').pageSpec(j.query);
  const suffix =
    /[, ]+(?:(?:and|then) )?(?:remind me|notify me|alert me) when (?:the |its )?price drops[.!]?$/i;
  if (page || suffix.test(j.query)) {
    const original = j.query;
    if (page) j.steps = [];
    else {
      const base = original
        .replace(suffix, '')
        .replace(/[, ]+$/, '')
        .replace(/,? (?:and )?compare prices,?/i, ' price,')
        .replace(/,$/, '');
      const plan = require('./planner').build(base, p);
      const prices = plan.steps.filter((s) => s.tool === 'verify' && s.data.price !== undefined);
      if (
        prices.length !== 1 ||
        plan.steps.some(
          (s) =>
            !['shop', 'verify', 'command', 'launch'].includes(s.tool) ||
            (s.tool === 'command' && !s.data.source),
        )
      ) {
        j.steps = [
          {
            id: 0,
            tool: 'clarify',
            title: 'Choose a listing',
            data: {
              reason:
                'Which product and country should I check? Try “change that to find the best price for [model] in [country] and notify me when the price drops”.',
            },
            deps: [],
            group: 0,
            status: 'queued',
          },
        ];
        return j;
      }
      j.steps = plan.steps;
    }
    const ref = j.steps.find((s) => s.tool === 'verify');
    j.steps.push({
      id: j.steps.length,
      tool: 'monitor',
      title: 'Setting up monitoring',
      data: page || { source: ref.id, price: ref.data.price },
      deps: j.steps.map((x) => x.id),
      group: 0,
      status: 'queued',
    });
    j.version = 2;
    j.objective = original;
    j.revision = 1;
    return j;
  }
  if (
    !wants(j.query, p) ||
    j.steps.some((x) => ['send', 'mcp', 'recipient', 'download', 'cleanup', 'launch'].includes(x.tool))
  )
    return j;
  const q = objective(j.query);
  if (!publicTopic(q) && !local.test(q) && !sensitive(q) && !/^plan a workflow[: ]/i.test(j.query)) return j;
  if (
    !/^plan a workflow[: ]/i.test(j.query) &&
    j.steps.every((s) => !['clarify', 'ask'].includes(s.tool)) &&
    j.steps.length > 1 &&
    !/\b(?:summari[sz]e|group by|compare them|compare prices|alert|notify|remind me when|sources? about)\b/i.test(
      q,
    )
  )
    return j;
  j.version = 2;
  j.objective = q;
  j.revision = 1;
  j.steps = [
    { id: 0, tool: 'plan', title: 'Planning your request', group: 0, deps: [], data: {}, status: 'queued' },
  ];
  return j;
}
async function expand(j, p, models, c) {
  const q = j.objective;
  if (!p.autonomy) throw problem('Autonomous planning is off. Revise the request or enable it in Settings.');
  if (!publicTopic(q))
    throw problem(
      'Choose a project file or an authorized connection first. Private paths stay off public search.',
    );
  const rows = split(q);
  try {
    return compile(q, rows, p);
  } catch (error) {
    if (p.provider === 'offline' && !p.auto) throw error;
    const ids = p.auto ? models.routing.order(q, 'chat') : [p.provider];
    const permitted = (id) =>
      catalog[id] &&
      !catalog[id].agent &&
      p.profiles?.[id] &&
      ((p.cloud !== false && p.routingMode !== 'local') ||
        localProfile(p.profiles[id]) ||
        isLocalChat(p.profiles[id]));
    const eligible = ids.filter(permitted);
    if (!eligible.length || !p.autonomy) throw error;
    if (/https?:\/\/|[\w.+-]+@[\w.-]+\.|(?:\/home\/|\/Users\/|\\\\)/i.test(q))
      throw problem('Please split the steps locally without addresses or private paths.');
    const brief = require('./brief').redact(q, 2400);
    if (!brief || brief !== q || /\[slot-\d+\]/i.test(q))
      throw problem('Please split this objective into shorter public steps.');
    const slots = [];
    const masked = brief.replace(
      /"[^"]+"|“[^”]+”|\b\d+(?:[.,]\d+)*\b/g,
      (value) => '[slot-' + (slots.push(value) - 1) + ']',
    );
    const prompt =
      'Split the objective into a JSON array. Each object has quote (exact consecutive original words, cover every clause in order), kind (research, compare, export, command, draft for an independent document, clarify), deps (earlier zero-based indices, [] for independent tasks). No invented actions. Keep [slot-N] placeholders exactly. Objective: ' +
      masked;
    let previous = '';
    for (let n = 0; n < 3; n++) {
      const provider = eligible[n % eligible.length];
      c.check();
      if (!p.autonomy || !p.profiles[provider]) throw problem('Planning settings changed.');
      if (!(await c.confirm('Plan with ' + catalog[provider].name + '?', masked)))
        throw problem('Planning declined.');
      c.check();
      if (!p.autonomy || !permitted(provider) || (!p.auto && p.provider !== provider))
        throw problem('Planning settings changed.');
      c.stage(n ? 'Revising the plan' : 'Planning with ' + catalog[provider].name);
      try {
        const answer = await models.ask(
          prompt + (n ? ' Return only valid JSON and preserve every word.' : ''),
          { provider, isolated: true, signal: c.signal, budget: 30000 },
        );
        c.check();
        if (answer.text === previous) break;
        previous = answer.text;
        const proposed = JSON.parse(answer.text.replace(/^```(?:json)?\s*|\s*```$/gi, ''));
        if (!valid(proposed)) throw problem('Invalid plan.');
        for (const row of proposed) {
          if (!masked.includes(row.quote)) throw problem('The model changed the objective.');
          row.quote = row.quote.replace(/\[slot-(\d+)\]/g, (_, i) => slots[i]);
        }
        return compile(q, proposed, p);
      } catch (e) {
        c.check();
        if (e.waiting && !previous) throw e;
      }
    }
    throw error;
  }
}
module.exports = { prepare, expand, compile, split, wants, problem };
