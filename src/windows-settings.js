'use strict';
const pages = require('./settings-pages');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const capabilities = {
  pages: 'Explore Windows settings',
  page: 'Open Windows settings',
  battery: 'Check battery',
  system: 'Check system resources',
  storage: 'Check storage',
  brightness: 'Check display brightness',
  setBrightness: 'Adjust brightness',
  network: 'Check network connectivity',
  devices: 'Find Bluetooth devices',
  outputs: 'List speakers',
  inputs: 'List microphones',
  wifi: 'List Wi-Fi networks',
  connect: 'Connect Bluetooth device',
  disconnect: 'Disconnect Bluetooth device',
  output: 'Switch playback',
  input: 'Switch microphone',
  join: 'Connect saved Wi-Fi',
  leave: 'Disconnect Wi-Fi',
  scan: 'Start Defender scan',
  status: 'Check scan status',
  security: 'Check Windows Security',
  signatures: 'Update Defender intelligence',
  updates: 'Check Windows Update',
  power: 'Check power plan',
  plan: 'Change power plan',
  toggle: 'Change Windows setting',
  guide: 'Review Windows settings',
};
const targets = new Set(['connect', 'disconnect', 'output', 'input', 'join', 'leave', 'plan']);
const writes = new Set([...targets, 'scan', 'signatures', 'setBrightness', 'toggle', 'updates']);
function parse(raw) {
  if (typeof raw !== 'string' || raw.length > 512 || /[\p{C}]/u.test(raw)) return null;
  if (/^show (?:my )?installed apps[.!?]?$/i.test(raw.trim())) return null;
  const swapped = (m) => m && [m[0], m[2], m[1]];
  const input = raw
    .trim()
    .replace(/^(?:hey )?jarvis[, ]+/i, '')
    .replace(/^(?:please |can you |could you |would you )+/i, '')
    .replace(/[.?!]+$/, '')
    .replace(/\s+/g, ' ');
  const q = input
    .toLowerCase()
    .replace(/^(?:turn|switch) (.+) (on|off)$/, '$1 $2')
    .replace(/\bwi[ -]fi\b/g, 'wifi')
    .replace(/\bwindows defender\b/g, 'defender');
  const make = (task, data = {}) => ({
    kind: 'desktop',
    op: 'setting',
    task,
    title: capabilities[task],
    ...data,
    ...(writes.has(task) ? { confirm: (data.title || capabilities[task]) + '?' } : {}),
  });
  let m;
  if (/^(?:list|show|explore) (?:all |supported )?windows settings$/.test(q)) return make('pages');
  if (
    /^(?:(?:check|show|what is|what's|tell me|how much) (?:my |the )?)?battery(?: level| percentage| status| life| is left| remaining| kitni hai| batao)?$/.test(
      q,
    )
  )
    return make('battery');
  if (
    /^(?:check|show|list|read) (?:my |the )?(?:system (?:performance|specs|specifications|usage|resources)|(?:cpu|ram|memory|disk) usage|pc specs)$/.test(
      q,
    )
  )
    return make('system');
  if (/^(?:check|show|list) (?:my |the )?(?:disk space|free space|storage|storage usage|drives)$/.test(q))
    return make('storage');
  if (/^(?:(?:check|show|what is) (?:the |my )?)?(?:screen )?brightness(?: level| kitni hai)?$/.test(q))
    return make('brightness');
  if (
    (m =
      /^(?:(?:set|change|adjust|turn) )?(?:the |my )?(?:display |screen )?brightness (?:to |at )?(\d{1,3})(?: ?%| percent)?(?: kar do| karo| rakho)?$/.exec(
        q,
      ))
  ) {
    const value = Number(m[1]);
    return value > 100
      ? make('guide', { page: 'display', hint: 'Choose a brightness between 0 and 100 percent.' })
      : make('setBrightness', { value, title: 'Set brightness to ' + value + '%' });
  }
  if (
    /^(?:show|check|get|list|discover|find|scan for) (?:my |available |nearby |paired |connected )?bluetooth devices$|^bluetooth devices dikhao$/.test(
      q,
    )
  )
    return make('devices');
  if (
    /^(show|list|find) (?:my |available )?(?:audio outputs|speakers|playback devices|audio devices|microphones|audio inputs)$/.test(
      q,
    )
  )
    return make(/inputs|microphones/.test(q) ? 'inputs' : 'outputs');
  if (
    /^(?:list|show|find|scan for) (?:available |nearby |saved )?wifi(?: networks)?$|^wifi networks dikhao$/.test(
      q,
    )
  )
    return make('wifi');
  if (
    /^(?:check|diagnose|troubleshoot|test) (?:my |the )?(?:internet|wifi|network)(?: connectivity| status| connection)?$/.test(
      q,
    )
  )
    return make('network');
  if (/^(?:disconnect (?:from )?wifi|wifi disconnect karo)$/.test(q)) return make('leave');
  const target = (task, name) => make(task, { name: name.trim().slice(0, 120) });
  if ((m = /^(?:connect|join|switch) (?:to )?(?:saved )?wifi(?: network)? (.+)$/.exec(q)))
    return target('join', m[1]);
  if (
    (m =
      /^(?:set|switch|change|use) (?:my |the |default )?(audio output|output|speaker|playback|audio input|input|microphone|mic) (?:to )?(.+)$/.exec(
        q,
      ))
  )
    return target(/input|mic/.test(m[1]) ? 'input' : 'output', m[2]);
  if (
    (m =
      /^(?:switch to|use) (.+) (?:as|for) (?:the |my |default )?(speaker|audio output|microphone|mic)$/.exec(
        q,
      ))
  )
    return target(/^mic/.test(m[2]) ? 'input' : 'output', m[1]);
  if (
    (m = /^(connect|reconnect|disconnect) (?:to |from )?(?:my |the )?(.+)$/.exec(q)) ||
    (m = swapped(/^(.+?) (?:ko |se )?(connect|disconnect) (?:kar do|karo)$/.exec(q)))
  ) {
    const name = m[2];
    if (
      !/\b(?:wifi|mcp|browser|api|network|vpn|github|server|discord|database|internet|agent)\b/.test(name) &&
      !/\b(?:and|then|aur|phir)\b/.test(name)
    )
      return target(
        m[1] === 'disconnect' ? 'disconnect' : 'connect',
        name
          .replace(/ (?:via|using|over|through|on) bluetooth$/, '')
          .replace(/^bluetooth /, '')
          .replace(/^(?:my |the )/, ''),
      );
  }
  if (
    /^(?:check|show|get) (?:my |the )?(?:windows security|defender|antivirus|virus protection)(?: status)?$/.test(
      q,
    )
  )
    return make('security');
  if (
    /^(?:(?:check|show|what is) (?:my |the )?)?(?:defender |security |virus )?scan (?:status|complete hua|ho gaya|progress)$|^is (?:the )?scan (?:done|finished|complete)$/.test(
      q,
    )
  )
    return make('status');
  if (
    /^(?:update|refresh) (?:defender|security intelligence|antivirus|virus definitions)(?: signatures| definitions)?$/.test(
      q,
    )
  )
    return make('signatures');
  if (/^(?:check|look) (?:for )?(?:pending |available )?windows updates?$/.test(q)) return make('updates');
  if (/^(?:check|show) (?:my |the )?(?:active )?power plan$/.test(q)) return make('power');
  if ((m = /^(?:set|switch|change) (?:the )?power plan to (.+)$/.exec(q))) return target('plan', m[1]);
  if (
    (m = /^(?:scan|run (?:a )?custom scan (?:of|on)) (?:my |the )?(.+)$/i.exec(input)) &&
    /^(?:downloads|documents|desktop|pictures|(?:downloads|documents|desktop|pictures) folder|[a-z]:\\.+)$/i.test(
      m[1],
    )
  ) {
    const file = m[1].replace(/^(downloads|documents|desktop|pictures) folder$/i, '$1');
    return make('scan', { mode: 'Custom', file, title: 'Scan ' + file });
  }
  if (
    /^(?:(?:start|perform|do|run) )?(?:a |the )?(?:(?:windows |microsoft )?(?:security|antivirus|virus|defender|malware) )?(?:(?:quick|full)(?: system| pc| virus| security)? )?scan(?: start kar do| start karo| karo| chalao| kar do| shuru karo)?$|^scan (?:my |the |this )?(?:computer|pc|system)(?: for (?:viruses|malware))?$/.test(
      q,
    )
  ) {
    const mode = /\bfull\b/.test(q) ? 'Full' : 'Quick';
    return make('scan', { mode, title: 'Start ' + mode.toLowerCase() + ' Defender scan' });
  }
  if (
    (m = /^(?:turn|switch) (on|off) (bluetooth|night light|battery saver|energy saver|wifi)$/.exec(q)) ||
    (m = swapped(
      /^(bluetooth|night light|battery saver|energy saver|wifi) (on|off)(?: karo| kar do)?$/.exec(q),
    ))
  ) {
    const feature = m[2];
    return make('toggle', { feature, enabled: m[1] === 'on', title: 'Turn ' + feature + ' ' + m[1] });
  }
  if (/^(pair|add) (?:a |new |my )*(?:bluetooth )?(?:speaker|headphones|device)$/.test(q))
    return make('guide', {
      page: 'bluetooth',
      hint: 'Put the device in pairing mode. Choose Add device, then Bluetooth and confirm the device in Windows.',
    });
  if (/^(?:install windows updates|update windows|clean up (?:disk|storage))$/.test(q))
    return make('guide', {
      page: q.startsWith('clean') ? 'storagesense' : 'windowsupdate',
      hint: 'Review the available options in Windows before continuing.',
    });
  if (
    (m = /^(?:open|show|launch|go to|take me to|explain) (?:the )?(?:windows settings for )?(.+)$/.exec(q)) ||
    (m = /^(.+) kholo$/.exec(q))
  ) {
    const label = m[1].replace(/ settings?$/, '');
    if (
      !/ settings?$/.test(m[1]) &&
      /^(?:camera|downloads|pictures|documents|music|videos|clock|magnifier|keyboard|fonts|backup|clipboard|maps|time|date|devices|notifications|display|storage|battery|language)$/.test(
        label,
      )
    )
      return null;
    const page = pages.find((p) => p.names.includes(label));
    if (page) return make('page', { page: page.id, title: 'Open ' + label + ' settings' });
  }
  return null;
}
const key = (row) =>
  createHash('sha256')
    .update(JSON.stringify([row.id, row.name]))
    .digest('hex');
const normalize = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9\p{L}]+/gu, ' ')
    .trim();
function match(rows, a) {
  const query = normalize(a.name || '')
    .replace(/\b(speaker|headphones|headset|earbuds|bluetooth device)\b/g, '')
    .trim();
  const exact = rows.filter(
    (r) => normalize(r.name) === normalize(a.name || '') || normalize(r.name) === query,
  );
  const hits = exact.length
    ? exact
    : rows.filter((r) => !query || (' ' + normalize(r.name) + ' ').includes(' ' + query + ' '));
  if (a.deviceKey) {
    const selected = hits.find((r) => key(r) === a.deviceKey);
    if (!selected) throw Error('That device or profile changed. Choose it again.');
    return selected;
  }
  if (hits.length > 1) {
    if (hits.length > 12) throw Error('Please give a more specific device name.');
    throw require('./dialogue').question(
      'windowsTarget',
      'Which one should I use?',
      hits.map((r, i) => ({
        key: key(r),
        label: r.name + ' · ' + (r.connected ? 'connected · ' : '') + (i + 1),
      })),
    );
  }
  return hits[0];
}
async function prepare(desktop, a, signal) {
  if (!targets.has(a.task)) return a;
  const { rows = [] } = await desktop.invoke({ ...a, inspect: true }, signal);
  signal?.throwIfAborted();
  const row = match(rows, a);
  if (!row) {
    const pairing = a.task === 'connect';
    const page =
      {
        connect: 'bluetooth',
        disconnect: 'bluetooth',
        join: 'network-wifi',
        leave: 'network-wifi',
        plan: 'powersleep',
      }[a.task] || 'sound';
    return {
      ...a,
      task: 'guide',
      page,
      hint: pairing
        ? 'No paired match. Put your device in pairing mode. Select Add device in Bluetooth settings, confirm it and ask me to connect again.'
        : 'No matching available device or saved profile. Check Windows settings.',
      confirm: undefined,
    };
  }
  return {
    ...a,
    target: row,
    expires: Date.now() + 60000,
    confirm:
      a.title +
      ' · ' +
      row.name +
      (a.task === 'connect' ? ' and use it for playback if available' : '') +
      '?',
  };
}
const pageFor = (a) => pages.find((p) => p.id === a.page);
async function run(desktop, a, signal) {
  if (!Object.hasOwn(capabilities, a.task)) throw Error('Unknown Windows action.');
  if (a.task === 'pages')
    return {
      verified: true,
      private: true,
      text: 'Choose a page by saying “Open” followed by its name and “settings”.',
      detail: pages.map((p) => p.names[0] + (p.minBuild >= 22000 ? ' · Windows 11' : '')).join('\n'),
    };
  if (targets.has(a.task) && (!a.target || !(Date.now() < a.expires)))
    throw Error('Device selection expired. Choose again.');
  if (['page', 'guide'].includes(a.task) && !pageFor(a)) throw Error('Unsupported settings page.');
  const result = await desktop.invoke({ ...a, minBuild: pageFor(a)?.minBuild }, signal);
  if (a.task === 'scan' && result.scanId) desktop.monitor?.track(result.scanId);
  signal?.throwIfAborted();
  if (result.uncertain || !result.verified)
    throw Object.assign(Error(result.text || 'Check the result in Windows.'), { uncertain: true });
  return { ...result, private: true, status: result.status || 'completed' };
}
class ScanMonitor {
  constructor(dir, read, allowed, notify, persist = () => true) {
    this.file = path.join(dir, 'scan-watch.json');
    this.read = read;
    this.allowed = allowed;
    this.notify = notify;
    this.persist = persist;
    try {
      const { id, since } = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (persist() && /^[a-f0-9-]{36}$/i.test(id) && Number.isFinite(since)) this.track(id, since);
    } catch {}
  }
  track(id, since = Date.now()) {
    this.id = id;
    this.since = since;
    if (this.persist())
      try {
        fs.writeFileSync(this.file, JSON.stringify({ id, since }));
      } catch {}
    clearInterval(this.timer);
    this.timer = setInterval(() => void this.poll(), 30000);
    this.timer.unref();
  }
  async poll() {
    if (!this.id || !this.allowed() || this.busy) return;
    this.busy = true;
    const id = this.id;
    try {
      const r = await this.read(id);
      if (!this.allowed() || id !== this.id) return;
      if (r.scanId === id && r.verified && ['completed', 'cancelled', 'failed'].includes(r.status)) {
        this.stop();
        this.notify({ title: 'Windows Security', text: r.text, private: true });
      } else if (Date.now() - this.since > 48 * 3600000) {
        this.stop();
        this.notify({ title: 'Windows Security', text: 'Scan outcome unavailable. Check Windows Security.' });
      }
    } catch {
    } finally {
      this.busy = false;
    }
  }
  stop() {
    clearInterval(this.timer);
    this.id = null;
    try {
      fs.unlinkSync(this.file);
    } catch {}
  }
}
module.exports = { parse, prepare, run, match, ScanMonitor, targets, capabilities };
