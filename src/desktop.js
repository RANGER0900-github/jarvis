'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const apps = require('./windows-apps');
// Fixed system shortcuts take precedence over registered display names.
const APPS = [
  ['notepad', 'Notepad', ['note pad']],
  ['calc', 'Calculator', ['calc']],
  ['paint', 'Paint', ['microsoft paint', 'ms paint']],
  ['explorer', 'File Explorer', ['explorer', 'windows explorer', 'my computer', 'this pc']],
  ['downloads', 'Downloads'],
  ['documents', 'Documents'],
  ['pictures', 'Pictures'],
  ['videos', 'Videos'],
  ['music', 'Music folder'],
  ['desktop', 'Desktop folder'],
  ['taskmgr', 'Task Manager'],
  ['snip', 'Snipping Tool'],
  ['magnify', 'Magnifier'],
  ['settings', 'Windows Settings', ['system settings', 'settings']],
  ['display', 'Display settings'],
  ['sound', 'Sound settings', ['audio settings']],
  ['bluetooth', 'Bluetooth settings'],
  ['wifi', 'Wi-Fi settings', ['wifi settings', 'wi fi settings']],
  ['mic', 'Microphone settings', ['microphone privacy settings']],
  ['camera', 'Camera'],
  ['clock', 'Clock', ['windows clock', 'alarms and clock']],
];
const appsByName = new Map();
for (const [id, label, aliases = []] of APPS) {
  for (const name of [label.toLowerCase(), ...aliases]) appsByName.set(name, { id, label });
  if (['downloads', 'pictures', 'documents', 'videos'].includes(id))
    appsByName.set(id + ' folder', { id, label });
}

const small =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function percentage(value) {
  if (/^\d{1,3}$/.test(value)) return +value <= 100 ? +value : null;
  if (/^(?:one |a )?hundred$/.test(value)) return 100;
  const [first, next, extra] = value.split(/[ -]/);
  if (extra) return null;
  if (small.includes(first) && !next) return small.indexOf(first);
  const ten = tens.indexOf(first);
  const unit = next ? small.indexOf(next) : 0;
  return ten > 0 && unit >= 0 && unit < 10 ? ten * 10 + unit : null;
}

function action(op, title, options) {
  return { kind: 'desktop', op, title, ...options };
}

// UIA and SendInput require printable, single-line Unicode. Never translate
// strings like "{ENTER}" to keys, permit control characters, or submit text.
function plainText(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 120 &&
    !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(value)
  );
}

function parseDesktop(text) {
  if (typeof text !== 'string') return null;
  const request = text
    .trim()
    .replace(/^(?:hey\s+)?jarvis[,\s]+/i, '')
    .replace(/^(?:please\s+)?(?:(?:could|can|would) you\s+)?(?:please\s+)?/i, '');
  const named = request.match(/^(?:type|write|dictate) (?:in|into) notepad[:,]? (.+)$/i);
  if (named && !plainText(named[1])) return null;
  if (named && plainText(named[1]))
    return action('type', 'Type in Notepad', {
      expectedApp: 'notepad',
      value: named[1],
      confirm: 'Type in Notepad?',
    });
  const typed = request.match(/^(?:type|dictate) (.+)$/i);
  if (typed) {
    if (!plainText(typed[1])) return null;
    return action('type', 'Type text', {
      value: typed[1],
      confirm: `Type “${typed[1]}” in the current field?`,
    });
  }
  const phrase = request
    .replace(/[.?!]+$/, '')
    .replace(/[, ]+please$/i, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .trim();
  let m;
  if ((m = phrase.match(/^(?:start|launch|open|show)(?: up)? (?:(?:the|my) )?(.+)$/))) {
    const app = appsByName.get(m[1]);
    if (app) return action('launch', 'Open ' + app.label, { app: app.id });
  }
  const setting = require('./windows-settings').parse(request);
  if (setting) return setting;
  if (
    /^(?:read(?: out| aloud)? (?:the |my |this )?screen(?: aloud| to me)?|what(?:'s| is) on (?:the |my |this )?screen|read what(?:'s| is) on (?:the |my )?screen)$/.test(
      phrase,
    )
  ) {
    return action('read', 'Read screen');
  }
  if (/^read(?: aloud)? (?:the |my |this )?(?:active |current )?window(?: aloud| to me)?$/.test(phrase)) {
    return action('read', 'Read window', { windowOnly: true });
  }
  if (/^(?:(?:take|save|capture) (?:a )?)?screen ?shot$/.test(phrase)) {
    return action('screenshot', 'Save screenshot', {
      confirm: 'Save a screenshot of the active display to your Pictures folder?',
    });
  }
  if ((m = phrase.match(/^(?:left )?click(?: (.+))?$/))) {
    const value = !m[1] || /^(?:here|there|the mouse|at (?:the )?(?:cursor|pointer))$/.test(m[1]) ? '' : m[1];
    if (value && !plainText(value)) return null;
    return action('click', 'Click control', {
      value,
      confirm: value ? `Click “${value}”?` : 'Click at the pointer?',
    });
  }
  if ((m = phrase.match(/^scroll (?:(?:the |this )?(?:window|screen) )?(down|up)$/))) {
    return action('scroll', 'Scroll ' + m[1], { direction: m[1] });
  }
  if ((m = phrase.match(/^(minimi[sz]e|maximi[sz]e|restore)(?: (?:the |this |current |active )?window)?$/))) {
    const mode = m[1].replace('ise', 'ize');
    return action('window', mode[0].toUpperCase() + mode.slice(1) + ' window', { mode });
  }
  if (
    /^(?:switch (?:apps|windows|applications)|switch (?:to )?(?:the )?(?:last|previous) (?:window|app)|alt tab)$/.test(
      phrase,
    )
  ) {
    return action('switch', 'Switch windows');
  }
  if (/^(?:show|toggle) (?:the |my )?desktop$/.test(phrase)) return action('showDesktop', 'Show desktop');
  if (
    (m = phrase.match(
      /^(?:set |change |turn )?(?:the |system )?volume (?:to |at )?([a-z0-9 -]+?)(?: ?%| percent| per cent)?$/,
    ))
  ) {
    const value = percentage(m[1]);
    if (value !== null) return action('volume', 'Set volume', { mode: 'set', value });
  }
  if (
    /^(?:volume up|turn (?:the )?volume up|(?:turn up|raise|increase) (?:the )?volume|louder)$/.test(phrase)
  ) {
    return action('volume', 'Raise volume', { mode: 'up' });
  }
  if (
    /^(?:volume down|turn (?:the )?volume down|(?:turn down|lower|decrease|reduce) (?:the )?volume|quieter)$/.test(
      phrase,
    )
  ) {
    return action('volume', 'Lower volume', { mode: 'down' });
  }
  if ((m = phrase.match(/^(mute|unmute)(?: (?:the )?(?:sound|audio|speakers|volume|computer))?$/))) {
    return action('volume', m[1] === 'mute' ? 'Mute sound' : 'Unmute sound', { mode: m[1] });
  }
  if (/^(?:what(?:'s| is) (?:the |my )?(?:system )?volume|check (?:the )?volume)$/.test(phrase)) {
    return action('volume', 'Check volume', { mode: 'get' });
  }
  if ((m = phrase.match(/^(pause|resume|play)(?: (?:the )?(?:music|media|playback))?$/))) {
    return action('media', m[1] === 'pause' ? 'Pause media' : 'Resume media', {
      mode: m[1] === 'pause' ? 'pause' : 'play',
    });
  }
  if ((m = phrase.match(/^(?:go to (?:the )?)?(next|previous|skip) (?:song|track)$/))) {
    return action('media', m[1] === 'previous' ? 'Previous track' : 'Next track', {
      mode: m[1] === 'previous' ? 'previous' : 'next',
    });
  }
  return apps.parse(request);
}

const needsTarget = new Set([...apps.changing, 'type', 'click', 'screenshot']);
class Desktop {
  constructor({ scriptPath = path.join(__dirname, 'desktop.ps1') } = {}) {
    this.scriptPath = scriptPath;

    this.inFlight = new Set();
  }

  get nativeVerification() {
    return process.platform === 'win32' && this.invoke === Desktop.prototype.invoke;
  }
  async prepare(action, signal) {
    signal?.throwIfAborted();
    if (action.op === 'setting') return require('./windows-settings').prepare(this, action, signal);
    if (!needsTarget.has(action.op)) return action;
    if (!action.confirm) throw new Error('This action needs your approval.');
    const target = await this.invoke({ ...action, inspect: true }, signal);
    signal?.throwIfAborted();
    if (apps.changing.has(action.op))
      return {
        ...action,
        target,
        expires: Date.now() + 60000,
        confirm:
          action.op === 'control'
            ? action.title + ' in ' + target.app + '?'
            : (action.op === 'activate' ? 'Open ' : 'Switch to ') + target.app + '?',
      };
    const location =
      action.op === 'type'
        ? `Type “${action.value}” in ${target.app}?`
        : action.op === 'screenshot'
          ? `Save the display containing ${target.app} to Pictures?`
          : `Click ${action.value ? '“' + action.value + '”' : 'at (' + target.x + ', ' + target.y + ')'} in ${target.app}?`;
    return { ...action, target, confirm: location, expires: Date.now() + 60_000 };
  }

  async run(action, signal) {
    signal?.throwIfAborted();
    if (action.op === 'launch') {
      const page = {
        bluetooth: 'bluetooth',
        sound: 'sound',
        display: 'display',
        mic: 'privacy-microphone',
        wifi: 'network-wifi',
      }[action.app];
      if (page) return require('./windows-settings').run(this, { op: 'setting', task: 'page', page }, signal);
    }
    if (action.op === 'setting') return require('./windows-settings').run(this, action, signal);
    if (needsTarget.has(action.op) && (!action.target || !(Date.now() < action.expires))) {
      throw new Error('Select the target again and approve the request.');
    }
    if (action.op === 'type' && !plainText(action.value))
      throw new Error('Use one line of up to 120 characters.');
    const result = await this.invoke(action, signal);
    signal?.throwIfAborted();
    if (result.uncertain || result.verified === false)
      throw Object.assign(Error(result.text + ' I could not verify the outcome.'), { uncertain: true });
    if (action.op === 'inspectApp') return apps.guide(result);
    if (action.op === 'read') {
      const excerpt = result.detail.slice(0, 16_000);
      const speech = excerpt.length > 950 ? excerpt.slice(0, 950) + '…' : excerpt;
      return { ...result, text: speech, detail: result.text + '\n\n' + excerpt };
    }
    return result;
  }

  invoke(request, signal) {
    if (process.platform !== 'win32') throw new Error('Desktop control requires Windows 10 or 11.');
    // The command is fixed application code. The entire request, including any
    // dictated text, travels as JSON through stdin and never enters -Command.
    const useApps =
      apps.native.has(request.op) ||
      (request.op === 'launch' &&
        ['downloads', 'documents', 'desktop', 'music', 'videos', 'pictures'].includes(request.app));
    const script =
      request.op === 'observe'
        ? observationScript()
        : fs.readFileSync(
            request.op === 'setting'
              ? path.join(__dirname, 'windows-settings.ps1')
              : useApps
                ? path.join(__dirname, 'windows-apps.ps1')
                : this.scriptPath,
            'utf8',
          );
    const system = path.join(process.env.SystemRoot, 'System32');
    const executable = path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    return new Promise((resolve, reject) => {
      const child = execFile(
        executable,
        ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-Command', script],
        {
          cwd: system,
          windowsHide: true,
          timeout: request.op === 'setting' ? 45000 : 22_000,
          encoding: 'utf8',
          maxBuffer: 256 * 1024,
          signal,
        },
        (err, stdout) => {
          this.inFlight.delete(child);
          if (signal?.aborted) return reject(signal.reason);
          if (err)
            return reject(
              new Error(
                err.killed
                  ? 'Windows took too long to respond.'
                  : 'Windows could not run the desktop helper.',
              ),
            );
          try {
            const result = JSON.parse(stdout.trim());
            if (result.error) reject(new Error(result.error));
            else resolve(result);
          } catch {
            reject(new Error('Windows returned an unreadable desktop result.'));
          }
        },
      );
      this.inFlight.add(child);
      child.stdin.on('error', () => {}); // The completion callback reports process startup/exit errors.
      child.stdin.end(JSON.stringify(request), 'utf8');
    });
  }

  async dispose() {
    clearInterval(this.monitor?.timer);
    for (const child of this.inFlight) child.kill();
  }
}

function observationScript() {
  const raw = fs.readFileSync(path.join(__dirname, 'desktop.ps1'), 'utf8');
  const section = (a, b) => raw.slice(raw.indexOf('function ' + a), raw.indexOf('function ' + b));
  return (
    section('Get-WinResult', 'Send-Media') +
    section('Get-OcrText', 'Read-Display') +
    fs.readFileSync(path.join(__dirname, 'observe.ps1'), 'utf8')
  );
}
module.exports = { parseDesktop, Desktop, percentage, observationScript };
