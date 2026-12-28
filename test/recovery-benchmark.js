'use strict';
const assert = require('node:assert/strict');
const { perform } = require('../src/recovery');
const { plan } = require('../src/router');
const { Scheduler } = require('../src/jobs');
const { setImmediate: tick } = require('node:timers/promises');
const p95 = (t) => t.sort((a, b) => a - b)[Math.ceil(t.length * 0.95) - 1];
async function main() {
  const times = [],
    interrupt = [],
    settings = { desktop: true, project: 'Default', jobMode: 'balanced' };
  let recovered = 0,
    writes = 0,
    rejected = 0;
  for (let i = 0; i < 10000; i++) {
    const value = i % 100,
      controller = new AbortController(),
      item = plan(i % 2 ? 'awaz ' + value + ' percent kar do' : 'set volume to ' + value + ' percent');
    assert.equal(item.action.value, value);
    const fault = i % 10,
      endpoint = 'output' + i;
    let sent = false;
    const started = performance.now();
    const ctx = {
      settings,
      signal: controller.signal,
      desktop: {
        nativeVerification: true,
        invoke: async () => ({
          endpoint: sent && fault === 2 ? 'other' : endpoint,
          level: sent ? value : 50,
          verified: true,
        }),
        run: async (a) => {
          assert.equal(a.expectedTarget, endpoint);
          assert.ok(!sent);
          writes++;
          sent = true;
          if (fault === 3) controller.abort();
          if (fault < 3) throw Object.assign(Error('timeout'), { uncertain: true });
          return { text: 'level checked', verified: true, evidence: 'fixture readback' };
        },
      },
    };
    if (fault === 3 || fault === 2) {
      await assert.rejects(perform(item, item.action, ctx), fault === 3 ? /aborted/ : /timeout/);
      if (fault === 3) interrupt.push(performance.now() - started);
      else rejected++;
    } else {
      const result = await perform(item, item.action, ctx);
      assert.ok(result.verified);
      if (fault < 2) {
        assert.match(result.evidence, /endpoint/);
        recovered++;
      }
    }
    times.push(performance.now() - started);
  }
  assert.equal(writes, 10000);
  assert.equal(recovered, 2000);
  assert.equal(rejected, 1000);
  const jobs = 1000;
  for (let i = 0; i < jobs; i++) {
    let steps = 0;
    const q = new Scheduler({
      settings: { ...settings, research: true, projectTools: true },
      run: async (j, s) => {
        assert.ok(s.deps.every((n) => j.steps[n].status === 'completed'));
        steps++;
        return { text: 'read', verified: true, evidence: 'fixture readback' };
      },
    });
    const j = q.submit('Research solar panels then research heat pumps');
    for (let n = 0; n < 40 && q.busy; n++) await tick();
    assert.equal(j.status, 'completed');
    assert.ok(steps >= 2);
  }
  console.log(
    JSON.stringify({
      fixtureCommands: times.length,
      jobs,
      recovered,
      rejected,
      interruptions: interrupt.length,
      dispatchP95ms: p95(times),
      interruptP95ms: p95(interrupt),
    }),
  );
  assert.ok(p95(times) < 100 && p95(interrupt) < 500);
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
