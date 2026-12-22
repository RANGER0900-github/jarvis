'use strict';
const { safe, excerpt } = require('./context');
function redact(s, n = 240) {
  if (typeof s !== 'string' || !safe(s)) return '';
  return excerpt(
    s
      .replace(
        /\b(?:https?:\/\/|www\.)\S+|[\w.+-]+@[\w.-]+|(?:[a-z]:\\|\/home\/|\/Users\/|\\\\)\S+|\+?\d[\d ().-]{7,}\d|[\w-]{32,}/gi,
        '[redacted]',
      )
      .replace(/[\x00-\x1f]+/g, ' ')
      .trim(),
    n,
  );
}
function brief(previous, prompt, response) {
  const instruction = redact(prompt);
  if (!instruction) return null;
  const constraints = { ...previous?.constraints };
  const { dimension } = require('./recall');
  const changed = new Set(
    prompt
      .split(/[;\n]|(?<=[.!?])\s+/)
      .filter((s) => /^(actually|instead|ab se|from now on|i prefer)\b/i.test(s))
      .map(dimension)
      .filter(Boolean),
  );
  const keep = (v) => !changed.has(dimension(v));
  for (const name of ['preference', 'requirement']) {
    if (constraints[name]) constraints[name] = [].concat(constraints[name]).filter(keep);
  }
  for (const sentence of prompt.split(/[;\n]|(?<=[.!?])\s+/)) {
    const slot = /\b(budget|under|below)\b/i.test(sentence)
      ? 'budget'
      : /\b(deadline|due by)\b/i.test(sentence)
        ? 'deadline'
        : /\b(prefer|pasand|actually|instead|ab se)\b/i.test(sentence)
          ? 'preference'
          : /\b(must|only|chahiye|rakho)\b/i.test(sentence)
            ? 'requirement'
            : '';
    if (slot) {
      const value = redact(sentence, 240);
      if (slot === 'requirement' || slot === 'preference') {
        const key = dimension(value);
        const list = []
          .concat(constraints[slot] || [])
          .filter((v) => v !== value && (!key || dimension(v) !== key));
        constraints[slot] = [...list, value];
      } else constraints[slot] = value;
    }
  }
  const decision = redact(response, 350);
  return {
    objective:
      (previous?.objective || instruction)
        .split(/(?<=[.!?])\s+/)
        .filter(keep)
        .filter(
          (v) =>
            !constraints.budget ||
            !(/\b(budget|under|below)\b/i.test(v) && /\d/.test(v)) ||
            v === constraints.budget,
        )
        .join(' ') || instruction,
    constraints,
    latest: instruction,
    conclusion: decision,
    openQuestion: decision.endsWith('?') ? decision.split(/[.!]\s+/).at(-1) : '',
  };
}
function capabilities(inventory, id) {
  const result = new Map();
  for (const m of inventory) {
    const name = m.id || m.name;
    if (typeof name !== 'string' || name.length > 250) continue;
    const tokens = Number(m.context_length || m.max_model_len || m.inputTokenLimit || m.context_window);
    const modes = m.architecture?.input_modalities || m.input_modalities;
    result.set(id === 'gemini' ? name.replace(/^models\//, '') : name, {
      window: Number.isSafeInteger(tokens) && tokens >= 1024 && tokens <= 10000000 ? tokens : undefined,
      media: Array.isArray(modes) ? modes.filter((x) => ['image', 'video', 'audio'].includes(x)) : [],
    });
  }
  return result;
}
module.exports = { brief, capabilities, redact };
