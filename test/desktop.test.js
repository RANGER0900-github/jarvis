'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { parseDesktop, Desktop } = require('../src/desktop');

test('Desktop launch names are an exact local allowlist', () => {
  for (const [phrase, id] of Object.entries({
    'open Calculator': 'calc',
    'Launch Notepad!': 'notepad',
    'Open Windows Settings': 'settings',
    'Jarvis, open Calculator, please.': 'calc',
    'show my downloads folder': 'downloads',
    'could you please open file explorer?': 'explorer',
    'start task manager': 'taskmgr',
    'open microphone settings': 'mic',
    'open Wi Fi settings': 'wifi',
  })) {
    const action = parseDesktop(phrase);
    assert.equal(action.kind, 'desktop');
    assert.equal(action.app, id);
    assert.equal(action.confirm, undefined);
  }
  for (const phrase of [
    'open cmd',
    'open explorer.exe',
    'open https://example.com',
    'open calc; whoami',
    'open Paint && echo hi',
    'open __proto__',
    'open launch.ps1',
    'start powershell',
    'delete my files',
    'close this window',
    'press enter',
    'paste',
    null,
  ]) {
    assert.equal(parseDesktop(phrase), null, phrase);
  }
});

test('Window commands, media, and reading use separate desktop actions', () => {
  for (const [command, op, mode] of [
    ['Please minimise this window.', 'window', 'minimize'],
    ['restore window', 'window', 'restore'],
    ['switch apps', 'switch'],
    ['scroll this window down', 'scroll'],
    ['show desktop', 'showDesktop'],
    ['pause music', 'media', 'pause'],
    ['resume', 'media', 'play'],
    ['next track', 'media', 'next'],
    ['previous song', 'media', 'previous'],
    ['read my screen', 'read'],
    ["what's on my screen?", 'read'],
    ['read this window aloud', 'read'],
  ]) {
    const action = parseDesktop(command);
    assert.equal(action.op, op, command);
    assert.equal(action.mode, mode, command);
  }
  assert.equal(parseDesktop('read my window').windowOnly, true);
  assert.equal(parseDesktop('scroll up').direction, 'up');
  for (const phrase of [
    'scroll page down',
    'play XYZ on YouTube',
    'read this page',
    'pause YouTube',
    'open browser',
  ]) {
    assert.equal(parseDesktop(phrase), null, phrase);
  }
});

test('Volume supports spoken numbers, enforces 0 to 100 and does not toggle mute', () => {
  for (const [number, expected] of [
    ['0%', 0],
    ['fifty six percent', 56],
    ['one hundred', 100],
    ['99 per cent', 99],
    ['thirteen', 13],
    ['forty-two percent', 42],
  ]) {
    const parsed = parseDesktop('set the volume to ' + number);
    assert.equal(parsed.mode, 'set');
    assert.equal(parsed.value, expected);
  }
  for (const invalid of ['101', '-10', '999%', 'one thousand', 'two three', 'forty ten']) {
    assert.equal(parseDesktop('set volume to ' + invalid), null);
  }
  assert.equal(parseDesktop('turn up the volume').mode, 'up');
  assert.equal(parseDesktop('lower volume').mode, 'down');
  assert.equal(parseDesktop('unmute').mode, 'unmute');
  assert.equal(parseDesktop('mute speakers').mode, 'mute');
  assert.equal(parseDesktop('check volume').mode, 'get');
});

test('Text is preserved literally in one line, including punctuation and Unicode', () => {
  const text = 'Zoë 🎶 café — おはよう {ENTER} $HOME "hello!"';
  const action = parseDesktop('please type ' + text);
  assert.equal(action.op, 'type');
  assert.equal(action.value, text);
  assert.ok(action.confirm.includes(text));
  assert.equal(parseDesktop('type in the morning, please!').value, 'in the morning, please!');
  for (const invalid of [
    'type a\nb',
    'type hello\rworld',
    'type a\tb',
    'type evil\u202e!',
    'type ' + 'x'.repeat(121),
  ]) {
    assert.equal(parseDesktop(invalid), null);
  }
});

test('Aborted requests cannot start a helper or surface a stale target', async () => {
  const desktop = new Desktop();
  const controller = new AbortController();
  let calls = 0;
  desktop.invoke = async () => {
    calls++;
    controller.abort();
    return { app: 'notepad', window: 1 };
  };
  const action = parseDesktop('click here');
  await assert.rejects(desktop.prepare(action, controller.signal), { name: 'AbortError' });
  await assert.rejects(desktop.prepare(action, controller.signal), { name: 'AbortError' });
  await assert.rejects(desktop.run(parseDesktop('open paint'), controller.signal), { name: 'AbortError' });
  assert.equal(calls, 1);
});

test('Confirmation binds type, click, and screenshot to their inspected target and expires', async () => {
  for (const phrase of ['type hello.', 'click Save', 'click here', 'take a screenshot']) {
    const desktop = new Desktop();
    const target = { app: 'notepad', window: 42, owner: 21, x: 8, y: 4, token: 'id' };
    const requests = [];
    desktop.invoke = async (request) => {
      requests.push(request);
      return request.inspect ? target : { text: 'done' };
    };
    const action = parseDesktop(phrase);
    assert.ok(action.confirm);
    await assert.rejects(desktop.run(action), /approve/i);
    assert.equal(requests.length, 0);
    const approved = await desktop.prepare(action);
    assert.equal(requests[0].inspect, true);
    assert.match(approved.confirm, /notepad/);
    await assert.rejects(desktop.run({ ...approved, expires: 1 }), /approve/i);
    assert.equal(requests.length, 1);
    assert.deepEqual(await desktop.run(approved), { text: 'done' });
    assert.deepEqual(requests[1].target, target);
    assert.ok(!requests[1].inspect);
  }
});

test('Spoken screen reading is bounded independently from its longer display', async () => {
  const desktop = new Desktop();
  desktop.invoke = async () => ({ text: 'Screen text', detail: 'A'.repeat(14000) });
  const result = await desktop.run(parseDesktop('read the screen'));
  assert.ok(result.text.length <= 1000);
  assert.ok(result.detail.length > 14000);
  assert.match(result.detail, /^Screen text/);
});

test('Desktop fails clearly outside Windows', { skip: process.platform === 'win32' }, async () => {
  await assert.rejects(new Desktop().run(parseDesktop('read my screen')), /Windows 10 or 11/);
});

const helper = fs.readFileSync(path.join(__dirname, '..', 'src', 'desktop.ps1'), 'utf8');
test('Helper fits CreateProcess limits with room for path, quoting and flags', () => {
  assert.ok(helper.replace(/"/g, '\\"').length < 30_000);
  assert.doesNotMatch(helper, /Invoke-Expression|ScriptBlock\]::Create|cmd\.exe|SendKeys/i);
});

// Optional cross-platform PowerShell check and default Windows check. Never touches
// the interactive desktop, opens an application, or changes the user's settings.
const powershell = process.env.JARVIS_TEST_PWSH || (process.platform === 'win32' ? 'powershell.exe' : '');
test('PowerShell parses the helper and compiles Win32 bindings', { skip: !powershell }, () => {
  const bindings = helper.match(/Add-Type -TypeDefinition @'[\s\S]*?\n'@/g);
  assert.equal(bindings.length, 2);
  const command =
    helper.slice(0, helper.indexOf('function Stop-Request')) +
    bindings.join('\n') +
    `
    $inputType = [Desk].GetNestedType('Input', [Reflection.BindingFlags]::NonPublic)
    $size = [Runtime.InteropServices.Marshal]::SizeOf([object][Activator]::CreateInstance($inputType))
    $expected = if ([IntPtr]::Size -eq 8) { 40 } else { 28 }
    if ($size -ne $expected) { throw 'Unexpected INPUT size' }
    $writer.WriteLine((ConvertTo-Json -InputObject $req -Compress))
  `;
  const request = { op: 'type', value: '¡Hola! ♥ "quotes" święta' };
  const run = (code, input) =>
    JSON.parse(
      execFileSync(powershell, ['-NoLogo', '-NonInteractive', '-NoProfile', '-Command', code], {
        input: JSON.stringify(input),
        encoding: 'utf8',
        timeout: 25000,
      }).trim(),
    );
  assert.deepEqual(run(command, request), request);
  assert.match(run(helper, { op: 'launch', app: 'unlisted' }).error, /launch list/);
  const simulated = helper.replace(
    "$failure = 'Windows could not complete that desktop action.'",
    `
    function Initialize-Desktop {
      Add-Type -TypeDefinition 'public static class Desk { public static int GetForegroundWindow() { return 42; } }'
    }
    function Get-Target { return @{window=42; token='newControl'} }
    $failure = 'Unexpected failure'
  `,
  );
  const previous = { op: 'click', expires: Date.now() + 60_000, target: { window: 42, token: 'oldControl' } };
  assert.match(run(simulated, previous).error, /target changed/);
  const expired = { op: 'type', expires: 1, target: { window: 42, token: 'newControl' } };
  assert.match(run(simulated, expired).error, /expired/);
});

test(
  'Windows speech helper parses, reads the JSON from stdin and emits a caption per phrase',
  { skip: !powershell },
  () => {
    const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'speech.ps1'), 'utf8');
    // Exercise the same PowerShell control flow without installing a voice on CI.
    const dryRun = code
      .replace(
        'Add-Type -AssemblyName System.Speech',
        `
    Add-Type -TypeDefinition @'
    public class DemoSpeaker : System.IDisposable {
      public int Rate { get; set; }
      public bool Enabled = true;
      public DemoSpeaker VoiceInfo { get { return this; } }
      public string Name = "Demo Voice";
      public System.Globalization.CultureInfo Culture = new System.Globalization.CultureInfo("en-US");
      public DemoSpeaker[] GetInstalledVoices(){ return new[] { this }; }
      public void SelectVoice(string voice){ if (voice != Name) throw new System.Exception("Unexpected voice"); }
      public void SetOutputToDefaultAudioDevice(){}
      public void Speak(string phrase){ if (string.IsNullOrEmpty(phrase)) throw new System.Exception("Blank phrase"); }
      public void Dispose(){}
    }
'@`,
      )
      .replace('[System.Speech.Synthesis.SpeechSynthesizer]::new()', '[DemoSpeaker]::new()');
    const run = (input) =>
      execFileSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', dryRun], {
        input: JSON.stringify(input),
        encoding: 'utf8',
        timeout: 20000,
      }).trim();
    assert.deepEqual(JSON.parse(run({ list: true })), ['Demo Voice']);
    assert.deepEqual(
      run({ voice: 'unknown', rate: 1.25, phrases: ['One line.', 'My <tag> is text.'] }).split(/\r?\n/),
      ['0', '1'],
    );
  },
);
