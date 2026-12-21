'use strict';
// Synthetic scheduler load. No providers, installations or external deliveries.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Manager } = require('../src/mcp');
const { Scheduler, recover } = require('../src/jobs');
const { imported } = require('../src/mcp-catalog');
const { setImmediate: tick } = require('node:timers/promises');
const settings = {
  mcp: true,
  access: 'full',
  provider: 'offline',
  jobMode: 'performance',
  project: 'Default',
};
const manager = new Manager({
  settings,
  dataDir: require('node:os').tmpdir() + '/jarvis-' + require('node:crypto').randomUUID(),
});
const account = {
  id: 'one',
  name: 'Team',
  enabled: true,
  project: 'Default',
  epoch: 'original',
  config: { type: 'http' },
  items: [{ id: 'issues', name: 'list_issues', title: 'List issues', kind: 'tool', fingerprint: 'v1' }],
  grants: { issues: 'read' },
};
manager.data.accounts.push(account);
test('100,000 MCP selections and 10,000 isolation checks', () => {
  for (let i = 0; i < 100000; i++)
    assert.equal(
      manager.match(i % 2 ? 'Team issues dikhao' : 'List Team issues').candidates[0].account,
      'one',
    );
  for (let i = 0; i < 10000; i++) {
    settings.project = 'Other' + i;
    assert.equal(manager.match('List Team issues'), null);
  }
  settings.project = 'Default';
});
test('10,000 mixed workflows run 100,000 dependency-checked steps', async () => {
  let count = 0;
  const text = Array(5).fill('List Team issues then set a timer for 5 minutes').join(' meanwhile ');
  for (let i = 0; i < 100; i++) {
    const q = new Scheduler({
      mcp: manager,
      settings,
      run: async (j, s) => {
        assert.ok(s.deps.every((id) => j.steps[id].status === 'completed'));
        assert.equal(s.tool, s.id % 2 ? 'command' : 'mcp');
        count++;
        return { text: 'ok' };
      },
    });
    for (let n = 0; n < 100; n++) q.submit(text);
    await tick();
    assert.equal(q.busy, false);
    assert.ok(q.list().every((j) => j.status === 'completed'));
  }
  assert.equal(count, 100000);
});
test('10,000 interrupted MCP calls, 1,000 reconnections and 1,000 JSON imports', async () => {
  for (let n = 0; n < 10000; n++) {
    const committed = n % 2 === 0;
    const j = {
      status: 'running',
      steps: [
        {
          tool: 'mcp',
          status: 'running',
          data: { candidates: [{ effect: committed ? 'create' : 'read' }] },
          committed,
        },
      ],
    };
    recover(j, true);
    assert.equal(j.steps[0].status, committed ? 'uncertain' : 'queued');
  }
  manager.connect = async () => ({ items: account.items, client: {}, close: async () => {} });
  for (let i = 0; i < 1000; i++) {
    await manager.discover(account);
    await manager.drop(account.id);
    assert.equal(manager.sessions.size, 0);
    const input = JSON.stringify({ servers: { ['server' + i]: { url: 'https://example.org/mcp' } } });
    assert.equal(imported(input)[0].name, 'server' + i);
  }
});
