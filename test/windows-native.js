'use strict';
// Isolated Actions runner only. The fixture owns its own disposable WinForms window.
if (process.platform !== 'win32' || process.env.GITHUB_ACTIONS !== 'true')
  throw Error('Use an isolated Windows runner.');
const { execFileSync, spawn } = require('node:child_process');
const { mkdtempSync, rmSync, readFileSync, existsSync } = require('node:fs'),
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
 [System.Runtime.InteropServices.DllImport("user32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
 static extern IntPtr CreateWindowEx(int ex,string cls,string title,int style,int x,int y,int w,int h,IntPtr parent,IntPtr id,IntPtr instance,IntPtr param);
 [System.Runtime.InteropServices.DllImport("user32.dll")] static extern IntPtr SetFocus(IntPtr handle);
 [STAThread] public static void Main(){
  var f = new Form {Text="Jarvis test window", Width=420, Height=220, TopMost=true};
  f.Controls.Add(new TextBox{AccessibleName="Subject",Text="Private test data",Width=200,Left=20,Top=10});
  // Use a real Win32 automatic checkbox inside a WinForms host.
  f.Controls.Add(new TextBox{AccessibleName="Password",UseSystemPasswordChar=true,Left=20,Top=110});
  f.Shown += delegate { var box=CreateWindowEx(0,"BUTTON","Wrap text",0x50010003,20,68,160,32,f.Handle,(IntPtr)102,IntPtr.Zero,IntPtr.Zero);
  f.Activate(); SetFocus(box); System.IO.File.WriteAllText(Application.ExecutablePath+".hwnd", f.Handle.ToInt64().ToString()); };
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
    const file = fixture + '.hwnd';
    for (let i = 0; !existsSync(file) && i < 100; i++) await delay(100);
    await delay(500);
    const handle = Number(readFileSync(file, 'utf8'));
    assert.ok(Number.isSafeInteger(handle) && handle > 0);
    const raw = readFileSync(require.resolve('../src/windows-apps.ps1'), 'utf8');
    const probe =
      raw.slice(0, raw.indexOf('function Binding')) +
      `
    Initialize-Apps
    $h=[IntPtr]${handle}
    $el=[Windows.Automation.AutomationElement]::FromHandle($h)
    $controls=$el.FindAll([Windows.Automation.TreeScope]::Descendants,[Windows.Automation.Condition]::TrueCondition)
    $meta=@(for($n=0;$n -lt $controls.Count;$n++){
      $current=$controls[$n].Current
      [string]$current.ControlType.Id+' enabled='+$current.IsEnabled+' offscreen='+$current.IsOffscreen+' password='+$current.IsPassword+' labelLength='+$current.Name.Length
    })
    $writer.WriteLine((ConvertTo-Json -Compress -InputObject @{meta=$meta;name=$el.Current.Name;offscreen=$el.Current.IsOffscreen;foreground=([AppDesk]::GetForegroundWindow() -eq $h);interactive=[Environment]::UserInteractive;childCount=$el.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition).Count}))
    `;
    const execute = (script, request) =>
      JSON.parse(
        execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', script], {
          encoding: 'utf8',
          input: JSON.stringify(request),
          timeout: 22000,
        }),
      );
    const state = execute(probe, {});
    console.log('WinForms target', state);
    assert.equal(state.name, 'Jarvis test window');
    assert.ok(state.childCount > 0);
    if (!state.foreground) {
      // Service sessions have no interactive foreground. Bind this test alone to our fixture HWND.
      console.log(
        'No foreground in this session. Test UIA directly on the fixture, excluding switch and keyboard focus.',
      );
      const bound = raw.replaceAll('[AppDesk]::GetForegroundWindow()', `[IntPtr]${handle}`);
      desktop.invoke = async (request) => {
        const result = execute(bound, request);
        if (result.error) throw Error(result.error);
        return result;
      };
    }
    const run = async (q) => {
      console.log('Checking', q);
      const action = plan(q).action;
      return desktop.run(await desktop.prepare(action));
    };
    if (state.foreground) {
      const windows = await run('list open windows');
      assert.match(windows.detail, /Jarvis test window/);
    }
    const info = await run('list app controls');
    assert.match(info.detail, /Wrap text/);
    assert.doesNotMatch(info.detail, /Private test data|Password/);
    for (const q of [
      'check checkbox Wrap text',
      'check checkbox Wrap text',
      'uncheck checkbox Wrap text',
      ...(state.foreground && state.meta.some(s=>s.startsWith('50004 ')) ? ['focus field Subject'] : []),
    ])
      assert.equal((await run(q)).verified, true);
    await assert.rejects(run('focus field Password'));
    console.log('WinForms discovery, private field filtering and idempotent toggling verified.');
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
