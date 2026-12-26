'use strict';
// Isolated Actions runner only. The fixture owns its own disposable WinForms window.
if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true')
  throw Error('Use an isolated Windows runner.');
const { execFileSync, spawn } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs'),
  { tmpdir } = require('node:os'),
  path = require('node:path');
const { Desktop } = require('../src/desktop'),
  { plan } = require('../src/router');
const assert = require('node:assert/strict');
const delay = require('node:timers/promises').setTimeout;
const dir = mkdtempSync(path.join(tmpdir(), 'jarvis-win-'));
const fixture = path.join(dir, 'JarvisFixture.exe');
const code = `
Add-Type -OutputAssembly $env:FIXTURE -OutputType WindowsApplication -ReferencedAssemblies System.Windows.Forms,System.Drawing -TypeDefinition @'
using System;
using System.Windows.Forms;
public class Host {
 [STAThread] public static void Main(){
  var f = new Form {Text="Jarvis test window", Width=420, Height=220, TopMost=true};
  f.Controls.Add(new TextBox{AccessibleName="Subject",Text="Private test data",Width=200,Left=20,Top=10});
  f.Controls.Add(new CheckBox{AccessibleName="Wrap text",Text="Wrap text",Width=180,Left=20,Top=70});
  f.Controls.Add(new TextBox{AccessibleName="Password",UseSystemPasswordChar=true,Left=20,Top=110});
  f.Shown += delegate { f.Activate(); };
  Application.Run(f);
 }
}
'@
`;
async function testNative() {
  let child;
  const desktop = new Desktop();
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', code], {
      env: { ...process.env, FIXTURE: fixture },
      timeout: 30000,
    });
    child = spawn(fixture, [], { stdio: 'ignore' });
    await delay(1700);
    const run = async (q) => {
      const action = plan(q).action;
      return desktop.run(await desktop.prepare(action));
    };
    const windows = await run('list open windows');
    assert.match(windows.detail, /Jarvis test window/);
    const info = await run('list app controls');
    assert.match(info.detail, /Wrap text/);
    assert.doesNotMatch(info.detail, /Private test data|Password/);
    for (const q of [
      'check checkbox Wrap text',
      'check checkbox Wrap text',
      'uncheck checkbox Wrap text',
      'focus field Subject',
    ])
      assert.equal((await run(q)).verified, true);
    await assert.rejects(run('focus field Password'));
    console.log('WinForms discovery, private field filtering, idempotent toggling and focus verified.');
  } finally {
    await desktop.dispose();
    if (child && child.exitCode === null) {
      child.kill();
      await delay(500);
    }
    rmSync(dir, { force: true, recursive: true, maxRetries: 5 });
  }
}
testNative().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
