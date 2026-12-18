'use strict';
const { retryMs } = require('./voice-api');
// Only these standard settings are eligible for the optional import. Never
// enumerate unrelated environment values or inspect third-party credential stores.
const environment = {
  gemini: 'GEMINI_API_KEY',
  nvidia: 'NVIDIA_API_KEY',
  openai: 'OPENAI_API_KEY',
  responses: 'OPENAI_API_KEY',
  groq: 'GROQ_API_KEY',
  mistral: 'MISTRAL_API_KEY',
  openrouter: 'OPENROUTER_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  xai: 'XAI_API_KEY',
};
function imports(id, env = process.env) {
  if (!Object.hasOwn(environment, id)) return [];
  const name = environment[id];
  return Array.from({ length: 9 }, (_, i) => name + (i ? '_' + i : '')).filter((k) => env[k]?.trim());
}
function importKeys(input, catalog, env = process.env) {
  if (!input.importEnvironment) return input;
  const names = imports(input.id, env);
  if (!names.length || input.base !== catalog[input.id].base)
    throw new Error('Environment import requires the official provider endpoint.');
  return { ...input, key: names.map((k) => env[k].trim()).join('\n') };
}
function validatePool(raw) {
  const keys = [
    ...new Set(
      String(raw || '')
        .split(/[\n\r]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  if (keys.length > 10 || keys.some((k) => !/^[\x21-\x7e]{1,4096}$/.test(k)))
    throw new Error('Add up to ten API keys, one per line, with no spaces.');
  return keys;
}
function localProfile(p) {
  if (!p?.base || !['lmstudio', 'ollama', 'custom', 'openai', 'responses'].includes(p.id)) return false;
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(p.base).hostname);
  } catch {
    return false;
  }
}
function serviceError(response) {
  const error = new Error(
    'Model server returned ' +
      response.status +
      '. ' +
      ({
        400: 'Check the model and API format.',
        401: 'Check your API key.',
        403: 'Check access to this model.',
        404: 'Check the base URL and model ID.',
        409: 'Choose a different session or start a new chat.',
        429: 'This provider is at its limit. Try again after the cooldown.',
      }[response.status] || 'Check the provider’s server status.'),
  );
  error.status = response.status;
  error.delay = retryMs(response.headers.get('retry-after'));
  return error;
}

class Routing {
  constructor(settings, now = Date.now) {
    this.settings = settings;
    this.now = now;
    this.metrics = new Map();
    this.paused = new Map();
    this.slots = new Map();
  }
  reset(id) {
    this.slots.delete(id);
    this.metrics.delete(id);
  }
  slot(p) {
    const slots = [p.secret, ...(p.additional || [])].filter(Boolean);
    if (!slots.length) return { cipher: '', index: 0 };
    const cursor = this.slots.get(p.id) || 0;
    const bad = this.metrics.get(p.id)?.disabled || [];
    for (let i = 0; i < slots.length; i++) {
      const index = (cursor + i) % slots.length;
      if (bad.includes(index)) continue;
      this.slots.set(p.id, (index + 1) % slots.length);
      return { cipher: slots[index], index };
    }
    throw new Error('Update the API keys for this connection.');
  }
  group(p) {
    return p.base ? new URL(p.base).origin : p.id;
  }
  remaining(p) {
    return Math.max(0, (this.paused.get(this.group(p)) || 0) - this.now());
  }
  record(p, index, error, elapsed) {
    const stats = this.metrics.get(p.id) || { calls: 0, failed: 0, disabled: [] };
    stats.calls++;
    stats.last = this.now();
    stats.slot = index + 1;
    stats.duration = elapsed;
    stats.average = stats.average === undefined ? elapsed : 0.75 * stats.average + 0.25 * elapsed;
    stats.status = error ? error.status || 'Unavailable' : 'OK';
    if (error) {
      stats.failed++;
      if (error.status === 401 && !stats.disabled.includes(index)) stats.disabled.push(index);
      // A rate limit applies to the service, including aliases and other keys.
      if (error.status === 429 || error.status >= 500 || error.unavailable) {
        const ms = error.delay || (error.status === 429 ? 60000 : 15000);
        this.paused.set(this.group(p), this.now() + ms);
      }
    }
    this.metrics.set(p.id, stats);
  }
  status(p) {
    if (!p) return {};
    const s = this.metrics.get(p.id) || {};
    return {
      calls: s.calls || 0,
      failed: s.failed || 0,
      slot: s.slot,
      duration: s.duration,
      status: s.status,
      cooldown: Math.ceil(this.remaining(p) / 1000),
    };
  }
  order(text, kind = 'chat') {
    const pref = this.settings.provider;
    const coding =
      kind === 'code' ||
      /\b(code|python|javascript|refactor|typescript|compile|debug|implementation|function|algorithm|programming)\b/i.test(
        text,
      );
    const deep =
      /\b(research|explain|long|complex|analys[ei]|reason|compare|math|strategy|plan|samjhao)\b/i.test(
        text,
      ) || text.length > 600;
    const tasks = /\b(agent|workflow|tasks|schedule|planning|organize|plan)\b/i.test(text);
    const mode = this.settings.routingMode;
    const rank =
      mode === 'fast'
        ? ['ollama', 'lmstudio', 'gemini', 'groq', 'nvidia', 'openai', 'responses', 'custom']
        : mode === 'power' && !coding && !tasks
          ? ['nvidia', 'gemini', 'openai', 'responses', 'codex', 'hermes', 'gateway']
          : coding
            ? ['codex', 'nvidia', 'hermes', 'gateway', 'gemini']
            : tasks
              ? ['hermes', 'gateway', 'nvidia', 'gemini', 'codex']
              : deep
                ? ['nvidia', 'gemini', 'openai', 'responses', 'codex', 'hermes', 'gateway']
                : [
                    'ollama',
                    'lmstudio',
                    'gemini',
                    'nvidia',
                    'openai',
                    'responses',
                    'custom',
                    'hermes',
                    'gateway',
                    'codex',
                  ];
    const candidates = Object.values(this.settings.profiles).filter(
      (p) =>
        (this.settings.cloud !== false || localProfile(p)) &&
        (this.settings.agentTools !== false || !['gateway', 'codex', 'hermes'].includes(p.id)) &&
        p.auto !== false &&
        (mode !== 'local' || localProfile(p)) &&
        !this.remaining(p) &&
        (this.metrics.get(p.id)?.disabled?.length || 0) < 1 + (p.additional?.length || 0),
    );
    const score = (p) => {
      const stats = this.metrics.get(p.id);
      const position = rank.indexOf(p.id);
      const usage = Math.min(2, ((stats?.calls || 0) / Math.max(1, 1 + (p.additional?.length || 0))) * 0.25);
      return (
        (position < 0 ? rank.length : position) +
        (pref === p.id ? -0.45 : 0) +
        usage +
        (stats
          ? Math.min(5, stats.average / (mode === 'fast' ? 1800 : 16000)) +
            Math.min(1, stats.failed / stats.calls)
          : 0) +
        (stats?.last && this.now() - stats.last < 4500 ? 0.8 : 0)
      );
    };
    return candidates.sort((a, b) => score(a) - score(b)).map((p) => p.id);
  }
}
module.exports = { localProfile, Routing, imports, importKeys, validatePool, serviceError };
