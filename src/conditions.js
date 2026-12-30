'use strict';
// Conditional choices are resolved only from user literals or a pinned local revision.
const number = '(?:\\d{1,12}(?:\\.\\d{1,2})?)';
const pattern = new RegExp(
  '^if (?:the )?(total|price|' +
    number +
    ') (?:is )?(below|under|less than|above|over|greater than|at most|at least|equals?) (' +
    number +
    ')(?:,\\s*| then )(.+?)(?:,? otherwise (.+))?$',
  'i',
);
const matches = (q) => /^if (?:the )?(?:total|price|\d)/i.test(q);
function parse(q, p) {
  const match = q.match(pattern);
  if (!match || !p.autonomy) return;
  const [, key, op, amount, ...choices] = match;
  const branches = [];
  for (const text of choices) {
    if (!text) continue;
    if (
      /\b(?:if|otherwise|unless|then|except|without|never|not|don.t|send|upload|buy|delete|pay|book|instead|only|email)\b/i.test(
        text,
      ) ||
      require('./planner').parts(text).length !== 1
    )
      return;
    const item = require('./router').plan(text, 'offline', p.language);
    const action = item.action?.kind || item.action?.op;
    if (
      !(
        (item.scope === 'calendar' && ['show', 'free', 'create'].includes(action) && !item.action.prepare) ||
        (item.scope === 'utility' && ['calculate', 'convert', 'timer', 'date', 'time'].includes(action)) ||
        (item.scope === 'collection' && item.batch.length > 0)
      )
    )
      return;
    branches.push({ text, scope: item.scope, action: action || 'collection' });
  }
  return { key: key.toLowerCase(), op: op.toLowerCase(), amount: Number(amount), branches };
}
function choose(rule, doc) {
  let value = rule.key;
  if (['total', 'price'].includes(value)) {
    const rows = doc?.table?.filter((r) => String(r[0]).trim().toLowerCase() === value);
    if (rows?.length !== 1 || rows[0].length !== 2) return;
    value = String(rows[0][1]).trim();
  }
  if (!new RegExp('^' + number + '$').test(value)) return;
  const n = Number(value),
    b = rule.amount;
  const yes =
    rule.op === 'at most'
      ? n <= b
      : rule.op === 'at least'
        ? n >= b
        : /^(below|under|less)/.test(rule.op)
          ? n < b
          : /^(above|over|greater)/.test(rule.op)
            ? n > b
            : n === b;
  return { yes, branch: rule.branches[yes ? 0 : 1] };
}
module.exports = { matches, parse, choose };
