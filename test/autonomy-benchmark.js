'use strict';
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { setTimeout: delay } = require('node:timers/promises');
const { build, validate } = require('../src/planner');
const { prepare, expand } = require('../src/autonomy');
const { recover, Scheduler } = require('../src/jobs');
const settings = {
  autonomy: true,
  project: 'Default',
  access: 'full',
  background: true,
  provider: 'offline',
  research: true,
  projectTools: true,
};
const commands = [
  'Research solar panels',
  'research wind farms',
  'research batteries',
  'research heat pumps',
];
async function measure(jobMode) {
  let active = 0,
    peak = 0,
    completed = 0;
  const q = new Scheduler({
    settings: { ...settings, jobMode },
    run: async (j, s, c) => {
      if (s.tool === 'plan')
        return {
          text: 'ready',
          verified: true,
          evidence: 'benchmark fixture output',
          expansion: await expand(j, settings, {}, c),
        };
      if (s.tool === 'research') {
        peak = Math.max(peak, ++active);
        await delay(40);
        active--;
        completed++;
      } else {
        assert.equal(s.tool, 'synthesis');
        assert.equal(completed, 4);
      }
      return { text: 'ok', verified: true, evidence: 'benchmark fixture output' };
    },
  });
  const start = performance.now();
  const j = q.submit(commands.join(' meanwhile ') + ' then compare them');
  while (q.busy && performance.now() - start < 10000) await delay(2);
  assert.equal(j.status, 'completed');
  assert.equal(completed, 4);
  assert.equal(peak, jobMode === 'sequential' ? 1 : 4);
  return { peak, ms: Math.round(performance.now() - start) };
}
async function benchmark() {
  const times = [];
  for (let n = 0; n < 500; n++) {
    const topic =
      ['urban transport', 'water usage', 'solar energy', 'education policy', 'food prices'][n % 5] +
      ' in ' +
      (1950 + Math.floor(n / 5));
    const text =
      n % 2
        ? 'Collect three sources about ' + topic + ', summarize them in a table and export to Excel'
        : topic + ' ke baare mein teen sources dhoondo, phir table banao aur Excel mein export karo';
    const start = performance.now(),
      job = prepare(build(text, settings), settings);
    const steps = await expand(job, settings, {}, {});
    validate([...job.steps, ...steps]);
    assert.equal(steps[0].data.minSources, 3);
    assert.ok(steps[0].data.query.includes(topic));
    assert.equal(steps[2].data.source, 2);
    times.push(performance.now() - start);
  }
  for (let n = 0; n < 10000; n++) {
    const j = {
      status: 'running',
      steps: [
        { tool: 'research', status: 'running' },
        { tool: 'send', status: n % 2 ? 'running' : 'approval', committed: true },
      ],
    };
    recover(j, true);
    assert.equal(j.steps[0].status, 'queued');
    assert.equal(j.steps[1].status, 'uncertain');
  }
  console.log({
    syntheticPlans: times.length,
    p95ms: times.sort((a, b) => a - b)[474],
    simulatedRecoveries: 10000,
    sequential: await measure('sequential'),
    performance: await measure('performance'),
  });
}
benchmark().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
