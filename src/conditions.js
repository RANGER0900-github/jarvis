'use strict';
// Literal operands and local, pinned two-column facts only. Unknown is never false.
const matches = (q) => /^if\s/i.test(q);
const operators =
  /^(.+?)\s+(?:is\s+)?(below|under|less than|above|over|greater than|at most|at least|equals?|before|after|on)\s+(.+)$/i;
const label = /^[a-z][a-z0-9 -]{0,59}$/i;
function scalar(value) {
  const s = String(value).trim();
  if (/^\d{4}-\d\d-\d\d$/.test(s)) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === s) return { n: ms, unit: 'date' };
    return;
  }
  if (/^(yes|no|true|false)$/i.test(s)) return { n: Number(/^(yes|true)$/i.test(s)), unit: 'boolean' };
  const m = s.match(
    /^(?:(₹|INR|USD|CAD|EUR|€|GBP|£)\s*)?(\d{1,12}|\d{1,3}(?:,\d{3}){1,3})(?:\.(\d{1,2}))?\s*(minutes?|hours?|days?|%)?$/i,
  );
  if (!m || (m[1] && m[4])) return;
  const suffix = m[4]?.toLowerCase(),
    money = m[1]?.toUpperCase();
  const n = Number(m[2].replaceAll(',', '')) * 100 + Number((m[3] || '').padEnd(2, '0'));
  const converted = n * (suffix?.startsWith('hour') ? 60 : suffix?.startsWith('day') ? 1440 : 1);
  if (!Number.isSafeInteger(converted)) return;
  return {
    n: converted,
    unit: suffix
      ? suffix === '%'
        ? '%'
        : 'minutes'
      : { '₹': 'INR', '€': 'EUR', '£': 'GBP' }[money] || money || '',
  };
}
function expression(raw, depth = 0) {
  if (depth > 8) throw Error();
  const s = raw.trim().toLowerCase();
  let level = 0,
    cut = -1,
    width;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') level++;
    if (s[i] === ')') level--;
    if (level < 0 || level > 8) throw Error();
    if (level === 0 && s.startsWith(' or ', i)) {
      cut = i;
      width = 4;
      break;
    }
    if (level === 0 && cut < 0 && s.startsWith(' and ', i)) {
      cut = i;
      width = 5;
    }
  }
  if (level) throw Error();
  const child = (x) => expression(x, depth + 1);
  if (cut >= 0)
    return {
      op: width === 4 ? 'or' : 'and',
      left: child(s.slice(0, cut)),
      right: child(s.slice(cut + width)),
    };
  if (s.startsWith('not ')) return { op: 'not', child: child(s.slice(4)) };
  if (s.startsWith('(') && s.endsWith(')')) return child(s.slice(1, -1));
  const match = s.match(operators);
  if (!match) throw Error();
  const key = match[1].replace(/^the /, '').trim(),
    target = scalar(match[3]),
    op = match[2];
  if (
    !target ||
    (!label.test(key) && !scalar(key)) ||
    /^(before|after|on)$/.test(op) !== (target.unit === 'date') ||
    (target.unit === 'boolean' && !op.startsWith('equal'))
  )
    throw Error();
  return { key, op, target };
}
function needsTable(r) {
  return r.child ? needsTable(r.child) : r.left ? needsTable(r.left) || needsTable(r.right) : !scalar(r.key);
}
function parse(q, p) {
  if (!p.autonomy || q.length > 4000) return;
  const m = q.match(/^if\s+(.+?)(?:,(?!\d)|\s+then\s+)\s*(.+)$/i);
  if (!m) return;
  let tree;
  try {
    tree = expression(m[1]);
  } catch {
    return;
  }
  const choices = m[2].split(/,?\s+otherwise\s+/i);
  if (choices.length > 2) return;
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

  if (!branches.length) return;
  return { ...tree, branches };
}
function evaluate(rule, doc) {
  if (rule.child) {
    const x = evaluate(rule.child, doc);
    return x === undefined ? undefined : !x;
  }
  if (rule.left) {
    const a = evaluate(rule.left, doc),
      b = evaluate(rule.right, doc);
    if (a === undefined || b === undefined) return;
    return rule.op === 'and' ? a && b : a || b;
  }
  let value = scalar(rule.key);
  if (!value) {
    const rows = doc?.table?.filter((r) => String(r[0]).trim().toLowerCase() === rule.key);
    if (rows?.length !== 1 || rows[0].length !== 2) return;
    value = scalar(rows[0][1]);
  }
  const target = rule.target || scalar(rule.amount);
  if (!value || !target || value.unit !== target.unit) return;
  const n = value.n,
    b = target.n;
  switch (rule.op) {
    case 'at most':
      return n <= b;
    case 'at least':
      return n >= b;
    case 'below':
    case 'under':
    case 'less than':
    case 'before':
      return n < b;
    case 'above':
    case 'over':
    case 'greater than':
    case 'after':
      return n > b;
    case 'equal':
    case 'equals':
    case 'on':
      return n === b;
  }
}
function choose(rule, doc) {
  const yes = evaluate(rule, doc);
  if (yes !== undefined) return { yes, branch: rule.branches[yes ? 0 : 1] };
}
module.exports = { matches, parse, choose, needsTable };
