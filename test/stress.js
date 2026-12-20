'use strict';
// Offline only. No live provider calls or external deliveries.
const test = require('node:test'),
  assert = require('node:assert/strict');
const { Scheduler, recover } = require('../src/jobs');
const { build } = require('../src/planner');
const { Routing } = require('../src/providers');
const { reply } = require('../src/dialogue');
const { Workspace } = require('../src/workspace');
const { suggest, remember } = require('../src/initiative');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { setImmediate: tick } = require('node:timers/promises');
const settings = { jobMode: 'performance', access: 'full', project: 'Default', provider: 'offline' };
async function settle(q) {
  for (let i = 0; i < 5000 && q.busy; i++) await tick();
  assert.ok(!q.busy);
}
test('25,000 English and Roman Hinglish instructions preserve contact and query boundaries', () => {
  for (let i = 0; i < 25000; i++) {
    const person = 'Alex ' + i;
    const t =
      i % 2
        ? 'Chrome kholo aur camera ka best price dhoondo aur ' +
          person +
          ' ko discord par link bhejo aur sab band karo'
        : 'Open Edge and find the best price for a camera then send the link to ' +
          person +
          ' on Discord then close everything';
    const { steps } = build(t, settings);
    assert.equal(steps.find((s) => s.tool === 'recipient').data.name, person);
    assert.doesNotMatch(steps.find((s) => s.tool === 'shop').data.query, /Alex|Discord/i);
  }
});
test('10,000 workflows and 100,000 ordered and parallel steps respect dependencies', async () => {
  let count = 0,
    peak = 0;
  const q = new Scheduler({
    settings,
    run: async (j, s) => {
      assert.ok(s.deps.every((i) => j.steps[i].status === 'completed'));
      peak = Math.max(peak, q.active.size);
      count++;
      return { text: 'Checked', verified: true };
    },
  });
  const group = Array.from({ length: 5 }, (_, i) => 'set a timer for ' + (i + 1) + ' minutes').join(' then ');
  for (let batch = 0; batch < 500; batch++) {
    for (let i = 0; i < 20; i++) q.submit(group + ' meanwhile ' + group);
    await settle(q);
    for (const j of q.list()) {
      assert.equal(j.steps.length, 10);
      assert.equal(j.outcome, 'verified');
      q.control({ op: 'delete', id: j.id });
    }
  }
  assert.equal(count, 100000);
  assert.equal(peak, 8);
});
test('5,000 restricted requests, 5,000 interrupted deliveries, 10,000 stale answers', async () => {
  let calls = 0;
  const q = new Scheduler({
    settings: { ...settings, browser: false, downloads: false },
    run: async () => {
      calls++;
      return { text: 'Unexpected' };
    },
  });
  for (let b = 0; b < 100; b++) {
    for (let i = 0; i < 50; i++) {
      const j = q.submit(i % 2 ? 'open chrome' : 'download https://example.com/report.pdf');
      const copy = build('Research a camera then send the link to Ana on Discord', settings);
      const s = copy.steps.find((s) => s.tool === 'send');
      copy.status = s.status = 'running';
      s.committed = true;
      recover(copy, true);
      assert.equal(s.status, 'uncertain');
    }
    await settle(q);
    for (const j of q.list()) {
      assert.equal(j.status, 'waiting');
      const s = j.steps[0];
      Object.assign(s, { need: 'market', questionId: 'new' });
      for (const raw of ['Canada', 'first']) {
        q.prompt = { id: j.id, step: 0, questionId: 'old', until: Date.now() + 60000 };
        assert.equal(reply(q, raw), false);
      }
      q.control({ op: 'delete', id: j.id });
    }
  }
  assert.equal(calls, 0);
});
test('10,000 synthetic provider failures and 90 days of check-in activity', () => {
  let now = +new Date(2026, 0, 1);
  const router = new Routing({ profiles: {} }, () => now),
    p = { id: 'mock', base: 'https://example.com' };
  for (let i = 0; i < 10000; i++) {
    router.record(p, 0, { status: i % 2 ? 503 : 429, delay: 1000 }, 50);
    assert.equal(router.remaining(p), 1000);
    now += 1001;
    assert.equal(router.remaining(p), 0);
  }
  const settings = { proactive: true },
    buckets = new Map();
  const activeSince = now;
  for (let n = 0; n < 90 * 1440; n++, now += 60000) {
    const busy = n % 8 === 0;
    const check = suggest({ now, activeSince, settings, busy, idleSeconds: 0 });
    if (!check) continue;
    assert.ok(!busy);
    remember(settings, check, undefined, now);
    buckets.set(check.day, 1 + (buckets.get(check.day) || 0));
  }
  assert.ok(buckets.size >= 90);
  assert.ok(Math.max(...buckets.values()) <= 3);
});
test('10,000 project memory retrievals stay scoped', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-stress-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const work = new Workspace(root);
  for (const key of ['Alpha', 'Beta']) {
    work.select(key, true);
    work.remember('project', 'Build release ' + key);
    work.remember('project', 'Build private', undefined, false, true);
  }
  for (let i = 0; i < 10000; i++) {
    const key = i % 2 ? 'Alpha' : 'Beta';
    work.select(key);
    const result = work.context('Build release');
    assert.ok(result.includes(key));
    assert.doesNotMatch(result, i % 2 ? /Beta|private/ : /Alpha|private/);
  }
});
