'use strict';
// Amend only a public research parameter. Existing delivery conditions are immutable.
function correction(raw) {
  const t = raw
    .trim()
    .replace(/^(?:actually|wait|ruko|nahi)[, ]+/i, '')
    .replace(/[.!?]+$/, '');
  const budget = t.match(
    /^(?:(?:increase|decrease|change|raise|lower|set|make) (?:my |the )?)?budget (?:to |is |ko )?((?:INR|USD|CAD|GBP|Rs\.?|[₹$£])?\s*\d[\d,]*(?:\.\d+)?\s*(?:k|lakh|rupees|dollars)?)(?: kar do| rakho)?$/i,
  );
  if (budget) return { key: 'budget', value: budget[1].trim() };
  const filter = t.match(/^only (?:show|include|compare|consider) ([\p{L}\d+ -]{2,64})$/iu);
  if (filter && !/\b(?:then|send|share|password|discord|my|email|open|close|private)\b/i.test(filter[1]))
    return { key: 'filter', value: filter[1] };
}
function revise(q, change) {
  const matches = q
    .list()
    .filter((j) => !j.saved && !['completed', 'cancelled'].includes(j.status))
    .flatMap((j) =>
      j.steps
        .filter((s) => s.tool === 'research' && (s.data.query || s.fields?.uses || s.fields?.topic))
        .map((s) => ({ s, j })),
    );
  if (matches.length !== 1) throw Error('Choose one research request and use Revise to adjust it.');
  const { j, s } = matches[0];
  const affected = new Set([s.id]);
  for (const x of j.steps) if (x.deps.some((id) => affected.has(id))) affected.add(x.id);
  const steps = j.steps.filter((x) => affected.has(x.id));
  if (
    steps.some(
      (x) => x.committed || x.receipt || x.status === 'uncertain' || (x.status === 'completed' && x !== s),
    )
  )
    throw Error('A dependent step already ran. Review the saved result before starting another request.');
  for (const x of steps) {
    const active = q.active.get(j.id + '/' + x.id);
    if (active) active.controller.abort();
    for (const k of [
      'output',
      'error',
      'draft',
      'choices',
      'need',
      'questionId',
      'form',
      'evidence',
      'contact',
    ])
      delete x[k];
    if (!active) x.status = 'queued';
  }
  s.revisions = { ...s.revisions, [change.key]: change.value };
  j.amendment = [
    s.revisions.budget && 'Budget ' + s.revisions.budget,
    s.revisions.filter && 'Only ' + s.revisions.filter,
  ]
    .filter(Boolean)
    .join(' · ');
  q.prompt = null;
  if (j.status !== 'paused') j.status = 'queued';
  q.save(j);
  q.pump();
  return j;
}
function revisedQuery(base, changes) {
  if (!changes) return base;
  let query = base;
  if (changes.budget)
    query =
      query
        .replace(
          /\b(?:under|below|up to|within|budget(?: of)?)\s*(?:INR|USD|CAD|GBP|Rs\.?|[₹$£])?\s*\d[\d,]*(?:\.\d+)?\s*(?:k\b|lakh\b|rupees\b|dollars\b)?/gi,
          ' ',
        )
        .trim() +
      ' under ' +
      changes.budget;
  if (changes.filter) query += ' only ' + changes.filter;
  return query;
}
module.exports = { correction, revise, revisedQuery };
