'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { plan, execute } = require('../src/router');
const { build } = require('../src/planner');
const { Desktop } = require('../src/desktop');
const { Agent } = require('../src/agent');
const { execFileSync } = require('node:child_process');
const helper = require('node:fs').readFileSync(require.resolve('../src/windows-apps.ps1'), 'utf8');
const pwsh = process.env.JARVIS_TEST_PWSH || (process.platform === 'win32' ? 'powershell.exe' : '');
const context = {
  settings: { desktop: true, files: true },
  uncover: async () => {},
  signal: new AbortController().signal,
  confirm: async () => true,
};
test('local Windows routes preserve tab navigation, app names and project files', () => {
  for (const [q, op] of Object.entries({
    'open app Telegram': 'activate',
    'open Visual Studio Code': 'activate',
    'Excel kholo': 'activate',
    'list open windows': 'windows',
    'show installed apps': 'apps',
    'select tab Home': 'control',
    'focus field Search': 'control',
    'show app controls': 'inspectApp',
    'what can you do in this app': 'inspectApp',
    'switch to Notepad': 'switchApp',
    'Notepad mein hello likho': 'type',
    'list folder contents': 'folderItems',
  })) {
    const item = plan(q, 'gemini');
    assert.equal(item.scope, 'desktop', q);
    assert.equal(item.action.op, op, q);
  }
  assert.equal(plan('switch to tab two').scope, 'browser');
  assert.equal(plan('list files').scope, 'workspace');
  assert.equal(build('open Downloads then list files').steps.at(-1).data.scope, 'desktop');
  for (const q of [
    'open cmd',
    'open PowerShell',
    'open calc.exe',
    'open app ../abc',
    'open Paint && echo hi',
    'open app ms-settings:',
    'open app cmd /c hello',
  ])
    assert.notEqual(plan(q).action?.op, 'activate', q);
});
test('app controls and launches require live target inspection and recheck desktop and files grants', async () => {
  const desktop = new Desktop(),
    ctx = { ...context, settings: { ...context.settings }, desktop };
  let dispatched = 0;
  desktop.invoke = async (a) => {
    if (a.inspect) return { app: 'Fixture', window: 12 };
    dispatched++;
    return { verified: true, evidence: 'fixture app state', text: 'ok' };
  };
  for (const q of ['open app Telegram', 'switch to Photos', 'select tab Home']) {
    const item = plan(q);
    await assert.rejects(desktop.run(item.action), /approve/);
    await assert.rejects(execute(item, { ...ctx, confirm: async () => false }), /Cancelled/);
    await assert.rejects(
      execute(item, {
        ...ctx,
        confirm: async () => {
          ctx.settings.desktop = false;
          return true;
        },
      }),
      /disabled/,
    );
    ctx.settings.desktop = true;
  }
  ctx.settings.files = false;
  await assert.rejects(execute(plan('list folder contents'), ctx), /file access/);
  assert.equal(dispatched, 0);
});
test('Notepad dictation stays literal and is tied to the launched window in the main queue', async () => {
  const binding = { owner: 123, window: 456 },
    actions = [];
  const desktop = new Desktop();
  desktop.invoke = async (a) => {
    actions.push(a);
    if (a.op === 'launch')
      return { binding, text: 'opened', verified: true, evidence: 'fixture window binding' };
    if (a.inspect) return { app: 'notepad', ...binding };
    return { text: 'written', verified: true, evidence: 'fixture text readback' };
  };
  const agent = new Agent({
    settings: { access: 'full', desktop: true, provider: 'offline', project: 'Default' },
    models: {},
    context: () => ({ uncover: async () => {}, desktop }),
  });
  const j = agent.queue.submit('Open Notepad and write Hello Jaya');
  for (let i = 0; i < 100 && agent.queue.busy; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(j.status, 'completed', JSON.stringify(j.steps));
  assert.deepEqual(
    actions.map((a) => a.op),
    ['launch', 'type', 'type'],
  );
  for (const a of actions.slice(1)) {
    assert.deepEqual(a.binding, binding);
    assert.equal(a.expectedApp, 'notepad');
    assert.equal(a.value, 'Hello Jaya');
  }
});
test('Windows helper stays inside command limit and never evaluates app labels', () => {
  assert.ok(helper.replace(/"/g, '\\"').length < 30000);
  assert.doesNotMatch(helper, /Invoke-Expression|ScriptBlock\]::Create|cmd\.exe|SendKeys|Start-Process/i);
});
test(
  'PowerShell resolves exact local entries and rejects duplicates, stale identities and expired approvals',
  { skip: !pwsh },
  () => {
    const prefix = helper.slice(0, helper.indexOf("$failure='Windows could not inspect"));
    const code =
      prefix +
      `
 function Registered-Apps {
   $item=[pscustomobject]@{}
   $item|Add-Member ScriptMethod ExtendedProperty {return 'C:\\Apps\\Editor.exe'}
   foreach($name in @('Editor','Multiple','Multiple')){
     [pscustomobject]@{label=$name;id='fixed';entry=$item}
   }
 }
 $failure='unexpected'
 try {$result=Open-Registered $null} catch {$result=@{error=$failure}}
 $writer.WriteLine((ConvertTo-Json -InputObject $result -Compress))
 `;
    const run = (options) =>
      JSON.parse(
        execFileSync(pwsh, ['-NoProfile', '-NonInteractive', '-Command', code], {
          input: JSON.stringify({ op: 'activate', inspect: true, ...options }),
          encoding: 'utf8',
          timeout: 20000,
        }),
      );
    const target = run({ value: 'Editor' });
    assert.equal(target.identity, 'fixed', JSON.stringify(target));
    assert.match(run({ value: 'Multiple' }).error, /unique/);
    assert.match(run({ value: 'Editor', target, inspect: false, expires: 1 }).error, /expired/);
    assert.match(
      run({
        value: 'Editor',
        target: { ...target, identity: 'changed' },
        inspect: false,
        expires: Date.now() + 60000,
      }).error,
      /changed/,
    );
  },
);
test('Explorer filtering is local, and observed labels can suggest commands without executing them', async () => {
  const item = plan('search this folder for invoices', 'gemini');
  assert.equal(item.scope, 'desktop');
  assert.equal(item.action.value, 'invoices');
  assert.equal(plan('enable Wrap text in this app').action.verb, 'check');
  assert.equal(plan('go to Home tab in this app').action.verb, 'select');
  const desktop = new Desktop();
  let calls = 0;
  desktop.invoke = async () => {
    calls++;
    return {
      verified: true,
      text: 'Controls',
      detail: 'field Search\nbutton Delete\ntab Home\nbutton Save and send',
    };
  };
  const result = await desktop.run(plan('what can you do here').action);
  assert.match(result.detail, /Focus field Search/);
  assert.match(result.detail, /Select tab Home/);
  assert.doesNotMatch(result.detail, /Click Delete|Click Save and send/);
  assert.equal(calls, 1);
});
