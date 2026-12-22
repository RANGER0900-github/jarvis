'use strict';
const { catalog, normalize, hasGemini } = require('./models');
const { localProfile } = require('./providers');
const { hasSecret } = require('./tasks');
const { voices } = require('./voice-api');

// Links opened by the main process are never taken from a renderer or model.
const links = {
  gemini: 'https://aistudio.google.com/apikey',
  nvidia: 'https://build.nvidia.com/settings/api-keys',
  openai: 'https://platform.openai.com/api-keys',
  responses: 'https://platform.openai.com/api-keys',
  groq: 'https://console.groq.com/keys',
  mistral: 'https://console.mistral.ai/api-keys/',
  openrouter: 'https://openrouter.ai/settings/keys',
  deepseek: 'https://platform.deepseek.com/api_keys',
  xai: 'https://console.x.ai/',
  ollama: 'https://ollama.com/download/windows',
  lmstudio: 'https://lmstudio.ai/download',
  codex: 'https://developers.openai.com/codex/cli/',
  hermes: 'https://hermes-agent.nousresearch.com/docs/',
  gateway: 'https://hermes-agent.nousresearch.com/docs/',
};
const languages = ['english', 'hinglish'];
const extra = (id) =>
  typeof id === 'string' && Object.hasOwn(catalog, id) && !['offline', 'gemini'].includes(id);
const local = (id) => ['ollama', 'lmstudio'].includes(id);
const needsKey = (id) => !catalog[id].cli && !local(id) && id !== 'custom';
const toggles = [
  'mic',
  'browser',
  'desktop',
  'startup',
  'miniPanel',
  'cloudVoice',
  'useMemory',
  'autoRemember',
];

function migrate(p) {
  const previous = voices.includes(p.speaker) ? p.speaker : 'Charon';
  for (const lang of languages) if (!voices.includes(p[lang + 'Speaker'])) p[lang + 'Speaker'] = previous;
  p.speaker = p[p.language + 'Speaker'] || previous;
  if (!p.setup || p.setupVersion === 41) return;
  const second = Object.values(p.profiles).some(
    (c) => extra(c?.id) && (catalog[c.id].cli || (c.model && (c.secret || !needsKey(c.id)))),
  );
  if (hasGemini(p.profiles) && second) p.setupVersion = 41;
  else {
    p.setup = false;
    p.upgrading = true;
  }
}
function selectVoice(p, input) {
  if (languages.includes(input.language)) p.language = input.language;
  if (voices.includes(input.speaker)) p[p.language + 'Speaker'] = input.speaker;
  p.speaker = p[p.language + 'Speaker'];
}

class Setup {
  constructor(settings, models, persist) {
    this.settings = settings;
    this.models = models;
    this.persist = persist;
    this.busy = false;
    this.resumed = !!settings.wizard;
    const p = settings;
    const provider = extra(p.provider) ? p.provider : 'nvidia';
    this.draft = {
      step: 0,
      provider,
      language: p.language,
      englishSpeaker: p.englishSpeaker,
      hinglishSpeaker: p.hinglishSpeaker,
      mic: p.upgrading ? p.mic : true,
      browser: p.upgrading ? p.browser : true,
      desktop: p.upgrading ? p.desktop : true,
      startup: p.startup,
      miniPanel: p.miniPanel,
      useMemory: !!p.useMemory,
      autoRemember: p.autoRemember !== false,
      cloudVoice: p.upgrading ? p.cloudVoice : true,
    };
    const w = p.wizard;
    if (w && Number.isInteger(w.step) && w.step >= 0 && w.step <= 3) {
      Object.assign(this.draft, this.choices(w));
      if (hasGemini(w) && w.gemini.id === 'gemini') this.draft.gemini = w.gemini;
      if (extra(w.second?.id)) this.draft.second = w.second;
      this.draft.step = Math.min(
        w.step,
        !this.draft.gemini ? 0 : this.draft.second?.id === this.draft.provider ? 3 : 1,
      );
    }
  }
  state() {
    const { gemini, second, ...values } = this.draft;
    return {
      ...values,
      saved: [gemini, second].filter(Boolean).map((c) => ({ id: c.id, model: c.model, base: c.base })),
      resumed: this.resumed,
      canReset: !!this.settings.wizard,
      upgrading: !!this.settings.upgrading,
    };
  }
  store(changes) {
    const wizard = { ...this.draft, ...changes };
    this.persist({ ...this.settings, wizard });
    this.draft = wizard;
    return this.state();
  }
  choices(arg) {
    const out = {};
    if (extra(arg.provider)) out.provider = arg.provider;
    if (languages.includes(arg.language)) out.language = arg.language;
    for (const lang of languages)
      if (voices.includes(arg[lang + 'Speaker'])) out[lang + 'Speaker'] = arg[lang + 'Speaker'];
    for (const k of toggles) if (typeof arg[k] === 'boolean') out[k] = arg[k];
    return out;
  }
  async connect(arg) {
    const first = this.draft.step === 0;
    const id = first ? 'gemini' : arg.provider;
    if (!first && !extra(id)) throw Error('Choose a second provider.');
    const entry = catalog[id];
    const staged = first ? this.draft.gemini : this.draft.second;
    const old = staged?.id === id ? staged : this.settings.profiles[id];
    const key = String(arg.key || '').trim();
    if (key && (key.length < 5 || /\s/.test(key))) throw Error('Enter one complete API key, without spaces.');
    const base = ['custom', 'gateway', 'ollama', 'lmstudio'].includes(id) ? arg.base : entry.base;
    if (local(id) && !localProfile({ id, base }))
      throw Error('Use localhost for this provider. For remote servers select OpenAI-compatible.');
    if ((/^AIza/.test(key) && id !== 'gemini') || (/^nvapi-/.test(key) && id !== 'nvidia'))
      throw Error('This key appears to belong to a different provider.');
    if (
      hasSecret(String(arg.model)) ||
      hasSecret(String(base)) ||
      (key && (arg.model === key || String(base).includes(key)))
    )
      throw Error('Put credentials only in the API key field.');
    const profile = normalize(
      { id, base, key, model: arg.model || old?.model || entry.model, session: old?.session },
      old,
      this.models.vault,
    );
    if (needsKey(id) && !profile.secret) throw Error('Enter your ' + entry.name + ' API key.');
    if (entry.cli) {
      const detected = await this.models.agents.detectAgents();
      if (!detected[id])
        throw Error(entry.name + ' was not found. Install it and restart Jarvis or choose another provider.');
    } else if (['gateway', 'custom'].includes(id) && !arg.browse) {
      if (!profile.model) throw Error('Enter the model ID provided by your server.');
    } else {
      // Only an explicit click checks a provider. Never probe credentials on launch.
      const ids = await this.models.inventory(profile);
      if (arg.browse || !ids.includes(profile.model)) {
        const suggestion =
          ids.find((v) => v === entry.model) ||
          ids.find((v) => /nemotron.*(ultra|super|lightning)/i.test(v)) ||
          (first ? ids.find((v) => /^gemini-.*flash(?!.*(tts|image|audio))/i.test(v)) : null) ||
          ids[0];
        return { models: ids, suggestion: ids.includes(profile.model) ? profile.model : suggestion };
      }
    }
    return this.store(first ? { step: 1, gemini: profile } : { step: 2, provider: id, second: profile });
  }
  finish(arg) {
    const d = { ...this.draft, ...this.choices(arg) };
    if (!hasGemini(d) || !extra(d.second?.id) || d.second.id !== d.provider)
      throw Error('Go back and complete both connections.');
    for (const profile of [d.gemini, d.second]) if (profile.secret) this.models.vault.open(profile.secret);
    const p = this.settings;
    const next = {
      ...p,
      ...this.choices(d),
      setup: true,
      setupVersion: 41,
      profiles: { ...p.profiles, gemini: d.gemini, [d.provider]: d.second },
    };
    delete next.wizard;
    delete next.upgrading;
    if (next.access === 'full' && (!next.browser || !next.desktop)) next.access = 'custom';
    selectVoice(next, d);
    this.persist(next);
    return { done: true };
  }
  async run(arg) {
    if (this.settings.setup || this.busy) throw Error('Setup is unavailable.');
    this.busy = true;
    try {
      const step = this.draft.step;
      if (arg.op === 'read') return this.state();
      if (arg.op === 'edit') return this.store(this.choices(arg));
      if (arg.op === 'back' && step > 0) return this.store({ step: step - 1 });
      if (arg.op === 'reset') {
        const clean = new Setup({ ...this.settings, wizard: null }, this.models, this.persist);
        this.persist({ ...this.settings, wizard: null });
        this.resumed = false;
        this.draft = clean.draft;
        return this.state();
      }
      if (arg.op === 'next' && step < 2) return await this.connect(arg);
      if (arg.op === 'next' && step === 2) return this.store({ ...this.choices(arg), step: 3 });
      if (arg.op === 'next' && step === 3) return this.finish(arg);
      throw Error('Check the current setup step.');
    } finally {
      this.busy = false;
    }
  }
}
module.exports = { Setup, links, migrate, selectVoice };
