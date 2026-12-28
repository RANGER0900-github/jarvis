'use strict';
const $ = (id) => document.getElementById(id);
const call = window.jarvis.call;
const safe = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const icon = (name) => '<svg aria-hidden="true"><use href="icons.svg#' + name + '"/></svg>';
const systemMotion = !matchMedia('(prefers-reduced-motion: reduce)').matches;
const panels = ['home', 'commands', 'settings', 'activity', 'connect', 'workspace', 'setup'];
const orb = new Orb($('orb')),
  intro = new Orb($('intro'));
let snapshot,
  page,
  toastTimer,
  editing,
  view = {},
  lastBadge,
  configRevision = 0;
const msg = (text) => {
  clearTimeout(toastTimer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4100);
};
const options = {
  mic: [
    'Mic',
    'Wake on “Jarvis”',
    'Listen on this PC, even in the background. Nearby voices and media can also trigger commands.',
  ],
  browser: [
    'Globe',
    'Browser control',
    'Control pages and forms in Jarvis Chrome or Edge. Say “Pair browser” to share a personal tab for 15 minutes.',
  ],
  desktop: [
    'Monitor',
    'Windows control',
    'Inspect Windows apps and control visible fields. Ask first reviews registered launches, switching, control changes, typing, clicks and screenshots.',
  ],
  verifyVision: [
    'Monitor',
    'Optional Settings image verification',
    'When local checks fail, allow a cropped Settings heading to be reviewed by your selected cloud model. Requires Windows control and cloud access. Private mode stays local.',
  ],
  miniPanel: [
    'PanelTop',
    'Compact panel',
    'Keep Jarvis at the top of the screen when you close or minimize the dashboard. Click the arrow to reopen it.',
  ],
  startup: ['Power', 'Start with Windows', 'Run in the system tray when you sign in.'],
  speaks: ['Volume2', 'Spoken replies', 'Read answers aloud and follow the captions.'],
  cloudVoice: [
    'Headphones',
    'Gemini speech',
    'Send eligible replies to Google for speech. Private local readings use Windows.',
  ],
  autoRemember: [
    'BrainCircuit',
    'Learn preferences and decisions',
    'With memory enabled, save clear statements and suggest uncertain ones.',
  ],
  shareMemory: [
    'Cloud',
    'Share memory with connected chat APIs',
    'Include relevant memories and summaries with remote chat requests. Local-only records stay here.',
  ],
  summaries: [
    'History',
    'Remember chat summaries',
    'Save recent exchanges and compact summaries independently of saved facts.',
  ],
  useMemory: [
    'BrainCircuit',
    'Use memory for answers',
    'Recall saved facts in answers. Global facts and preferences apply across projects.',
  ],
  conversation: [
    'Mic',
    'Follow-up listening',
    'After a spoken command, listen again for about 8 seconds. Nearby voices can control playback. Other actions may need a click.',
  ],
  interrupt: [
    'AudioLines',
    'Interrupt by voice · Beta',
    'Say “Jarvis” and your correction during a reply. Recognition stays local. Use “Jarvis stop” for silence.',
  ],
  quietMedia: [
    'Headphones',
    'Quiet playback controls',
    'Show a visual confirmation instead of talking over a song.',
  ],
  concise: [
    'Volume2',
    'Short spoken answers',
    'Read the first few lines of longer answers. Keep the full text in Activity.',
  ],
  motion: ['Activity', 'Animated orb', 'React to your voice and animate the floating captions.'],
};
function option(id, value) {
  const [symbol, label, desc] = options[id];
  return (
    '<label class="option">' +
    icon(symbol) +
    '<span>' +
    label +
    '<small>' +
    desc +
    '</small></span><input type="checkbox" data-setting="' +
    id +
    '" role="switch" ' +
    (value ? 'checked' : '') +
    '></label>'
  );
}
const examples = [
  [
    'Headphones',
    'Hinglish',
    [
      'YouTube par Kesariya bajao aur volume 30 percent kar do',
      'Nahi, doosra wala bajao',
      'Das minute baad rok dena',
      'Kal subah nau baje meeting yaad dilana',
      'YouTube par gaana bajao',
      'YouTube par Arijit Singh ka gaana bajao',
      'Paanch minute ka timer lagao',
      'Meri screen padho',
      'Abhi kitne baje hain',
      'Google par weather search karo',
    ],
  ],
  [
    'Layers',
    'Projects and memory',
    [
      'Open workspace',
      'Create project Atlas',
      'Switch to project Default',
      'Remember globally my name is Sam',
      'Remember my preference use short answers',
      'Remember for this project we use TypeScript',
      'Write code in hello.py to print a welcome message',
      'Save the last answer as notes.md',
      'List project files',
    ],
  ],

  [
    'Globe',
    'Music and web',
    [
      'Play Yellow by Coldplay on YouTube',
      'Pause YouTube',
      'Play the second result',
      'Loop the song',
      'Play Yellow on YouTube and set volume to 30 percent',
      'Pause it in ten minutes',
      'Cancel sleep timer',
      'Set video speed to one point five',
      'Skip ahead thirty seconds',
      'Turn captions on',
      'Set video volume to forty percent',
      'Open YouTube Music',
      'Search for coffee on Google Maps',
      'Search Wikipedia for neural networks',
      'Find images of the northern lights',
      'Open example dot com',
    ],
  ],
  [
    'PanelTop',
    'Jarvis browser',
    [
      'Open Chrome',
      'Open Edge',
      'Inspect page',
      'Fill field City with Delhi',
      'Choose Canada from Country',
      'Click button Search',
      'Read page outline',
      'Read selected text',
      'Duplicate this tab',
      'Reopen closed tab',
      'Pair browser',
      'On shared tab, inspect page',
      'Stop sharing tab',
      'New tab',
      'List tabs',
      'Switch to tab two',
      'Switch to the YouTube tab',
      'Go back',
      'Refresh page',
      'Read this page',
      'List links',
      'Open link number two',
      'Find Saturn on this page',
      'Scroll the page down',
      'Close this tab',
    ],
  ],
  [
    'Monitor',
    'Windows',
    [
      'Read my screen',
      'Read this window',
      'Show installed apps',
      'List Windows settings',
      'Show paired Bluetooth devices',
      'Connect to JBL speaker via Bluetooth',
      'List speakers',
      'Check battery',
      'Set brightness to 60 percent',
      'Run a Windows Security scan',
      'Check scan status',
      'Check for Windows updates',
      'Explain night light',
      'Open Notepad then type Hello from Jarvis',
      'Open Downloads then list folder contents',
      'List open windows',
      'Switch to Notepad',
      'List app controls',
      'Focus field Search',
      'Select tab Home',
      'Open Notepad',
      'Open Downloads',
      'Switch windows',
      'Set volume to 40 percent',
      'Scroll down',
      'Click Save',
      'Type Hello world',
      'Take a screenshot',
      'Show desktop',
    ],
  ],
  [
    'Timer',
    'Everyday tasks',
    [
      'Set a timer for five minutes',
      'How much time is left on my timer',
      'Remind me tomorrow at 8 AM to call Sam',
      'Wake me up at 7:30 AM',
      'Take a note buy milk',
      'Show my notes',
      'Cancel last timer',
      'What is 15 percent of 220',
      'Convert five miles to kilometers',
      'What time is it in Tokyo',
      'Flip a coin',
    ],
  ],
  [
    'BrainCircuit',
    'With a connected model',
    [
      'Summarize this page',
      'Explain my screen',
      'Look at my screen and describe the chart',
      'Translate this window into Spanish',
      'Ask AI why the sky is blue',
      'Ask Codex how recursion works',
      'Ask Hermes to review the last answer',
      'Ask Ollama for a study plan',
      'Start a bedtime story about the moon',
      'New chat',
    ],
  ],
  [
    'Sparkles',
    'Workflows',
    ['Run routine Focus', 'Save that summary as research.md', 'Save that as a note', 'Show project files'],
  ],
  ['AudioLines', 'Jarvis', ['Open Jarvis', 'Open Jarvis settings', 'Stop listening', 'What can you do']],
];
function directory() {
  const q = $('filter').value.trim().toLowerCase();
  $('directory').innerHTML =
    examples
      .map(([symbol, name, items]) => {
        const found = items.filter((x) => (name + ' ' + x).toLowerCase().includes(q));
        return found.length
          ? '<div class="group">' +
              icon(symbol) +
              name +
              '</div>' +
              found
                .map(
                  (x) =>
                    '<button data-query="' + safe(x) + '">' + safe(x) + icon('ArrowUpRight') + '</button>',
                )
                .join('')
          : '';
      })
      .join('') || '<p class="group">No matches. Try “play”, “timer” or “window”.</p>';
}
function waves() {
  if (page !== 'home') return;
  const el = $('waves'),
    g = el.getContext('2d'),
    w = el.clientWidth,
    h = el.clientHeight;
  el.width = w * 2;
  el.height = h * 2;
  g.scale(2, 2);
  const ink = g.createLinearGradient(0, 0, w, 0);
  for (const [s, c] of [
    [0, '#5061ff00'],
    [0.17, '#5678fd'],
    [0.36, '#5ed2ff'],
    [0.47, '#6d81ff00'],
    [0.53, '#9788ff00'],
    [0.68, '#c988ff'],
    [0.84, '#8f64ff'],
    [1, '#8650ff00'],
  ])
    ink.addColorStop(s, c);
  g.strokeStyle = ink;
  for (let i = 0; i < 31; i++) {
    g.beginPath();
    g.lineWidth = i % 7 === 0 ? 0.82 : 0.5;
    g.globalAlpha = 0.13 + 0.05 * Math.sin(i * 0.5);
    const f = i / 30;
    for (let x = 0; x < w + 2; x += 3) {
      const u = x / w,
        y =
          h *
          (0.52 +
            0.066 * Math.sin(u * 17 + f * 2) +
            0.078 * Math.sin(25 * u - f - 2.7) * Math.sin(Math.PI * u) +
            0.086 * (f - 0.5) * Math.cos(u * 11));
      if (x) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  }
}
new ResizeObserver(waves).observe($('waves'));
function go(id) {
  if (!snapshot) return;
  if (!snapshot.prefs.setup) id = 'setup';
  if (!panels.includes(id)) return;
  page = id;
  $('switcher').hidden = true;
  document.querySelector('nav').hidden = page === 'setup';
  for (const section of panels) $(section).hidden = section !== page;
  document
    .querySelectorAll('nav button')
    .forEach((b) =>
      b.classList.toggle('active', b.dataset.page === id || (id === 'commands' && b.dataset.page === 'home')),
    );
  $(page).scrollTop = 0;
  if (page === 'workspace') void loadWorkspace();
  if (page === 'connect') editor(snapshot.geminiReady ? snapshot.prefs.provider : 'gemini');
  if (page === 'settings') {
    window.loadUsageLimits?.();
    preferences();
  }
  if (['home', 'settings', 'connect', 'activity'].includes(page)) window.refreshConversation?.();
  if (page === 'activity') activity();
  if (page === 'commands') directory();
  if (page === 'home') waves();
  if (page === 'setup') startSetup();
  if (page !== 'connect') $('editor').replaceChildren();
  display();
}
function status() {
  const { prefs, connections, microphone, micError } = snapshot;
  const label = {
    off: 'Microphone off',
    ready: 'Wake word on',
    error: 'Check microphone',
    loading: 'Starting voice…',
    listening: 'Listening',
  };
  $('permissions').lastElementChild.textContent =
    { ask: 'Ask first', custom: 'Custom', full: 'Full access' }[prefs.access] || 'Ask first';
  $('permissions').dataset.mode = prefs.access;
  $('close').title = prefs.setup
    ? prefs.miniPanel
      ? 'Close to compact panel'
      : 'Close to system tray'
    : 'Exit and resume setup later';
  $('status').className = ['ready', 'listening'].includes(microphone)
    ? 'online'
    : microphone === 'error'
      ? 'warn'
      : '';
  $('status').querySelector('span').textContent = label[microphone];
  for (const id of ['auto', 'routeToggle']) $(id).setAttribute('aria-pressed', String(!!prefs.auto));
  $('lang').textContent = prefs.language === 'hinglish' ? 'Hinglish' : 'English';
  $('lang').setAttribute('aria-pressed', String(prefs.language === 'hinglish'));
  $('query').placeholder =
    prefs.language === 'hinglish' ? 'Jarvis se kuch bhi poochiye…' : 'Ask Jarvis anything…';
  $('routeInfo').innerHTML = routeInfo();
  const commands =
    prefs.language === 'hinglish'
      ? ['YouTube par gaana bajao', 'Meri screen padho', 'Paanch minute ka timer lagao']
      : ['Play Yellow by Coldplay on YouTube', 'Read my screen', 'Set a timer for 5 minutes'];
  document.querySelectorAll('.shortcuts button').forEach((button, i) => (button.dataset.query = commands[i]));
  $('status').title = micError || 'Microphone settings';
  $('provider').querySelector('span').textContent = prefs.auto
    ? { fast: 'Fast', power: 'Power', local: 'Local', balanced: 'Balanced' }[prefs.routingMode] || 'Balanced'
    : connections.find((c) => c.id === prefs.provider).name;
  $('switcher').innerHTML =
    connections
      .filter((c) => c.configured || c.id === 'offline')
      .map(
        (c) =>
          '<button data-activate="' +
          c.id +
          '">' +
          safe(c.name) +
          (c.id === prefs.provider ? icon('Check') : '') +
          '</button>',
      )
      .join('') +
    '<button data-page="connect">Manage connections ' +
    icon('ArrowRight') +
    '</button>';
  $('sound').innerHTML = icon(prefs.speaks ? 'Volume2' : 'VolumeX');
  $('sound').title = prefs.speaks ? 'Mute spoken replies' : 'Enable spoken replies';
  document.body.classList.toggle('reduce', !prefs.motion || !systemMotion);
}
const busy = () => ['working', 'speaking', 'approval', 'listening'].includes(view.phase);
function talkButton() {
  const typed = Boolean($('query').value.trim());
  const label =
    busy() && !typed
      ? 'Stop'
      : typed
        ? 'Send'
        : snapshot.prefs.mic
          ? 'Start listening'
          : 'Microphone settings';
  $('talk').innerHTML = icon(busy() && !typed ? 'CircleStop' : typed ? 'ArrowUp' : 'Mic');
  $('talk').dataset.mode = typed ? 'send' : busy() ? 'stop' : 'listen';
  $('talk').title = label;
  $('talk').setAttribute('aria-label', label);
  $('art').title = busy() ? 'Stop' : 'Start listening';
}
function display() {
  const { prefs, microphone, micError, hotkey } = snapshot;
  const motion = prefs.motion && systemMotion;
  orb.update(view.phase, motion, page === 'home');
  intro.update('idle', motion, page === 'setup');
  if (page !== 'home') return;
  let title = prefs.language === 'hinglish' ? 'Kya kar sakta hoon?' : 'How can I help?',
    sub = '';
  $('heading').classList.toggle('long', view.phase !== 'idle');
  switch (view.phase) {
    case 'listening':
      title = view.follow ? (prefs.language === 'hinglish' ? 'Aur kuch?' : 'Anything else?') : 'Listening…';
      sub = safe(view.query) || 'What would you like me to do?';
      break;
    case 'working':
      title =
        (view.progress
          ? (view.progress.complete ?? view.progress.i + 1) + ' / ' + view.progress.total + ' · '
          : '') +
        view.title +
        '…';
      sub = safe(view.aside || view.query);
      break;
    case 'approval':
      title = 'Waiting for approval';
      sub = 'Review the request at the top of your screen.';
      break;
    case 'done':
    case 'speaking':
    case 'error':
      title = view.title;
      sub = '<button data-page="activity">' + safe((view.caption || view.text).slice(0, 145)) + '</button>';
      break;
    default:
      if (microphone === 'ready')
        sub =
          'Say <b>“Jarvis”</b> ' +
          (hotkey
            ? 'or press &nbsp;<kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Space</kbd>'
            : 'or tap the orb to start speaking');
      else if (microphone === 'loading') sub = 'Starting offline voice recognition…';
      else if (microphone === 'error') sub = '<button data-page="settings">' + safe(micError) + '</button>';
      else sub = 'Type a request or <button data-page="settings">enable voice activation</button>';
  }
  $('heading').textContent = title;
  $('sub').innerHTML = sub;
  talkButton();
}
function activity() {
  const date = (t) =>
    new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const { history, tasks } = snapshot;
  $('clear').disabled = !history.length;
  $('saved').innerHTML = tasks.length
    ? '<div class="group">Saved on this PC</div>' +
      [...tasks]
        .reverse()
        .map(
          (t) =>
            '<div class="entry"><div class="row"><h3>' +
            safe(t.title) +
            '</h3><small>' +
            date(t.dueAt || t.createdAt) +
            '</small></div><p>' +
            safe(t.text) +
            '</p></div>',
        )
        .join('')
    : '';
  $('recent').innerHTML =
    '<div class="group">Recent requests</div>' +
    (history
      .map(
        (item, i) =>
          '<div class="entry"><div class="row"><h3>' +
          safe(item.query || item.title) +
          '</h3><small>' +
          date(item.time) +
          '</small></div><p>' +
          safe(item.text) +
          '</p>' +
          (item.detail
            ? '<details><summary>Details</summary><pre>' + safe(item.detail) + '</pre></details>'
            : '') +
          '<button class="link" data-copy="' +
          i +
          '">' +
          icon('Copy') +
          ' Copy reply</button></div>',
      )
      .join('') ||
      '<div class="card"><p>No requests yet. Your most recent answers will appear here.</p></div>');
}
function preferences() {
  const { prefs, hotkey, voices, micError, badge } = snapshot;
  $('kbd').textContent = hotkey
    ? 'Press Ctrl + Shift + Space to listen or stop. Closing the window keeps Jarvis in the tray.'
    : 'Use the tray or microphone button to start listening. The global shortcut is unavailable.';
  if (snapshot.panelShortcut) $('kbd').textContent += ' Press Ctrl + Alt + Shift + ↓ to open the dashboard.';
  const group = (keys) =>
    '<div class="card options">' + keys.map((k) => option(k, prefs[k])).join('') + '</div>';
  const select = (key, label, values) =>
    '<label><span class="field-label">' +
    label +
    '</span><select data-setting="' +
    key +
    '">' +
    values
      .map(
        ([v, n]) =>
          '<option value="' +
          safe(v) +
          '" ' +
          (v === prefs[key] ? 'selected' : '') +
          '>' +
          safe(n) +
          '</option>',
      )
      .join('') +
    '</select></label>';
  $('preferences').innerHTML =
    voiceStudio(select) +
    group(['mic', 'speaks', 'conversation', 'interrupt', 'quietMedia', 'concise']) +
    '<div class="group">Auto mode</div><div class="card options strategy">' +
    select('routingMode', 'Routing strategy', [
      ['balanced', 'Balanced'],
      ['fast', 'Fast'],
      ['power', 'Power'],
      ['local', 'Local chat only'],
    ]) +
    '<p>' +
    safe(
      {
        balanced: 'Match the task, recent speed and availability.',
        fast: 'Use Gemini 3.1 Flash-Lite and Nemotron 3.5 Lightning for automatic chat on those services. Allow 30 seconds per service.',
        power: 'Favor reasoning models and allow up to two minutes per chat service.',
        local:
          'Use loopback chat servers and Windows speech. Browser commands can still open websites. Check how your local server handles data.',
      }[prefs.routingMode] || 'Choose how Auto selects a connection.',
    ) +
    '</p></div>' +
    (badge ? '<div class="notice">' + safe(badge) + '</div>' : '') +
    (micError
      ? '<div class="notice">' +
        safe(micError) +
        ' &nbsp; <button class="link" id="privacy">Microphone privacy</button> &nbsp; <button class="link" id="retry">Retry</button></div>'
      : '') +
    '<div class="inline">' +
    select('voice', 'Windows voice', [['', 'Default English voice'], ...voices.map((v) => [v, v])]) +
    select(
      'rate',
      'Speech speed',
      [0.75, 0.9, 1, 1.1, 1.25, 1.4].map((v) => [v, v + '×']),
    ) +
    '</div>' +
    '<div class="group">Permissions and appearance</div>' +
    group(['browser', 'desktop', 'verifyVision', 'startup', 'miniPanel', 'motion']);
}
function routeInfo() {
  const active = snapshot.connections.filter(
    (c) =>
      c.configured &&
      c.auto !== false &&
      (snapshot.prefs.routingMode !== 'local' ||
        (!c.agent && /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?:[:/]|$)/i.test(c.base))),
  );
  if (!snapshot.prefs.auto) return '';
  return (
    '<div class="routing"><strong>' +
    icon('Sparkles') +
    ' Auto · ' +
    safe(
      { fast: 'Fast', power: 'Power', local: 'Local chat only', balanced: 'Balanced' }[
        snapshot.prefs.routingMode
      ] || 'Balanced',
    ) +
    '</strong><p>Change strategy in Settings. Follow-up questions stay with the same provider when possible.</p><div class="routes">' +
    active
      .map(
        (c) =>
          '<button data-profile="' +
          c.id +
          '">' +
          safe(c.name) +
          (c.keyCount ? ' · ' + c.keyCount + ' key' + (c.keyCount === 1 ? '' : 's') : '') +
          (c.metrics.cooldown
            ? ' · wait ' + c.metrics.cooldown + 's'
            : c.metrics.calls
              ? ' · ' + c.metrics.calls + ' calls'
              : '') +
          '</button>',
      )
      .join('') +
    '</div></div>'
  );
}
function voiceStudio(select) {
  const { prefs: p, voiceOptions: v, geminiReady } = snapshot;
  const form = (key, label, items) =>
    select(
      key,
      label,
      items.map((i) => [i, i[0].toUpperCase() + i.slice(1)]),
    );
  const wave = Array.from({ length: 44 }, (_, i) => '<i></i>').join('');
  return (
    '<div class="card studio"><div class="row"><h3>' +
    icon('AudioLines') +
    'Voice studio</h3><button class="secondary" id="preview">' +
    icon(busy() ? 'CircleStop' : 'Play') +
    (busy() ? 'Stop' : 'Preview') +
    '</button></div>' +
    '<div class="inline">' +
    select('language', 'Language', [
      ['english', 'English · US'],
      ['hinglish', 'Hinglish · Roman captions'],
    ]) +
    (geminiReady
      ? select('cloudVoice', 'Speech engine', [
          [false, 'Windows · local'],
          [true, 'Gemini · cloud'],
        ])
      : '<button class="secondary connectGemini" data-page="connect">Connect Gemini for Charon</button>') +
    '</div>' +
    (geminiReady && p.cloudVoice
      ? '<div class="inline">' +
        form('speaker', p.language === 'hinglish' ? 'Hindi voice' : 'English voice', v.voices) +
        select('ttsModel', 'Model', [
          [v.engines[0], 'Flash-Lite · faster'],
          [v.engines[1], 'Flash · higher quality'],
        ]) +
        form('tone', 'Delivery', v.styles) +
        '</div>' +
        '<label class="field-label" for="direction">Extra direction</label><input id="direction" data-setting="direction" maxlength="200" class="field" value="' +
        safe(p.direction) +
        '" placeholder="A composed, warm voice with a little humor">' +
        '<div class="mix"><label for="mix">Room effect</label><input type="range" min="0" max="1" step="0.05" data-setting="effect" id="mix" value="' +
        p.effect +
        '"><output>' +
        Math.round(p.effect * 100) +
        '%</output></div>' +
        '<small>Reply text goes to Google for speech. The microphone stays local. Windows takes over if Gemini is unavailable.</small>'
      : '<p>Local recognition and captions work offline. Select Hinglish to speak Hindi and see Roman text.</p>') +
    '<div class="waveFoot"><div class="soundWave" aria-hidden="true">' +
    wave +
    '</div><small>' +
    safe(p.cloudVoice ? snapshot.cloudStatus || p.speaker + ' · Gemini TTS' : 'Windows voice') +
    '</small></div></div>'
  );
}
async function toggleAuto() {
  if (!snapshot.geminiReady) {
    go('connect');
    editor('gemini');
    msg('Save your Gemini key before enabling Auto.');
    return;
  }
  if (!snapshot.prefs.auto) {
    const names = snapshot.connections
      .filter((c) => (c.configured ? c.auto !== false : snapshot.detected[c.id]))
      .map((c) => c.name);
    if (!names.length) {
      msg('Include a connection in Auto first.');
      return;
    }
    if (
      snapshot.prefs.access !== 'full' &&
      !confirm(
        'Allow Auto to choose among ' +
          names.join(', ') +
          '? Unmatched requests may go to these services. External agents use their own permissions.',
      )
    )
      return;
  }
  await call('prefs', { auto: !snapshot.prefs.auto });
}
function profiles() {
  $('profiles').innerHTML = snapshot.connections
    .map(
      (c) =>
        '<button data-profile="' +
        c.id +
        '" class="' +
        (editing === c.id ? 'active' : '') +
        '">' +
        icon(
          c.agent
            ? 'Bot'
            : c.id === 'offline'
              ? 'Cpu'
              : ['ollama', 'lmstudio'].includes(c.id)
                ? 'Laptop'
                : 'Cloud',
        ) +
        safe(c.name) +
        (snapshot.prefs.provider === c.id ? icon('CircleCheck') : '') +
        '</button>',
    )
    .join('');
}
function editor(id) {
  editing = id;
  configRevision++;
  profiles();
  const c = snapshot.connections.find((p) => p.id === id);
  const active = id === snapshot.prefs.provider;
  const field = (key, label, value, placeholder = '', type = 'text', action = '') =>
    '<div class="row field-label"><label for="' +
    key +
    '">' +
    label +
    '</label>' +
    action +
    '</div><input class="field" id="' +
    key +
    '" type="' +
    type +
    '" autocomplete="off" spellcheck="false" value="' +
    safe(value) +
    '" placeholder="' +
    safe(placeholder) +
    '">';
  const link = (id, label) =>
    '<button type="button" class="link" id="' + id + '">' + icon('RefreshCw') + label + '</button>';
  let html =
    '<div class="row"><h3>' +
    safe(c.name) +
    '</h3><small>' +
    (active ? 'Selected' : c.configured ? 'Saved' : '') +
    '</small></div><p>' +
    safe(c.info || 'Chat using your own account and API key. Usage may be billed by your provider.') +
    '</p>';
  if (!snapshot.geminiReady && id !== 'offline' && id !== 'gemini' && !c.cli) {
    $('editor').innerHTML =
      html +
      '<p>Gemini is required for API connections. Add a Gemini key once for voice and chat, then return here.</p><button class="primary" data-profile="gemini">Set up Gemini</button>';
    return;
  }
  if (id === 'offline')
    html +=
      '<p>Built-in commands run on this PC. Browser searches still reach websites. You can turn off cloud speech in Settings.</p>' +
      (!active ? '<button class="primary" data-activate="offline">Use on-device mode</button>' : '');
  else {
    if (id !== 'custom')
      html +=
        '<button type="button" class="link" data-help-provider="' +
        id +
        '">' +
        (c.agent || ['ollama', 'lmstudio'].includes(id) ? 'Provider setup' : 'Create API key') +
        icon('ExternalLink') +
        '</button>';
    if (c.cli)
      html +=
        '<div class="row"><button class="link" id="detect">' +
        icon('Search') +
        'Find installed agent</button><small id="found"></small></div>';
    else {
      html +=
        field('base', 'API base URL', c.base, 'https://example.com/v1') +
        field(
          'key',
          (c.fixed ? 'API key · required' : 'API key') + (c.keyCount ? ' · ' + c.keyCount + ' saved' : ''),
          '',
          c.hasKey ? 'Saved securely · leave blank to keep' : 'Optional for local servers',
          'password',
          c.hasKey && !c.fixed
            ? '<label><input type="checkbox" id="removeKey"> Remove saved key</label>'
            : '',
        );
      html += '<div id="otherKeys"></div><button class="link" id="addKey">+ Add another key</button>';
      if (c.hasKey)
        html +=
          '<small class="smallHelp">Leave all fields blank to keep saved keys. Enter a complete new set to replace them.</small>';
      if (c.environment.length)
        html +=
          '<label class="check"><input type="checkbox" id="fromEnv">Use ' +
          safe(c.environment.join(', ')) +
          ' from this PC instead</label>';
      if (c.id === 'gemini' && !snapshot.geminiReady)
        html +=
          '<label class="check"><input type="checkbox" id="turnOnSpeech" checked>Use Charon for spoken replies. Eligible reply text goes to Google.</label>';
    }
    html +=
      field(
        'model',
        'Model ID',
        c.model,
        c.cli ? 'Use the agent’s default' : 'Enter a chat model ID',
        'text',
        !c.cli ? link('models', 'Sync models') : '',
      ) + '<div id="modelOptions"></div>';
    if (c.agent)
      html +=
        field(
          'session',
          'Session ID',
          c.session,
          'Leave blank for a new conversation',
          'text',
          link('threads', id === 'codex' ? 'Load recent threads' : 'Load recent sessions'),
        ) + '<div id="sessionOptions"></div>';
    html +=
      '<label class="check"><input type="checkbox" id="includeAuto" ' +
      (c.auto === false ? '' : 'checked') +
      '>Include in Auto mode</label>';
    if (c.configured && !c.agent) {
      html +=
        '<div class="row"><small>Saved model · one short API request</small><button class="link" id="checkModel">Test chat</button></div>';
    }
    if (c.metrics.calls)
      html +=
        '<small class="smallHelp">Last request · ' +
        safe(c.metrics.status) +
        ' · ' +
        c.metrics.duration +
        ' ms' +
        (c.metrics.cooldown ? ' · cooling down for ' + c.metrics.cooldown + ' seconds' : '') +
        (c.keyCount ? ' · key ' + c.metrics.slot : '') +
        '</small>';
    html +=
      '<p>' +
      (c.agent
        ? 'Ask first reviews each prompt. Agents have their own permissions. Resuming adds messages to the selected conversation.'
        : 'Chat uses bounded context and project summaries. Ask first reviews screen and page sharing. Windows protects saved keys.') +
      '</p>';
    html +=
      '<div class="notice" id="result" role="status"></div><div class="actions"><button class="primary" id="save">Save and use</button>' +
      (c.configured
        ? '<button class="secondary" id="reset">New chat</button><button class="link" id="forget">Disconnect</button>'
        : '') +
      '</div>';
  }
  $('editor').innerHTML = html;
  if (c.fixed && $('base')) $('base').readOnly = true;
  if (c.cli && snapshot.detected[id]) $('found').textContent = 'Found on this PC';
  if (page === 'connect' && $('editor').getBoundingClientRect().top < 40)
    $('editor').scrollIntoView({ block: 'start' });
}
function fields() {
  return {
    id: editing,
    base: $('base')?.value,
    model: $('model')?.value,
    key: [...document.querySelectorAll('#editor input[type=password]')].map((el) => el.value).join('\n'),
    importEnvironment: !!$('fromEnv')?.checked,
    auto: $('includeAuto')?.checked,
    cloudVoice: $('turnOnSpeech')?.checked,
    clear: $('removeKey')?.checked,
    session: $('session')?.value,
  };
}
async function connectionAction(button) {
  const revision = configRevision;
  const action = button.id;
  button.disabled = true;
  $('result').textContent = '';
  try {
    if (action === 'checkModel') {
      $('result').textContent = 'Checking your saved chat model…';
      const r = await call('checkModel', editing);
      if (configRevision === revision)
        $('result').textContent =
          (r.ok ? 'Correct response' : 'Reply received, unexpected answer') +
          ' · ' +
          (r.duration / 1000).toFixed(2) +
          ' s';
      return;
    }
    if (action === 'addKey') {
      const count = document.querySelectorAll('#editor input[type=password]').length;
      if (count >= 10) throw new Error('Up to 10 keys per connection.');
      const field = document.createElement('input');
      field.className = 'field';
      field.type = 'password';
      field.autocomplete = 'off';
      field.placeholder = 'API key ' + (count + 1);
      $('otherKeys').appendChild(field);
      field.focus();
      return;
    }
    if (action === 'detect') {
      const found = await call('detect');
      if (configRevision === revision)
        $('found').textContent = found[editing] ? 'Found on this PC' : 'Not found on PATH';
    } else if (action === 'models' || action === 'threads') {
      const choices = action === 'models',
        key = choices ? 'model' : 'session';
      $('result').textContent = choices ? 'Finding available models…' : 'Loading recent sessions…';
      const items = await call(choices ? 'list' : 'threads', fields());
      if (configRevision !== revision) return;
      $('result').textContent = '';
      if (!items.length) throw new Error('No recent threads found. Enter a session ID manually.');
      const pairs = choices ? items.map((v) => [v, v]) : items.map((t) => [t.id, t.title]);
      $(key + 'Options').innerHTML =
        '<select aria-label="Choose ' +
        key +
        '"><option value="">Choose from ' +
        pairs.length +
        ' available</option>' +
        pairs.map(([k, v]) => '<option value="' + safe(k) + '">' + safe(v) + '</option>').join('') +
        '</select>';
      $(key + 'Options').firstChild.onchange = (e) => {
        if (e.target.value) $(key).value = e.target.value;
      };
    } else {
      if (action === 'forget' && !confirm('Remove this connection and its saved key from Jarvis?')) return;
      await call(action === 'save' ? 'configure' : action, action === 'save' ? fields() : editing);
      if (configRevision !== revision) return;
      editor(editing);
      msg(
        action === 'save'
          ? 'Connection selected. Try a question in Assistant.'
          : action === 'forget'
            ? 'Connection removed.'
            : 'Ready for a new chat.',
      );
    }
  } catch (e) {
    if (configRevision === revision) $('result').textContent = e.message;
  } finally {
    button.disabled = false;
  }
}
function requestText(value) {
  go('home');
  $('query').value = value;
  $('query').focus();
  $('query').select();
  talkButton();
}
function startListening() {
  if (busy()) return call('cancel');
  if (!snapshot.prefs.mic || snapshot.microphone === 'error') return go('settings');
  return call('arm');
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b || b.id !== 'provider') $('switcher').hidden = true;
  if (!b) return;
  const { dataset: d, id } = b;
  try {
    if (id === 'auto' || id === 'routeToggle') return await toggleAuto();
    if (id === 'lang')
      return await call('prefs', {
        language: snapshot.prefs.language === 'hinglish' ? 'english' : 'hinglish',
      });
    if (id === 'preview') return await call(busy() ? 'cancel' : 'voicePreview');
    if (d.helpProvider) return await call('providerLink', d.helpProvider);
    if (d.page) return go(d.page);
    if (d.query) return requestText(d.query);
    if (d.profile) return editor(d.profile);
    if (d.activate) {
      await call('activate', d.activate);
      go('home');
      return;
    }
    if (d.copy) {
      await call('copy', Number(d.copy));
      msg('Reply copied.');
      return;
    }
    if (b.closest('#editor') && id) return await connectionAction(b);
    switch (id) {
      case 'min':
      case 'clear':
      case 'privacy':
      case 'quit':
        await call(id);
        break;
      case 'close':
        await call(snapshot.prefs.setup ? 'hide' : 'quit');
        break;
      case 'provider':
        $('switcher').hidden = !$('switcher').hidden;
        break;
      case 'art':
        await startListening();
        break;
      case 'sound':
        await call('prefs', { speaks: !snapshot.prefs.speaks });
        break;
      case 'status':
        go('settings');
        break;
      case 'retry':
        await call('prefs', { mic: true });
        break;
    }
  } catch (e) {
    msg(e.message);
  }
});
$('preferences').onchange = async (e) => {
  const key = e.target.dataset.setting;
  if (key)
    try {
      await call('prefs', {
        [key]:
          e.target.type === 'checkbox'
            ? e.target.checked
            : key === 'cloudVoice'
              ? e.target.value === 'true'
              : key === 'effect' || key === 'rate'
                ? Number(e.target.value)
                : e.target.value,
      });
    } catch (err) {
      msg(err.message);
    }
};
$('preferences').oninput = (e) => {
  if (e.target.id === 'mix')
    e.target.nextElementSibling.textContent = Math.round(+e.target.value * 100) + '%';
};
$('filter').oninput = directory;
$('query').oninput = talkButton;
$('ask').onsubmit = async (e) => {
  e.preventDefault();
  const prompt = $('query').value.trim() || (!$('attached').hidden ? 'Analyze this file' : '');
  if (!prompt) return startListening();
  $('query').value = '';
  talkButton();
  await (window.submitRevision?.(prompt) || call('request', prompt));
};
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
    $('switcher').hidden = true;
    if (busy()) call('cancel');
    else if (page !== 'home') go('home');
  }
});
window.jarvis.listen((key, data) => {
  if (key === 'sync') {
    const before = snapshot;
    snapshot = data;
    view = data.view;
    status();
    if (!page || before.prefs.setup !== data.prefs.setup) go('home');
    else {
      display();
      if (page === 'settings' && document.activeElement?.id !== 'direction') preferences();
      if (page === 'activity') activity();
      if (page === 'connect') {
        if (
          editing &&
          !document.activeElement?.closest('#editor') &&
          JSON.stringify(before.connections) !== JSON.stringify(data.connections)
        )
          editor(editing);
        else profiles();
      }
    }
    if (data.badge && data.badge !== lastBadge) {
      msg(data.badge);
      lastBadge = data.badge;
    }
  } else if (key === 'view') {
    view = data;
    if (snapshot) display();
    if (page === 'settings' && $('preview')) {
      $('preview').classList.toggle('speaking', busy());
      $('preview').innerHTML = icon(busy() ? 'CircleStop' : 'Play') + (busy() ? 'Stop' : 'Preview');
    }
  } else if (key === 'level') orb.target = data;
  else if (key === 'page') go(data);
});
for (const el of document.querySelectorAll('[data-i]')) el.outerHTML = icon(el.dataset.i);
call('ready');
