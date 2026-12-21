'use strict';
const fs = require('node:fs');
function identify(text) {
  const t = text.replace(/[.!?]+$/, '').toLowerCase();
  if (
    /^(?:check (?:your |system )?health|run diagnostics|system health|why aren['’]?t you speaking|check (?:which |my )?models(?: are available)?|test my microphone|check my microphone|why did that (?:task|request) fail)$/.test(
      t,
    )
  )
    return 'report';
  if (/^repair (?:your |the )?browser connection$/.test(t)) return 'browser';
  if (/^test (?:local )?ollama$/.test(t)) return 'ollama';
}
function report({
  p,
  folder,
  file,
  detected,
  cloud,
  mic,
  ready,
  queue,
  routing,
  connected,
  utility,
  environment,
  latest,
  issues: timeline = [],
  memory,
  checkpointError,
  compressed,
}) {
  const rows = [];
  const row = (label, note, issue = false) => rows.push({ label, note, issue });
  row(
    'Microphone',
    !p.mic
      ? 'Off by choice'
      : mic === 'error'
        ? 'Unavailable. Check Windows microphone privacy and reconnect input.'
        : mic,
    p.mic && mic === 'error',
  );
  row(
    'Speech',
    p.captionsOnly
      ? 'Captions only'
      : !p.speaks
        ? 'Spoken replies off'
        : p.focusUntil > Date.now() || p.personality === 'focus' || environment.quiet
          ? 'Quiet mode active'
          : !ready
            ? 'Audio service loading'
            : p.cloudVoice && cloud.cooldown > Date.now()
              ? 'Cloud voice cooling down. Using local speech.'
              : 'Playback service ready',
    !ready,
  );
  for (const [lang, name] of [
    ['English', 'voice'],
    ['Hindi', 'hindi'],
  ]) {
    const ok =
      (fs.statSync(file('assets', name + '.tar.gz'), { throwIfNoEntry: false })?.size || 0) > 1000000;
    row(lang + ' recognition', ok ? 'Model installed' : 'Reinstall the offline model.', !ok);
  }
  const stat = fs.statfsSync(folder);
  const free = stat.bavail * stat.bsize;
  row(
    'Free space',
    Math.floor(free / 1048576) + ' MiB' + (free < 268435456 ? ' · free up space before exporting' : ''),
    free < 268435456,
  );
  row('Browser', !p.browser ? 'Disabled' : connected ? 'Managed session open' : 'Starts on demand');
  row(
    'Task recovery',
    queue?.warning || !queue?.store
      ? 'Storage unavailable. Check device key storage.'
      : queue.busy
        ? 'Running'
        : 'Ready',
    !!queue?.warning || !queue?.store,
  );
  row(
    'Reminders',
    utility?.unreadable ? 'Damaged storage preserved. Restore a valid backup.' : 'Local store ready',
    !!utility?.unreadable,
  );
  row(
    'Activity detection',
    !p.awareness
      ? 'Off'
      : !p.desktop || !p.projectTools || !p.background
        ? 'Paused by permissions'
        : environment.unavailable
          ? 'Signal unavailable. Suggestions paused.'
          : 'Enabled',
    !!p.awareness && !!environment.unavailable,
  );
  for (const id of ['codex', 'hermes']) row(id, detected[id] ? 'Installed' : 'Not detected');
  for (const id of Object.keys(require('./models').catalog)) {
    const config = p.profiles[id];
    if (!config) continue;
    const m = routing.status(config);
    row(
      id + ' connection',
      m.cooldown
        ? 'Cooldown · ' + m.cooldown + ' s'
        : m.calls
          ? m.calls + ' requests, ' + m.failed + ' failures'
          : 'Configured · not tested',
      !!m.cooldown,
    );
  }
  if (latest) row('Last issue', latest, true);
  if (Number.isFinite(memory))
    row('App memory', Math.round(memory / 1024) + ' MiB across processes · shared pages may overlap');
  if (typeof compressed === 'number')
    row(
      'Conversation recovery',
      checkpointError
        ? 'A checkpoint could not be saved or read. Inspect storage and key access.'
        : !p.summaries
          ? 'Summaries disabled'
          : compressed + ' compacted conversations this session',
      !!checkpointError,
    );
  if (queue?.store?.db) {
    let valid = false;
    try {
      valid = queue.store.db.prepare('PRAGMA quick_check(1)').get()?.quick_check === 'ok';
    } catch {}
    row(
      'Journal integrity',
      valid ? 'SQLite check passed' : 'Unable to verify journal. Preserve the database before recovery.',
      !valid,
    );
  }
  for (const event of timeline.slice(0, 5))
    row('Recent · ' + new Date(event.at).toLocaleTimeString(), event.description);

  const issues = rows.filter((r) => r.issue);
  return {
    version: 1,
    rows,
    private: true,
    text: issues.length
      ? issues.length + ' checks need attention. ' + issues[0].note
      : 'Local checks passed. Live providers were not contacted.',
    detail: rows.map((x) => x.label + ' · ' + x.note).join('\n'),
  };
}
function category(e) {
  const text = String(e.message || e);
  if (/429|limit|cooldown/i.test(text)) return 'Usage limit. Wait for cooldown or change provider.';
  if (/declined|cancel/i.test(text)) return 'Request cancelled or declined.';
  if (/auth|credential|api key|401/i.test(text))
    return 'Connection rejected. Check credentials in Connections.';
  if (/uncertain|verify|receipt/i.test(text))
    return 'Unverified result. Check the destination before repeating.';
  if (/timeout|network|offline|fetch/i.test(text))
    return 'Connection unavailable. Check network and retry safe reads.';
  if (/access|enable|permissions/i.test(text)) return 'Capability unavailable. Review Permissions.';
  return 'Check the latest failed request in Activity.';
}
async function repair(op, ctx) {
  if (op === 'browser') {
    if (!ctx.settings.browser) throw Error('Browser access is off.');
    if (
      !(await ctx.confirm(
        'Check or reopen the managed browser?',
        'Existing personal tabs will be left alone.',
      ))
    )
      throw Error('Cancelled.');
    ctx.signal.throwIfAborted();
    const session = await ctx.browser.start();
    if (!session.pages().some((p) => !p.isClosed())) throw Error('Open a managed browser tab first.');
    return { text: 'Managed browser connected.', private: true, verified: true };
  }
  const config = ctx.settings.profiles.ollama;
  if (!config) throw Error('Set up Ollama in Connections.');
  const url = new URL(config.base);
  if (
    url.protocol !== 'http:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.username ||
    url.password
  )
    throw Error('Use a local Ollama connection.');
  const result = await fetch(new URL('/api/tags', url), {
    signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(4000)]),
    redirect: 'error',
  });
  if (!result.ok || !Array.isArray((await result.json()).models))
    throw Error('Ollama is unavailable. Start the local server.');
  return { text: 'Local Ollama server responded.', private: true, verified: true };
}
module.exports = { identify, report, category, repair };
