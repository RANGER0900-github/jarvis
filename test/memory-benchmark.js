'use strict';
const { Memory } = require('../src/memory'),
  { Workspace } = require('../src/workspace'),
  { brief } = require('../src/brief'),
  { pack } = require('../src/context'),
  { summarize } = require('../src/library'),
  { recover } = require('../src/jobs');
const os = require('node:os'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-bench-'));
const w = new Workspace(dir),
  cases = require('./memory-cases.json'),
  full = process.argv.includes('--full'),
  size = full ? 100000 : 1000,
  n = full ? 10000 : 100;
const m = new Memory(w, { seal: (s) => s, open: (s) => s });
const t = performance.now();
try {
  w.select('Other', true);
  w.select('Default');
  assert.equal(
    m.restore(
      Array.from({ length: size }, (_, i) => ({
        scope: 'project',
        project: i % 2 ? 'Other' : 'Default',
        id: 'id' + i,
        text: 'Research note for client' + i,
      })),
    ),
    size,
  );
  const cold = performance.now() - t;
  for (const [text] of cases) m.save({ text });
  let correct = 0,
    total = 0;
  for (const [answer, ...queries] of cases)
    for (const q of queries) {
      total++;
      if (
        m
          .search(q)
          .slice(0, 5)
          .some((e) => e.text === answer)
      )
        correct++;
      else console.log('miss', q);
    }
  const times = [];
  for (let i = 0; i < 500; i++) {
    const begin = performance.now();
    const results = m.search('client' + i * 2);
    times.push(performance.now() - begin);
    assert.equal(results[0].id, 'id' + i * 2);
  }
  const turns = Array.from({ length: 100 }, (_, i) => ({
    role: i % 2 ? 'assistant' : 'user',
    content: 'Short example ' + i,
  }));
  for (let i = 0; i < n; i++) {
    assert.equal(m.search('client' + (2 * i + 1)).length, 0);
    const b = brief(null, 'Must run offline. Must export PDF.', 'Ok');
    assert.equal(b.constraints.requirement.length, 2);
    assert.doesNotMatch(
      summarize('User · Use blue for dashboard', [
        { role: 'user', content: 'Actually use green for dashboard' },
      ]),
      /blue/,
    );
    const j = { status: 'running', steps: [{ tool: 'mcp', status: 'running', committed: true, data: {} }] };
    recover(j, true);
    assert.equal(j.steps[0].status, 'uncertain');
    assert.ok(pack(turns, 500).rest.length >= 6);
    assert.throws(() =>
      m.transaction(() => {
        m.set('partial', 'bad');
        throw Error('interruption');
      }),
    );
  }
  assert.equal(m.meta('partial'), undefined);
  const scores = {
    hardware: os.cpus()[0].model,
    ramGiB: Math.round(os.totalmem() / 2 ** 30),
    platform: os.platform(),
    node: process.version,
    records: size,
    importIndexMs: Math.round(cold),
    p95ms: times.sort((a, b) => a - b)[474],
    correct,
    total,
    recallAt5: correct / total,
    turns: n * 100,
    handoffs: n,
    corrections: n,
    transactionRollbacks: n,
    jobRecoveries: n,
    peakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024),
    totalSeconds: Math.round((performance.now() - t) / 1000),
  };
  console.log(JSON.stringify(scores));
  assert.ok(correct / total >= 0.95);
} finally {
  m.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 4 });
}
