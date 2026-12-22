'use strict';
let setupStarted = false;
async function startSetup() {
  if (setupStarted) return;
  setupStarted = true;
  const steps = ['Google Gemini', 'Second model', 'Voice & language', 'Permissions'];
  const details = {
    Charon: 'Deep & composed',
    Kore: 'Firm',
    Orus: 'Confident',
    Puck: 'Upbeat',
    Zephyr: 'Bright',
    Aoede: 'Breezy',
    Fenrir: 'Energetic',
    Leda: 'Youthful',
  };
  const providers = snapshot.connections.filter((c) => !['offline', 'gemini'].includes(c.id));
  const form = $('setupForm'),
    fields = $('setupFields');
  const buttons = () => [fields, $('advance'), $('goBack'), $('restartSetup')];
  let state,
    sample,
    busy = false,
    edits = Promise.resolve();
  function statusLine(text, error = false) {
    $('setupStatus').textContent = text;
    $('setupStatus').classList.toggle('problem', error);
  }
  function stop() {
    if (!sample) return;
    sample.pause();
    sample = null;
    for (const b of fields.querySelectorAll('[data-sample]')) {
      b.innerHTML = icon('Play');
      b.setAttribute('aria-pressed', 'false');
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
  });
  function list(items, value) {
    return items
      .map(
        ([v, t]) =>
          '<option value="' + safe(v) + '" ' + (v === value ? 'selected' : '') + '>' + safe(t) + '</option>',
      )
      .join('');
  }
  function connection(id) {
    const c = snapshot.connections.find((x) => x.id === id);
    const stored = state.saved.find((x) => x.id === id) || (c.configured ? c : null);
    const local = ['ollama', 'lmstudio'].includes(id);
    const manual = ['custom', 'gateway'].includes(id);
    const gem = id === 'gemini';
    const link = local
      ? 'Download ' + c.name
      : c.cli || id === 'gateway'
        ? 'Setup guide'
        : 'Create ' + (gem ? 'Gemini' : c.name) + ' key';
    const address = stored?.base ?? c.base;
    const model = stored?.model || c.model;
    const keyRequired = !(stored && stored.hasKey !== false) && id !== 'custom';
    const label =
      stored && !keyRequired ? 'Saved · replace if needed' : keyRequired ? 'Required' : 'Optional';
    return `
    ${c.cli ? '<p>' + safe(c.info) + '</p>' : ''}
    ${local || manual ? `<label class="field-label" for="setupBase">Server URL</label><input required class="field" id="setupBase" value="${safe(address)}" spellcheck="false" placeholder="https://example.com/v1">` : ''}
    ${
      !c.cli && !local
        ? `<label class="field-label row" for="setupKey">${safe(c.name)} API key <span>${label}</span></label>
      <input id="setupKey" type="password" class="field" maxlength="4096" spellcheck="false" autocomplete="off" ${keyRequired ? 'required' : ''} placeholder="${stored ? 'Keep saved key' : 'Paste your API key'}">`
        : ''
    }
    <div class="setupLinks">
      ${id === 'custom' ? '' : `<button type="button" class="link" id="keyLink" data-service="${id}">${safe(link)} ${icon('ExternalLink')}</button>`}
      ${c.cli || gem ? '' : '<button type="button" id="browseModels" class="link">' + icon('RefreshCw') + ' Sync models</button>'}
    </div>
    ${
      c.cli
        ? ''
        : `<div id="modelField" ${gem ? 'hidden' : ''}>
      <label for="setupModel" class="field-label">Model ID</label>
      <input class="field" id="setupModel" value="${safe(model)}" maxlength="250" placeholder="${manual ? 'Enter a chat model ID' : 'Sync to choose a model'}" ${manual ? 'required' : ''} spellcheck="false">
      </div>`
    }
    ${local ? '<small>Start the local server with a chat model loaded, then sync.</small>' : ''}
    ${gem ? '<div class="setupNote">' + icon('LockKeyhole') + '<span>Jarvis checks your model list with Google and encrypts the key for your Windows account.</span></div>' : ''}`;
  }
  function voice(language, title, example) {
    const key = language + 'Speaker';
    const clips = snapshot.voiceOptions.samples[language];
    const available = [...new Set([...clips, state[key]])];
    return `<label class="field-label row" for="${key}">${title} <span>Optional</span></label>
      <div class="sampleRow"><select id="${key}">${list(
        available.map((v) => [v, v + ' · ' + details[v]]),
        state[key],
      )}</select>
      <button type="button" class="secondary" data-sample="${language}" aria-label="Preview ${title}" aria-pressed="false">${icon('Play')}</button></div>
      <small>${example}</small>`;
  }
  function draw() {
    stop();
    const n = state.step;
    $('greeting').textContent = state.resumed
      ? 'Welcome back'
      : state.upgrading
        ? 'Jarvis 4.1'
        : 'Meet Jarvis';
    $('stepNumber').textContent = 'Step ' + (n + 1) + ' of 4';
    $('setupSteps').innerHTML = steps
      .map(
        (text, i) =>
          `<li class="${i < n ? 'passed' : ''}" ${i === n ? 'aria-current="step"' : ''}><b>${i < n ? icon('Check') : i + 1}</b>${text}</li>`,
      )
      .join('');
    $('stepTitle').textContent = [
      'Connect Gemini',
      'Choose a second model',
      'Choose your voices',
      'Set your permissions',
    ][n];
    $('stepIntro').textContent = [
      'A Gemini key is required for setup. It powers cloud speech and can also answer questions.',
      'Choose one more provider for chat. You can add others later in Connections.',
      'Try a short sample in each language. Charon is the default for both.',
      'All switches are optional. You can change them later in Settings.',
    ][n];
    $('goBack').hidden = n === 0;
    $('restartSetup').hidden = !state.canReset;
    $('setupFoot').textContent = [
      'Close anytime. Unsaved keys are cleared on exit.',
      'Continue saves this connection for your next launch.',
      'Samples play locally and use no API quota.',
      'Close the dashboard to keep Jarvis running in the tray.',
    ][n];
    if (n === 0) fields.innerHTML = connection('gemini');
    if (n === 1)
      fields.innerHTML = `
      <label class="field-label row" for="setupProvider">Provider <span>Required</span></label>
      <select id="setupProvider">${list(
        providers.map((c) => [
          c.id,
          c.name +
            (['ollama', 'lmstudio'].includes(c.id) ? ' · Local' : c.id === 'nvidia' ? ' · Recommended' : ''),
        ]),
        state.provider,
      )}</select>
      <div id="setupConnection">${connection(state.provider)}</div>`;
    if (n === 2)
      fields.innerHTML =
        voice('english', 'English', '“Hello, I’m Jarvis. What shall we work on today?”') +
        voice('hinglish', 'Hindi · Hinglish', '“Namaste, main Jarvis hoon. Bataiye, aaj kya karein?”') +
        '<label class="field-label" for="introLang">Start in</label><select id="introLang">' +
        list(
          [
            ['english', 'English'],
            ['hinglish', 'Hindi · Roman captions'],
          ],
          state.language,
        ) +
        '</select>' +
        option('cloudVoice', state.cloudVoice);
    if (n === 3)
      fields.innerHTML =
        '<div id="choices">' +
        ['mic', 'browser', 'desktop', 'startup', 'useMemory', 'autoRemember', 'miniPanel']
          .map((k) => option(k, state[k]))
          .join('') +
        '</div>';
    for (const b of fields.querySelectorAll('[data-sample]')) sampleState(b.dataset.sample);
    label();
    statusLine('');
    $('stepTitle').focus({ preventScroll: true });
    $('setupBody').scrollTop = 0;
    $('setup').scrollTop = 0;
  }
  function sampleState(lang) {
    const b = fields.querySelector('[data-sample=' + lang + ']');
    b.disabled = !snapshot.voiceOptions.samples[lang].includes($(lang + 'Speaker').value);
    b.title = b.disabled ? 'Preview this saved voice in Settings' : 'Play or stop sample';
  }
  function label() {
    $('advance').innerHTML =
      (state.step === 3 ? 'Start Jarvis' : state.step === 0 ? 'Check key & continue' : 'Continue') +
      icon('ArrowRight');
  }
  function edit(changes) {
    Object.assign(state, changes);
    edits = edits
      .then(() => call('setup', { op: 'edit', ...changes }))
      .catch(() => statusLine('Could not save your choice. Check disk space and try again.', true));
  }
  fields.onchange = (e) => {
    const x = e.target;
    if (x.id === 'setupProvider') {
      $('setupConnection').innerHTML = connection(x.value);
      statusLine('');
      edit({ provider: x.value });
    }
    if (x.id === 'introLang') edit({ language: x.value });
    if (x.id.endsWith('Speaker')) {
      stop();
      sampleState(x.id.replace('Speaker', ''));
      edit({ [x.id]: x.value });
    }
    if (x.dataset.setting) edit({ [x.dataset.setting]: x.checked });
  };
  fields.oninput = (e) => {
    if (['setupBase', 'setupKey'].includes(e.target.id) && $('setupModel')?.tagName === 'SELECT') {
      const el = document.createElement('input');
      el.id = 'setupModel';
      el.className = 'field';
      el.value = $('setupModel').value;
      $('setupModel').replaceWith(el);
      statusLine('');
    }
  };
  async function run(op, browse = false) {
    if (busy) return;
    busy = true;
    stop();
    const arg = {
      op,
      browse,
      provider: state.provider,
      key: $('setupKey')?.value,
      base: $('setupBase')?.value,
      model: $('setupModel')?.value,
    };
    if (state.step === 2)
      Object.assign(arg, {
        englishSpeaker: $('englishSpeaker').value,
        hinglishSpeaker: $('hinglishSpeaker').value,
        language: $('introLang').value,
      });
    for (const box of fields.querySelectorAll('input[data-setting]')) arg[box.dataset.setting] = box.checked;
    buttons().forEach((b) => (b.disabled = true));
    statusLine(op === 'next' && state.step < 2 ? 'Checking connection…' : 'Saving…');
    try {
      await edits;
      const result = await call('setup', arg);
      if (result.done) {
        fields.replaceChildren();
        return;
      }
      if (result.models) {
        const select = document.createElement('select');
        select.id = 'setupModel';
        select.innerHTML = list(
          result.models.map((m) => [m, m]),
          result.suggestion,
        );
        $('setupModel').replaceWith(select);
        $('modelField').hidden = false;
        statusLine('Choose a chat model from the list, then continue.');
      } else {
        state = result;
        draw();
      }
    } catch (e) {
      statusLine(e.message, true);
    } finally {
      busy = false;
      buttons().forEach((b) => (b.disabled = false));
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    void run('next');
  };
  form.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b || busy) return;
    if (b.id === 'goBack') return run('back');
    if (
      b.id === 'restartSetup' &&
      confirm(
        'Clear this setup draft, including keys entered during setup? Your existing profile and projects will stay.',
      )
    )
      return run('reset');
    if (b.id === 'browseModels') return run('next', true);
    if (b.dataset.service) {
      try {
        await call('providerLink', b.dataset.service);
      } catch {
        statusLine('Could not open your default browser.', true);
      }
    }
    const lang = b.dataset.sample;
    if (!lang) return;
    const wasPlaying = b.getAttribute('aria-pressed') === 'true';
    stop();
    if (wasPlaying) return;
    statusLine('');
    b.setAttribute('aria-pressed', 'true');
    b.innerHTML = icon('CircleStop');
    const audio = (sample = new Audio('/assets/' + $(lang + 'Speaker').value + '-' + lang + '.ogg'));
    audio.onended = () => {
      if (sample === audio) stop();
    };
    try {
      await audio.play();
    } catch {
      if (sample === audio) {
        stop();
        statusLine('Could not play this sample. Check your sound output.', true);
      }
    }
  };
  try {
    state = await call('setup', { op: 'read' });
    draw();
  } catch (e) {
    setupStarted = false;
    statusLine(e.message, true);
  }
}
