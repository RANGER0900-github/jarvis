'use strict';
const { redact, brief } = require('./brief');
const { dimension } = require('./recall');
function build(previous, prompt, answer) {
  const next = brief(previous, prompt, answer);
  if (!next) return;
  const choices = { ...previous?.decisions };
  for (const raw of prompt.split(/[;\n]|(?<=[.!?])\s+/)) {
    const s = redact(raw, 320);
    if (
      !s ||
      /\?$/.test(s) ||
      !/\b(must|only|need|decided|select|selected|prefer|chahiye|pasand|rakho|choose|use|deadline|budget|require|always)\b/i.test(
        s,
      )
    )
      continue;
    const key = dimension(s);
    choices[key || s.toLowerCase()] = s;
  }
  return { ...next, decisions: choices };
}
function job(j) {
  const steps = j.steps || [];
  return {
    objective: redact(j.query, 320),
    amendment: redact(j.amendment),
    completed: steps.filter((s) => s.status === 'completed').map((s) => s.id),
    pending: steps.filter((s) => !['completed', 'cancelled'].includes(s.status)).map((s) => s.id),
    questions: steps.filter((s) => s.need || s.tool === 'clarify').map((s) => s.id),
    failures: steps.filter((s) => ['failed', 'uncertain'].includes(s.status)).map((s) => s.id),
    verified: steps
      .filter(
        (s) =>
          s.status === 'completed' && (s.evidence || s.receipt || require('./evidence').proof(s, s.output)),
      )
      .map((s) => s.id),
    artifacts: steps.flatMap((s) =>
      s.output?.artifacts?.length
        ? s.output.artifacts.map((x) => ({ step: s.id, id: x.id, version: x.version }))
        : s.output?.artifactId
          ? [{ step: s.id, id: s.output.artifactId, version: s.output.version }]
          : [],
    ),
  };
}
function render(s) {
  if (!s) return '';
  return [
    s.objective && 'Objective · ' + s.objective,
    ...Object.values(s.decisions || {}).map((d) => 'Decision · ' + d),
    s.openQuestion && 'Pending · ' + s.openQuestion,
  ]
    .filter(Boolean)
    .join('\n');
}
module.exports = { build, job, render };
