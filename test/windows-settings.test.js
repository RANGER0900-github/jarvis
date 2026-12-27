'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { plan, execute } = require('../src/router');
const { Agent } = require('../src/agent');
const { Desktop } = require('../src/desktop');
const { parse, ScanMonitor } = require('../src/windows-settings');
const { answer } = require('../src/dialogue');
const pages = require('../src/settings-pages');
const { setImmediate: tick } = require('node:timers/promises');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const ok = { text: 'Done', verified: true, evidence: 'readback' };
const device = { id: '1', name: 'JBL Flip 6' };
const rows = [device, { id: '2', name: 'JBL Go' }];
const setup = (invoke, confirm = async () => true) => ({
  desktop: Object.assign(new Desktop(), { invoke }),
  uncover: async () => {},
  settings: { desktop: true, files: true, access: 'full' },
  signal: new AbortController().signal,
  confirm,
});
test('catalog and 1,000+ generated English and Hinglish settings routes stay local', () => {
  assert.ok(pages.length >= 100);
  assert.equal(new Set(pages.map((x) => x.id)).size, pages.length);
  for (const p of pages) {
    assert.match(p.id, /^[a-z0-9-]+$/);
    for (const alias of p.names) assert.equal(parse('open ' + alias + ' settings')?.page, p.id, alias);
  }
  let n = 0;
  for (const prefix of ['', 'please ', 'Jarvis, ', 'could you ', 'can you please ']) {
    for (let i = 0; i <= 100; i++)
      for (const q of ['set brightness to ' + i + '%', 'brightness ' + i + ' percent kar do']) {
        const a = plan(prefix + q);
        assert.equal(a.action?.value, i, prefix + q);
        n++;
      }
  }
  assert.equal(n, 1010);
  for (const [text, task] of Object.entries({
    'JBL ko connect karo': 'connect',
    'turn bluetooth on': 'toggle',
    'connect to jbl speaker via bluetooth': 'connect',
    'run windows security scan': 'scan',
    'scan my downloads folder': 'scan',
    'security scan start kar do': 'scan',
    'check for windows updates': 'updates',
    'scan complete hua': 'status',
    'list microphones': 'inputs',
    'switch audio output to JBL': 'output',
    'connect to wifi Home': 'join',
    'open printers settings': 'page',
    'check battery': 'battery',
  })) {
    assert.equal(plan(text).action?.task, task, text);
  }
  for (const q of [
    'turn off defender',
    'disable antivirus',
    'open ms-settings:windowsupdate-action',
    'connect to github',
    'type run a scan',
    'scan "C:\\file"',
  ])
    assert.equal(parse(q), null, q);
  assert.equal(parse('run a full system scan').mode, 'Full');
  assert.equal(parse('scan my downloads folder').file, 'downloads');
});
test('Full access still asks, rechecks identity and resumes the selected device then brightness and scan', async () => {
  const actions = [];
  const ctx = setup(async (a) => {
    if (a.inspect) return { rows };
    actions.push([a.task, a.target?.id]);
    return ok;
  });
  const agent = new Agent({ settings: ctx.settings, context: () => ctx, models: {} });
  const j = agent.queue.submit(
    'JBL connect karo, brightness 60 percent karo, aur security scan start kar do',
  );
  await tick();
  assert.equal(j.steps[0].need, 'windowsTarget', JSON.stringify(j.steps));
  assert.deepEqual(actions, []);
  answer(agent.queue, j, j.steps[0], 1);
  await tick();
  await tick();
  assert.equal(j.status, 'completed', JSON.stringify(j.steps));
  assert.deepEqual(actions, [
    ['connect', '2'],
    ['setBrightness', undefined],
    ['scan', undefined],
  ]);
});
test('permission, cancellation, stale targets and unverifiable outcomes block writes', async () => {
  const a = plan('connect to JBL Flip 6');
  let calls = 0;
  const ctx = setup(async (req) => {
    calls++;
    return req.inspect ? { rows } : { verified: false, text: 'No device' };
  });
  ctx.settings.desktop = false;
  await assert.rejects(execute(a, ctx), /Windows control/);
  ctx.settings.desktop = true;
  ctx.settings.files = false;
  await assert.rejects(execute(plan('scan my downloads'), ctx), /file access/);
  assert.equal(calls, 0);
  ctx.confirm = async () => false;
  await assert.rejects(execute(a, ctx), /Cancelled/);
  ctx.confirm = async () => {
    ctx.settings.desktop = false;
    return true;
  };
  await assert.rejects(execute(a, ctx), /disabled/);
  assert.equal(calls, 2);
  ctx.settings.desktop = true;
  const prepared = await ctx.desktop.prepare(a.action);
  prepared.expires = 0;
  await assert.rejects(ctx.desktop.run(prepared), /expired/);
  await assert.rejects(ctx.desktop.prepare({ ...a.action, deviceKey: 'stale' }), /changed/);
  ctx.confirm = async () => true;
  await assert.rejects(execute(a, ctx), /No device/);
});
test('100 parallel simulated five-step workflows preserve targets and values', async () => {
  await Promise.all(
    Array.from({ length: 100 }, async (_, i) => {
      const history = [];
      const ctx = setup(async (r) => {
        if (r.inspect) return { rows: [{ name: 'Device ' + i, id: String(i) }] };
        history.push(r.target?.id || r.value || r.task);
        return ok;
      });
      const agent = new Agent({ settings: ctx.settings, context: () => ctx, models: {} });
      const j = agent.queue.submit(
        'connect to Device ' +
          i +
          ' then set brightness to ' +
          (i + 1) +
          ' then check battery then check network then run a security scan',
      );
      await tick();
      await tick();
      assert.equal(j.status, 'completed', JSON.stringify(j.steps));
      assert.deepEqual(history, [String(i), i + 1, 'battery', 'network', 'scan']);
    }),
  );
});
test('Defender watch survives restart, skips locked sessions and ignores other scan IDs', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const id = require('node:crypto').randomUUID(),
    messages = [];
  let enabled = false,
    returned = 'other',
    polls = 0;
  const make = () =>
    new ScanMonitor(
      dir,
      async () => {
        polls++;
        return { ...ok, status: 'completed', scanId: returned };
      },
      () => enabled,
      (x) => messages.push(x),
    );
  const a = make();
  a.track(id);
  clearInterval(a.timer);
  const b = make();
  await b.poll();
  assert.equal(polls, 0);
  enabled = true;
  await b.poll();
  assert.equal(messages.length, 0);
  returned = id;
  await Promise.all([b.poll(), b.poll()]);
  assert.equal(messages.length, 1);
  assert.equal(fs.existsSync(b.file), false);
});
const pwsh = process.env.JARVIS_TEST_PWSH || (process.platform === 'win32' ? 'powershell.exe' : '');
test(
  'PowerShell settings helper compiles Core Audio and reads simulated Defender events',
  { skip: !pwsh },
  () => {
    const source = fs.readFileSync(path.join(__dirname, '../src/windows-settings.ps1'), 'utf8');
    assert.ok(source.replace(/"/g, '\\"').length < 30000);
    const bindings = source.match(/Add-Type -TypeDefinition @'[\s\S]*?\n'@/)[0];
    const script = source.replace(
      'try{$result=Main}',
      bindings +
        '\n' +
        'function Get-WinEvent { $e=[pscustomobject]@{Id=1001;RecordId=42;TimeCreated=(Get-Date)}; $e | Add-Member ScriptMethod ToXml { \'<Event><EventData><Data Name="Scan ID">{12000000-0000-0000-0000-000000000042}</Data></EventData></Event>\' }; $e }\ntry{$result=Main}',
    );
    const run = require('node:child_process').spawnSync(
      pwsh,
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { input: '{"task":"status"}', encoding: 'utf8', timeout: 20000 },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.equal(JSON.parse(run.stdout).status, 'completed', run.stdout);
  },
);
test(
  'Windows native settings helper reports actual disk space without changing settings',
  { skip: process.platform !== 'win32' },
  async () => {
    const d = new Desktop();
    const r = await d.run(parse('check storage'));
    assert.equal(r.verified, true);
    assert.match(r.text, /GB free/);
  },
);
