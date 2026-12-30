'use strict';
const assert = require('node:assert/strict');
const { validate } = require('../src/planner');
const { recover } = require('../src/jobs');
const { choose, parse } = require('../src/conditions');
const { split, compile } = require('../src/autonomy');
const { pack } = require('../src/context');
const p = { autonomy: true, provider: 'offline' };
const rule = parse('If the total is below 5000, show my calendar', p);
const times = [];
for (let i = 0; i < 5000; i++) {
  const text =
    [
      'Collect two sources about transit ',
      'Research air quality ',
      'Research education ',
      'Research energy ',
      'Research rail travel ',
    ][i % 5] +
    i +
    [
      ' then summarize them in a table',
      ' meanwhile research ports',
      ' then export as PDF',
      ' meanwhile prepare a guide to cycling',
    ][i % 4];
  const start = performance.now();
  const steps = [{ id: 0, tool: 'plan', data: {}, deps: [] }, ...compile(text, split(text), p)];
  times.push(performance.now() - start);
  for (let n = 0; n < 10; n++) {
    const graph = structuredClone(steps);
    if (n % 2) graph.at(-1).deps = [graph.length - 1 + n];
    if (n % 2) assert.throws(() => validate(graph));
    else validate(graph);
  }
  for (let k = 0; k < 5; k++) {
    const j = {
      status: 'running',
      steps: [
        { tool: 'research', status: 'running' },
        { tool: 'send', committed: true, status: k % 2 ? 'running' : 'approval' },
      ],
    };
    recover(j, true);
    assert.equal(j.steps[1].status, 'uncertain');
    assert.equal(j.steps[0].status, 'queued');
  }
  for (const n of [i, 5000 + i]) assert.equal(choose(rule, { table: [['Total', n]] }).yes, n < 5000);
  assert.equal(parse('If 1 is below 2, show my calendar', { autonomy: false }), undefined);
  pack(
    [
      { role: 'user', content: 'a'.repeat(i) },
      { role: 'assistant', content: 'ok' },
    ],
    1024,
  );
}
console.log({
  parametrized: 5000,
  compileP95ms: times.sort((a, b) => a - b)[4749],
  graphs: 50000,
  recoveries: 25000,
  conditions: 10000,
});
