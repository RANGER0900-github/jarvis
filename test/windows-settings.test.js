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
test('audio preferences save only a digest and refuse changed or unavailable devices', async () => {
  let active = { ...device, connected: true };
  const ctx = setup(async (a) => (a.inspect ? { rows: [active] } : ok));
  const saved = new Map();
  ctx.desktop.audioMemory = {
    allowed: () => true,
    set: (k, v) => saved.set(k, v),
    get: (k) => saved.get(k),
    clear: () => saved.clear(),
  };
  const run = (q) => execute(plan(q), ctx);
  await run('save current speaker as preferred');
  assert.match(saved.get('output'), /^[a-f0-9]{64}$/);
  await run('use my preferred speaker');
  active = { ...active, id: 'new' };
  await assert.rejects(run('use my preferred speaker'), /changed/);
  await run('forget my preferred audio devices');
  assert.equal(saved.size, 0);
  await assert.rejects(run('use my preferred speaker'), /Save your current/);
});
test('Bluetooth follow-up requires an unexpired matching device and never switches to a replacement', async () => {
  let present = [device];
  const ctx = setup(async (a) => (a.inspect ? { rows: present } : ok));
  const run = (q) => execute(plan(q), ctx);
  await assert.rejects(run('disconnect it'), /Which Bluetooth/);
  await run('connect to JBL');
  await run('disconnect it');
  present = [{ ...device, id: '2' }];
  await assert.rejects(run('reconnect it'), /changed/);
  ctx.desktop.recentDevice.expires = 0;
  await assert.rejects(run('disconnect it'), /Which Bluetooth/);
});
test('battery check-ins follow the daily cap, busy state and language', () => {
  const { suggest, remember } = require('../src/initiative');
  const now = new Date(2026, 4, 14, 12, 30).getTime();
  const p = { proactive: true, language: 'hinglish', breaks: false };
  const args = { now, settings: p, activeSince: now - 600000, lowBattery: true, idleSeconds: 10 };
  assert.equal(suggest({ ...args, busy: true }), undefined);
  const offer = suggest(args);
  assert.match(offer.text, /bees percent/);
  remember(p, offer, undefined, now);
  assert.equal(suggest({ ...args, now: now + 180 * 60000 }), undefined);
  assert.equal(suggest({ ...args, settings: { ...p, proactive: false } }), undefined);
});
test('held-out settings phrases are routed locally with the correct capability', () => {
  const cases = {
    connect: [
      'Jarvis, connect to my JBL Flip 6 via Bluetooth',
      'J B L speaker connect kar do',
      'bluetooth se Bose ko connect karo',
      'Reconnect to AirPods',
      'Please connect my headphones',
    ],
    disconnect: ['disconnect from JBL', 'Bose disconnect karo'],
    scan: [
      'run windows security scan',
      'Can you perform a full system scan?',
      'scan my PC for malware',
      'Windows security scan shuru karo',
      'run a quick Windows Defender antivirus scan',
      'Scan the Downloads folder',
    ],
    setBrightness: [
      'could you adjust my brightness to 75%',
      'brightness 50 kar do',
      'set brightness to forty five percent',
    ],
    battery: ['Kitni battery bachi hai?', 'how much battery is left', 'Check the battery level'],
    network: ['internet chal raha hai', 'Check my Wi-Fi connection'],
    security: ['Show Windows Security status', 'check antivirus'],
    page: ['take me to Windows Update', 'Open the printerS setting', 'Night light settings kholo'],
    toggle: ['turn Wi-Fi off', 'bluetooth on kar do', 'switch on night light'],
    status: ['Scan complete hua?', 'is the scan finished?'],
    output: ['use JBL as my speaker', 'switch audio output to headphones'],
    input: ['switch microphone to Blue Yeti', 'set default mic to headset'],
    displays: ['Identify displays', 'list connected monitors'],
    updates: ['check for Windows updates', 'look for available Windows updates'],
    plan: ['switch power plan to balanced'],
  };
  const errors = [];
  for (const [task, queries] of Object.entries(cases))
    for (const q of queries) if (plan(q).action?.task !== task) errors.push(q);
  assert.deepEqual(errors, []);
});
test('500 simulated device workflows reject missing, cancelled, stale and uncertain operations', async () => {
  for (let i = 0; i < 500; i++) {
    const mode = i % 5;
    const ctx = setup(
      async (req) => {
        if (req.inspect) return { rows: mode === 0 ? [] : rows };
        if (req.task === 'guide') return { verified: false, text: 'Pair manually' };
        if (req.task === 'connect' && mode === 3) return { uncertain: true, text: 'Unknown outcome' };
        return ok;
      },
      async () => mode !== 1,
    );
    ctx.settings.language = 'hinglish';
    const item = plan('JBL Flip 6 connect karo');
    if (mode === 2) item.action.deviceKey = 'expired';
    if (mode === 4) assert.match((await execute(item, ctx)).text, /connect ho gaya/);
    else
      await assert.rejects(
        execute(item, ctx),
        [/Pair manually/, /Cancelled/, /changed/, /Unknown outcome/][mode],
      );
  }
});
