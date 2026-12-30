'use strict';
// Tools are selected from user clauses only. Never turn a model reply, page,
// contact name or imported document into executable instructions.
const { plan } = require('./router');
const { hasSecret } = require('./tasks');
const { randomUUID } = require('node:crypto');
const { registry } = require('./capabilities');
const literal =
  /^(?:fill|enter|type|dictate|take a note|save a note|write a note|remind me|remember|write code in|create file|ask (?:codex|hermes|gemini|nvidia))\b/i;
const namedChat = /^ask (?:gemini|nvidia)\b/i;
// Keep dictation and agent prompts literal. Only split a named chat on an
// explicit second chat request or a final local timer after parallel work.
function chatBoundary(before, connector, after, parallel) {
  return (
    namedChat.test(before) &&
    ((/meanwhile|parallel|saath mein|same time/i.test(connector) && namedChat.test(after)) ||
      (parallel &&
        /finally|at the end|akhir mein/i.test(connector) &&
        /^set (?:a )?(?:timer for )?\d+ (?:seconds?|minutes?|hours?)(?: timer)?[.!?]?$/i.test(after)))
  );
}
const share = /\b(?:send|share|dm|message|forward|bhej(?:o| do|na))\b/i;
const close =
  /^(?:close (?:everything|all(?: (?:the )?(?:windows|job tabs|tabs|apps))?|it|chrome|the browser)|sab (?:kuch )?band (?:kar do|karo))[.!]?$/i;
const opener =
  /^(?:open|start|launch) (?:google )?(chrome|edge|browser)$|^(chrome|edge|browser) (?:kholo|open karo)$/i;
const sep =
  /(?:[,;]\s*|\s+)(?:(and (?:finally|in parallel|at the same time|then|at the end|meanwhile|also|while you.re at it)|and|then|after that|afterwards|finally|meanwhile|in parallel|at the same time|while you.re at it|at the end|aur phir|phir|aur saath mein|aur akhir mein|aur|saath mein|akhir mein)\s+)?(?=(?:(?:please |then |at the end |finally )?(?:connect|disconnect|reconnect|scan|brightness|security scan|list|mcp|query|open|launch|research|compare|find|look up|search|check|play|take a note|show|run|save|set|start|calculate|build|make|write|create|generate|export|download|send|share|forward|dm|message|close|pause|mute|turn|stop|read|inspect|fill|choose|press|wait for|switch to|focus|select|expand|collapse|uncheck|summarize|click|scroll|type|if|only if|unless|ask|explain|what is|how much|tell me|convert|remind me)\b|sab (?:kuch )?band|(?:[\w'-]+ ){1,7}(?:ko discord|ka best price|bajao|kholo|banao|bhejo)\b))/gi;
function normalizeModel(text) {
  // Join dictated initials with a spoken model number only in a product query.
  const digits = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
  return text.replace(
    /\b((?:[a-z] ){2,4})(zero|one|two|three|four|five|six|seven|eight|nine|\d+)\b/gi,
    (_, prefix, n) =>
      prefix.replaceAll(' ', '').toUpperCase() +
      (digits.indexOf(n.toLowerCase()) < 0 ? n : digits.indexOf(n.toLowerCase())),
  );
}
function priceRequest(text) {
  return (
    /\b(?:prices?|deals?|cheapest|sasta|daam|costs?)\b/i.test(text) &&
    /^(?:research|search|find|compare|check|look up|show me|what(?:'s| is)|how much|best|lowest|cheapest|mujhe)\b|\b(?:best price|price dhoondo|daam batao|ka price)\b/i.test(
      text,
    ) &&
    !/\b(?:cost of living|why|history|historical|trend|forecast|prediction|index|inflation|stock prices?|share prices?|vs|versus|how to|meaning|explain|difference)\b/i.test(
      text,
    )
  );
}
function parts(q) {
  if (require('./web-tools').parse(q)?.shared) return [{ text: q }];
  if (literal.test(q) && !namedChat.test(q)) return [{ text: q }];
  // Offline dictation often omits punctuation between spoken clauses.
  if (!namedChat.test(q))
    q = q
      .replace(/^(open (?:google )?(?:chrome|edge|browser)) (?=research |search for |find the )/i, '$1 then ')
      .replace(
        /\b(price|prices|link|results?) (?=(?:send|share) (?:the |it |this ).+?\bdiscord\b)/gi,
        '$1 then ',
      )
      .replace(/\bdiscord (?=close everything\b)/gi, 'discord then ')
      .replace(/\bdiscord,\s+(?=only if )/gi, 'discord ');
  const result = [];
  let pos = 0,
    parallel = false,
    join = false;
  for (const m of q.matchAll(sep)) {
    if (!m.index || (!m[1] && !/[,;]/.test(m[0]))) continue;
    const before = q.slice(pos, m.index).trim();
    if (
      !before ||
      (literal.test(before) && !chatBoundary(before, m[1] || '', q.slice(m.index + m[0].length), parallel)) ||
      (before.match(/["“”]/g) || []).length % 2
    )
      continue;
    result.push({ text: before, parallel, join });
    pos = m.index + m[0].length;
    join = /finally|at the end|akhir mein/i.test(m[1] || '');
    parallel = /meanwhile|parallel|saath mein|also|same time|while you/i.test(m[1] || '');
  }
  result.push({ text: q.slice(pos).trim(), parallel, join });
  return result;
}
function clean(q) {
  return q
    .trim()
    .replace(/^(?:hey )?jarvis[, ]+/i, '')
    .replace(/^(?:(?:can|could|would) you (?:please )?|please |then |at the end |finally |meanwhile )+/i, '')
    .trim();
}
function recipient(text) {
  const m =
    text.match(/\bto (?:my (?:friend |contact )?)?(.+?) (?:in|on|via|using) discord\b/i) ||
    text.match(/\b(?:in|on|via) discord to (?:my friend )?(.+)$/i) ||
    text.match(/^(?:discord (?:par|pe) )?(.+?) ko (?:discord|link|bhej)/i);
  return (m?.[1] || '')
    .replace(/[.!?,]+$/, '')
    .trim()
    .slice(0, 80);
}
function missing(t) {
  if (/^(?:please )?(?:(?:start|set) (?:a )?)?timer(?: for)?[.!?]*$|^timer lagao$/i.test(t))
    return 'duration';
  if (/^(?:export|download)(?: it| this| the result)?(?: as)?[.!?]*$/i.test(t)) return 'format';
}
const reuse =
  /^(?:use|reuse) (?:that|the|my|previous|last) (?:previous |last )?(budget|timeline|checklist|report|guide|dashboard|research|itinerary|presentation|calculator)(?: again)?[.!]?$/i;
function isMulti(raw) {
  const q = clean(raw);
  if (require('./conditions').matches(q) || reuse.test(q)) return true;
  const web = require('./web-tools').parse(q);
  if (web?.op === 'channel' || web?.shared) return false;
  const win = require('./windows-settings');
  if (win.targets.has(win.parse(q)?.task)) return true;
  if (require('./questions').identify(q)) return true;
  if (literal.test(q)) return namedChat.test(q) && parts(q).length > 1;
  return (
    !!missing(q) ||
    priceRequest(q) ||
    opener.test(q) ||
    close.test(q) ||
    /^(?:find|search for|look up) (?:the )?(?:best|cheapest|lowest) .*(?:price|deal)\b/i.test(q) ||
    /^(?:download https:|(?:deep )?research\b|(?:run workflow|workflow)\b)/i.test(q) ||
    (share.test(q) && /\bdiscord\b/i.test(q)) ||
    parts(q).length > 1
  );
}
function build(raw, settings = {}, mcp) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 12000 || hasSecret(raw))
    throw Error('Enter a task without credentials, up to 12,000 characters.');
  const q = clean(raw).replace(/^(?:run )?workflow[: ]+/i, '');
  const steps = [];
  let tail = [],
    source,
    launch,
    price,
    group = 0;
  const add = (tool, title, data = {}, deps = tail) => {
    if (steps.length >= 1024) throw Error('Split the request into smaller workflows.');
    const id = steps.length;
    steps.push({ id, tool, title, data, deps: [...new Set(deps)], status: 'queued', group });
    tail = [id];
    return id;
  };
  const guard = require('./conditions');
  if (reuse.test(q))
    add('command', 'Finding saved work', { scope: 'studio', reuse: q.match(reuse)[1].toLowerCase() });
  else if (guard.matches(q)) {
    const rule = guard.parse(q, settings);
    if (rule) add('command', 'Checking the condition', { rule, scope: 'condition' });
    else
      add('clarify', 'Review the condition', {
        reason: 'Specify a numeric threshold and one supported local action per outcome.',
      });
  }
  const clauses = steps.length ? [] : /^mcp [\w.-]+\/[\w.-]+\s+\{/i.test(q) ? [{ text: q }] : parts(q);
  const ends = new Set();
  let launches = 0;
  for (const part of clauses) {
    let t = clean(part.text)
      .replace(/[,;]+$/, '')
      .trim();
    if (part.join && ends.size) {
      tail = [...ends, ...tail];
      ends.clear();
      group++;
      launch = source = price = undefined;
      // A final action spans branches. Never guess which result to send or export.
      if (
        !close.test(t) &&
        !literal.test(t) &&
        /^(?:send|share|forward|dm|message|export|summarize|compare|save (?:it|this|the result))\b|\b(?:pdf|excel|csv|powerpoint|xlsx|pptx|ko discord)\b/i.test(
          t,
        )
      ) {
        add('clarify', 'Choose a result', {
          reason: 'Put the action directly after the result you want to use, before the final step.',
        });
        continue;
      }
    }
    if (part.parallel) {
      for (const id of tail) ends.add(id);
      tail = [];
      group++;
      launch = undefined;
      source = undefined;
      price = undefined;
    }
    const prior = steps.at(-1);
    if (prior?.group === group && prior.data.scope === 'desktop') {
      const previous = require('./desktop').parseDesktop(prior.data.text);
      if (previous?.app === 'notepad' && /^write (?!code |a note |to )/i.test(t))
        t = t.replace(/^write /i, 'type in Notepad: ');
      if (
        ['explorer', 'downloads', 'pictures', 'desktop', 'documents', 'music', 'videos'].includes(
          previous?.app,
        ) &&
        /^(?:show|list) (?:the )?files$/i.test(t)
      )
        t = 'List folder contents';
    }
    const external =
      require('./windows-settings').parse(t) ||
      require('./windows-apps').parse(t) ||
      require('./web-tools').parse(t)
        ? null
        : mcp?.match(t);
    if (external) {
      source = add(
        'mcp',
        external.candidates.length === 1 ? external.candidates[0].label : 'Choose MCP tool',
        external,
      );
      price = undefined;
      continue;
    }
    const comparison = t.match(
      /^compare (?:the )?(top|best) (one|two|three|four|five|six|seven|eight|nine|ten|[1-9]|10)(?: results?| choices?| options?)?$/i,
    );
    if (comparison && steps[source]?.tool === 'research') {
      steps[source].data.compare = t;
      steps[source].data.deep = true;
      continue;
    }
    const spec = require('./questions').identify(t);
    if (spec) {
      const n = add(
        spec.scope === 'studio' && spec.need !== 'design' ? 'research' : 'command',
        spec.title,
        spec,
      );
      if (spec.scope === 'studio') {
        source = n;
        price = undefined;
      }
      continue;
    }
    const need = missing(t);
    if (need) {
      add('command', need === 'duration' ? 'Set timer' : 'Export result', {
        need,
        scope: need === 'duration' ? 'utility' : 'studio',
      });
      continue;
    }
    const open = t.match(opener);
    if (!literal.test(t) && share.test(t) && /discord/i.test(t)) {
      // If splitting missed a boundary, never send a mixed instruction to search.
      const condition = t.match(
        /\b(?:(?:only )?if (?:the )?(?:(?:price|total|it) (?:is )?)?)?(?:under|below|less than)\s*(₹|£|\$|rs\.?|inr|usd|gbp|cad)?\s*([\d,]+(?:\.\d{1,2})?)\s*[.!]?$/i,
      );
      const limit = condition ? Number(condition[2].replaceAll(',', '')) : undefined;
      const request = condition ? t.slice(0, condition.index).trim() : t;
      const name = recipient(request);
      const currency = condition?.[1]
        ?.toUpperCase()
        .replace(/^(₹|RS\.?)$/, 'INR')
        .replace('£', 'GBP');
      if (
        source === undefined ||
        !name ||
        !/^(?:send|share|dm|forward|message)\b|\bko (?:discord|link|bhej)/i.test(request) ||
        /\b(?:but|or|and|aur)\b/i.test(request) ||
        (condition && (!(limit > 0) || price === undefined)) ||
        /\b(?:don.t|don’t|not|never|avoid|nahi|mat|research|find|search|unless|if|under|below|above|when|except|after|before|until|only|cheaper|less than)\b/i.test(
          request,
        ) ||
        !/\b(?:link|url|it|result)\b/i.test(t)
      ) {
        add('clarify', 'Specify the link and Discord contact', {
          reason: 'Use “research a topic, then send the link to NAME on Discord”.',
        });
        continue;
      }
      const previous = tail;
      const person = add('recipient', 'Resolve Discord contact', { name }, []);
      const send = add('send', 'Send verified link', { source, person, price, limit, currency }, [
        ...previous,
        person,
        source,
      ]);
      tail = [send];
      continue;
    }
    if (close.test(t)) {
      if (launches > 1 && /^close (it|chrome|the browser)\b/i.test(t)) {
        add('clarify', 'Choose which windows to close', {
          reason: 'Say “close all job tabs” to close all unchanged task tabs, or leave them open.',
        });
        continue;
      }
      add(
        'cleanup',
        'Close unchanged job tabs',
        {},
        steps.map((x) => x.id),
      );
      continue;
    }
    if (open) {
      if (launch !== undefined || launches >= 4) {
        add('clarify', 'Choose one browser', {
          reason: 'Use one browser per parallel branch, up to four browsers.',
        });
        continue;
      }
      launches++;
      launch = add('launch', 'Open ' + (open[1] || open[2]), { channel: (open[1] || open[2]).toLowerCase() });
      continue;
    }
    if (
      !literal.test(t) &&
      (/\b(?:unless|only if|if|otherwise|discord)\b/i.test(t) ||
        (share.test(t) && /\b(?:to|link|on|via)\b/i.test(t)))
    ) {
      add('clarify', 'Check the instruction', {
        reason: 'This conditional or sharing action needs a clearer supported step.',
      });
      continue;
    }
    if (/^download https:\/\//i.test(t)) {
      add('download', 'Download public file', { url: t.slice(9).trim() });
      continue;
    }
    if (
      !literal.test(t) &&
      (priceRequest(t) ||
        /\b(?:research|search (?:for )?(?:the )?(?:best|cheapest|lowest)|find (?:the )?(?:best|cheapest|lowest|current|latest)|best price|price dhoondo|look up)\b/i.test(
          t,
        ))
    ) {
      price = undefined;
      const query = t
        .replace(/^(?:deep )?(?:research|search|find|look up)(?: (?:on|for))?\s+/i, '')
        .replace(/\s+(?:research karo|dhoondo|link)$/i, '')
        .trim();
      if (
        !query ||
        require('./tasks').privateIntent(query) ||
        share.test(query) ||
        /\b(?:discord|close everything|band kar do)\b/i.test(query)
      ) {
        add('clarify', 'Separate the public query', { reason: 'Enter the research topic separately.' });
        continue;
      }
      if (priceRequest(t)) {
        price = add('shop', 'Compare available offers', { query: normalizeModel(query), launch });
        source = add('verify', 'Recheck product and price', { price });
      } else
        source = add('research', 'Research public sources', {
          query,
          launch,
          deep: /^deep /i.test(t),
          format: /\bpdf\b/i.test(t) ? 'pdf' : undefined,
        });
      continue;
    }
    if (/^https:\/\/\S+$/i.test(t)) {
      price = undefined;
      source = add('verify', 'Check public link', { url: t });
      continue;
    }
    const format = t
      .match(
        /^(?:create|make|save|export|generate|build|turn)\b.*\b(pdf|html|csv|xlsx|pptx|powerpoint|excel)\b/i,
      )?.[1]
      ?.toUpperCase();
    if (format && source !== undefined) {
      add('command', 'Export ' + format, { text: 'Export as ' + format, source });
      continue;
    }
    const item = plan(t, settings.provider, settings.language);
    if (
      item.scope === 'model' &&
      (clauses.length === 1 || /^(?:ask|explain|what|why|how|summarize)\b/i.test(t)) &&
      !/^(?:send|pay|order|buy|delete|close|click|open|transfer|purchase)\b/i.test(t)
    ) {
      add('ask', item.title, { text: t });
      continue;
    }
    if (
      ['model', 'hint', 'end', 'reset', 'mute', 'panel'].includes(item.scope) ||
      item.action?.op === 'project'
    ) {
      add('clarify', 'Unsupported step', {
        reason:
          'I couldn’t interpret “' +
          t.slice(0, 100) +
          '”. Say “change that to” and give me the revised request.',
      });
      continue;
    }
    if (
      clauses.length > 1 &&
      item.scope === 'browser' &&
      launch === undefined &&
      ['open', 'search'].includes(item.action.kind)
    ) {
      if (launch !== undefined || launches >= 4) {
        add('clarify', 'Separate the browser tasks', { reason: 'Use up to four browsers in one request.' });
        continue;
      }
      launches++;
      launch = add('launch', 'Open isolated browser', { channel: 'browser' });
    }
    const id = add('command', item.title, {
      text: t,
      scope: item.scope,
      launch: item.scope === 'browser' ? launch : undefined,
    });
    if (item.scope === 'studio') {
      source = id;
      price = undefined;
    }
  }
  validate(steps);
  return {
    version: 1,
    id: randomUUID(),
    created: Date.now(),
    project: settings.project || 'Default',
    language: settings.language || 'english',
    query: q,
    steps,
    priority: 0,
    status: 'queued',
    budget: 256,
  };
}
function validate(steps) {
  if (!steps.length || steps.length > 1024) throw Error('Split the request into smaller workflows.');
  for (const [i, s] of steps.entries())
    if (
      s.id !== i ||
      (s.tool === 'plan' && i !== 0) ||
      (s.tool === 'synthesis' &&
        (!Array.isArray(s.data?.inputs) ||
          !s.data.inputs.length ||
          s.data.inputs.some(
            (n) => !s.deps?.includes(n) || !['research', 'synthesis'].includes(steps[n]?.tool),
          ))) ||
      (s.tool === 'monitor' && !s.data?.url && !s.deps?.includes(s.data?.source)) ||
      !Object.hasOwn(registry, s.tool) ||
      !Array.isArray(s.deps) ||
      new Set(s.deps).size !== s.deps.length ||
      !s.data ||
      typeof s.data !== 'object' ||
      Array.isArray(s.data) ||
      s.deps.some((n) => !Number.isInteger(n) || n < 0 || n >= i)
    )
      throw Error('Invalid workflow dependency or tool.');
}
module.exports = { build, validate, isMulti, registry, parts, clean };
