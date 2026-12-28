'use strict';
// A plan is derived from a locally parsed action, never from an observation.
const { randomUUID, createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const sha = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const read = {
  desktop: 'apps windows read inspectApp folderItems',
  setting:
    'pages explain battery system storage brightness network devices outputs inputs wifi savedWifi status security power displays',
  browser: 'list read find fields tables controls outline selection status wait',
  utility: 'list status date time calculate convert weather clock',
};
const transient = /timed? out|timeout|ECONNRESET|EAI_AGAIN|HTTP 50[0234]|temporarily unavailable/i;
const reasons = [
  [
    'permission',
    /permission|disabled|access denied|not permitted|grant|enable .*control/i,
    'Review permissions in Settings.',
  ],
  ['approval', /declined|cancelled|expired approval/i, 'I stopped. No new approval was assumed.'],
  [
    'authentication',
    /401|403|credential|sign.in|unauthorized/i,
    'Check the selected connection and account.',
  ],
  ['limit', /429|quota|rate limit|cooldown/i, 'Wait for the provider cooldown.'],
  [
    'target',
    /changed|stale|expired|covered|hidden|focus|visible/i,
    'Select the intended target and inspect it again.',
  ],
  ['storage', /disk|space|ENOSPC|checkpoint|storage/i, 'Check free space and secure storage.'],
  ['hardware', /device|bluetooth|adapter|monitor|microphone/i, 'Check the device and its Windows settings.'],
  ['connection', transient, 'Check connectivity. A read can be retried.'],
  [
    'unsupported',
    /unsupported|not supported|requires Windows|not installed/i,
    'Use the application directly or choose another supported method.',
  ],
  [
    'verification',
    /verif|readback|receipt|uncertain/i,
    'Inspect the destination before repeating this action.',
  ],
];
function diagnose(error) {
  const [code, , advice] = reasons.find(([, re]) => re.test(String(error?.message || error))) || [
    'application',
    null,
    'Review the target application and its last response.',
  ];
  return { code, advice };
}
function spec(scope, a = {}) {
  const family = a.op === 'setting' ? 'setting' : scope;
  const name = a.task || a.op || a.kind || scope;
  const readonly = (read[family] || '').split(' ').includes(name) || (a.op === 'volume' && a.mode === 'get');
  const target = a.target?.id && a.target?.name ? sha([a.target.id, a.target.name]) : undefined;
  const expected =
    a.task === 'setBrightness' ? a.value : a.op === 'volume' && a.mode === 'set' ? a.value : undefined;
  return {
    family,
    name,
    readonly,
    target,
    expected,
    mode: a.mode,
    method: family === 'browser' ? 'dom' : family === 'utility' ? 'local' : 'native',
  };
}
function retryable(e, s, attempt, elapsed) {
  return (
    !s.committed &&
    !e.waiting &&
    !e.uncertain &&
    !e.rejected &&
    attempt < 3 &&
    elapsed < 30000 &&
    (e.unavailable || [500, 502, 503, 504].includes(e.status) || transient.test(e.message)) &&
    !['permission', 'authentication', 'limit', 'target', 'approval'].includes(diagnose(e).code)
  );
}
function record(result) {
  if (
    !result ||
    result.failed ||
    result.uncertain ||
    result.verified === false ||
    ['failed', 'partial', 'needs_user', 'cancelled'].includes(result.status)
  )
    return;
  if (result.status === 'running') return 'running';
  if (result.status === 'accepted') return 'accepted';
  if (result.verified === true && typeof result.evidence === 'string' && result.evidence.trim())
    return 'verified';
  if (result.artifactId && result.version) return 'verified';
  return 'unverified';
}
// Persist only outcome predicates and hashed device identities, never form values or screenshots.
class Ledger {
  constructor(journal) {
    this.db = journal.db;
    this.vault = journal.vault;
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS action_watch(id TEXT PRIMARY KEY, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS recovery_stats(id TEXT PRIMARY KEY, good INTEGER, bad INTEGER, ms INTEGER)',
    );
  }
  put(entry) {
    this.db
      .prepare('INSERT OR REPLACE INTO action_watch VALUES (?,?)')
      .run(entry.id, this.vault.seal(JSON.stringify(entry)));
  }
  remove(id) {
    this.db.prepare('DELETE FROM action_watch WHERE id=?').run(id);
  }
  pending() {
    const results = [];
    for (const row of this.db.prepare('SELECT * FROM action_watch').all()) {
      const v = JSON.parse(this.vault.open(row.payload));
      if (v.id !== row.id) throw Error('Checkpoint mismatch.');
      results.push(v);
    }
    return results;
  }
  statKey(plan, method) {
    return sha([process.versions.electron, require('node:os').release(), plan.family, plan.name, method]);
  }
  score(plan, method) {
    const r = this.db
      .prepare('SELECT good,bad FROM recovery_stats WHERE id=?')
      .get(this.statKey(plan, method));
    return r ? (r.good + 1) / (r.good + r.bad + 2) : 0.5;
  }
  learn(plan, method, ok, ms) {
    this.db
      .prepare(
        'INSERT INTO recovery_stats VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET good=good+excluded.good,bad=bad+excluded.bad,ms=(ms*3+excluded.ms)/4',
      )
      .run(this.statKey(plan, method), +ok, +!ok, ms);
    this.db.exec(
      'DELETE FROM recovery_stats WHERE rowid NOT IN (SELECT rowid FROM recovery_stats ORDER BY rowid DESC LIMIT 256)',
    );
  }
  clear() {
    this.db.exec('DELETE FROM recovery_stats');
  }
}
// Observation only. Never issue a second write after an interrupted dispatch.
async function reconcile(plan, ctx) {
  const { desktop, signal, settings } = ctx;
  const check = () => {
    signal?.throwIfAborted();
    if (!settings.desktop || ctx.blocked?.()) throw Error('Windows control disabled.');
  };
  check();
  if (!plan || !['desktop', 'setting'].includes(plan.family)) return;
  let proof;
  if (plan.name === 'setBrightness' && Number.isInteger(plan.expected) && plan.display) {
    const r = await desktop.invoke({ op: 'setting', task: 'brightness' }, signal);
    if (r.verified && r.display && r.level === plan.expected && sha(r.display) === plan.display)
      proof = 'current brightness on the same display';
  } else if (plan.name === 'volume' && plan.endpoint && Number.isInteger(plan.expected)) {
    const r = await desktop.invoke({ op: 'volume', mode: 'get' }, signal);
    if (
      r.verified &&
      r.endpoint &&
      sha(r.endpoint) === plan.endpoint &&
      Math.abs(r.level - plan.expected) <= 2
    )
      proof = 'default audio endpoint and volume';
  } else if (
    plan.target &&
    ['input', 'output', 'connect', 'disconnect', 'join', 'plan'].includes(plan.name)
  ) {
    const list = async (task) =>
      (await desktop.invoke({ op: 'setting', task, inspect: true }, signal)).rows || [];
    const rows = await list(plan.name);
    check();
    const row = rows.find((r) => sha([r.id, r.name]) === plan.target);
    if (!row || row.connected !== (plan.name !== 'disconnect')) return;
    if (plan.name === 'connect') {
      const outputs = await list('output');
      const matching = outputs.filter(
        (x) =>
          x.name === row.name ||
          x.name.includes('(' + row.name + ')') ||
          x.name.includes('(' + row.name + ' Stereo)'),
      );
      if (matching.length !== 1 || !matching[0].connected) return;
    }
    proof = 'selected device or profile state';
  }
  check();
  if (proof)
    return {
      text: 'Checked again. The requested state is present.',
      verified: true,
      evidence: proof,
      status: 'verified',
      private: true,
    };
}
async function observe(plan, ctx) {
  if (!ctx.desktop?.invoke || !ctx.settings.desktop) return;
  if (!((plan.name === 'volume' || plan.name === 'setBrightness') && Number.isInteger(plan.expected))) return;
  const volume = plan.name === 'volume';
  const r = await ctx.desktop.invoke(
    volume ? { op: 'volume', mode: 'get' } : { op: 'setting', task: 'brightness' },
    ctx.signal,
  );
  const target = volume ? r.endpoint : r.display;
  if (!r.verified || !target || !Number.isInteger(r.level)) return;
  plan[volume ? 'endpoint' : 'display'] = sha(target);
  plan.before = r.level;
  return target;
}
async function inspectSettings(a, ctx, check) {
  const page =
    a.page ||
    {
      bluetooth: 'bluetooth',
      sound: 'sound',
      display: 'display',
      mic: 'privacy-microphone',
      wifi: 'network-wifi',
    }[a.app];
  const labels = require('./settings-pages').find((p) => p.id === page)?.names;
  if (!labels) return;
  const { settings, signal } = ctx;
  const allowed = () =>
    settings.desktop &&
    settings.cloud &&
    settings.verifyVision === true &&
    !ctx.workspace?.private &&
    settings.routingMode !== 'local' &&
    !!ctx.verifyCrop;
  check();
  ctx.stage?.('Reading the Settings heading');
  const observed = await ctx.desktop.invoke({ op: 'observe', labels, preview: !!allowed() }, signal);
  check();
  if (observed.verified && observed.evidence) return { ...observed, private: true };
  if (allowed() && observed.preview && observed.preview.length < 180000) {
    const hint = await ctx.verifyCrop(
      'data:image/jpeg;base64,' + observed.preview,
      labels,
      signal,
      ctx.confirm,
    );
    check();
    if (hint && allowed())
      throw Object.assign(
        Error('The image resembles the requested Settings page. Please confirm it manually.'),
        { manual: true, uncertain: true },
      );
  }
}
async function perform(item, a, ctx) {
  const { signal, settings } = ctx,
    plan = spec(item.scope, a),
    started = Date.now();
  const check = () => {
    signal.throwIfAborted();
    if (
      settings.project !== entry.project ||
      ctx.blocked?.() ||
      (['desktop', 'browser'].includes(item.scope) && !settings[item.scope])
    )
      throw Error('Control disabled.');
    if ((a.file || a.op === 'folderItems') && settings.files === false) throw Error('File access disabled.');
  };
  const ledger = ctx.workspace?.private ? null : ctx.ledger;
  const learn = (method, ok) => {
    if (settings.useMemory && ledger)
      try {
        ledger.learn(plan, method, ok, Date.now() - started);
      } catch {}
  };
  const entry = { id: randomUUID(), plan, project: settings.project, at: started };
  const durable = ledger && !plan.readonly && !ctx.queued;
  const page = a.task === 'page' && item.scope === 'desktop';
  if (
    page &&
    settings.recovery !== false &&
    settings.useMemory &&
    ledger &&
    ledger.score(plan, 'ocr') > ledger.score(plan, 'native') &&
    ledger.score(plan, 'ocr') > 0.65
  )
    a = { ...a, preferOcr: true };
  check();
  if (ctx.desktop?.nativeVerification && item.scope === 'desktop') {
    const bound = await observe(plan, ctx);
    check();
    if (bound) a = { ...a, expectedTarget: bound };
  }
  if (ctx.undo) {
    const u = ctx.undo;
    if (
      plan.name !== u.name ||
      plan.family !== u.family ||
      plan.expected !== u.before ||
      plan.before !== u.expected ||
      !(u.endpoint || u.display) ||
      plan.endpoint !== u.endpoint ||
      plan.display !== u.display
    )
      throw Error('The device or level changed. Undo stopped.');
  }
  if (!ledger && !plan.readonly && ctx.requireJournal && !ctx.workspace?.private)
    throw Error('Secure checkpoint unavailable. No change was dispatched.');
  if (durable)
    try {
      ledger.put(entry);
    } catch {
      throw Error('Secure checkpoint unavailable. No change was dispatched.');
    }
  ctx.intent?.(plan);
  let result;
  try {
    for (let n = 1; ; n++) {
      check();
      try {
        result = await ctx[item.scope].run(a, signal, item.scope === 'browser' ? ctx.stage : undefined);
        check();
        break;
      } catch (e) {
        if (
          ctx.queued ||
          !plan.readonly ||
          !retryable(e, {}, n, Date.now() - started) ||
          settings.recovery === false ||
          signal.aborted
        )
          throw e;
        ctx.stage?.('Retrying a read · ' + (n + 1) + ' of 3');
        await delay(500 * 2 ** (n - 1), undefined, { signal });
      }
    }
    if (
      ['desktop', 'browser'].includes(item.scope) &&
      (!result?.text ||
        result.uncertain ||
        ['failed', 'cancelled', 'partial', 'needs_user'].includes(result.status))
    )
      throw Object.assign(Error(result?.text || 'Missing destination readback.'), { uncertain: true });
    if (
      !result?.text ||
      result.failed ||
      result.uncertain ||
      result.verified === false ||
      (['desktop', 'browser'].includes(item.scope) && result.verified !== true)
    ) {
      if (durable && !result?.uncertain) ledger.remove(entry.id);
      return result;
    }
    if (
      ['desktop', 'browser'].includes(item.scope) &&
      result.verified === true &&
      record(result) === 'unverified'
    )
      throw Object.assign(Error('No state evidence. Check the destination.'), { uncertain: true });
    if (durable) ledger.remove(entry.id);
    learn(plan.method, true);
    if (plan.before !== undefined && plan.before !== plan.expected) ctx.rememberUndo?.(plan);
    return result;
  } catch (e) {
    learn(plan.method, false);
    if (
      item.scope === 'desktop' &&
      e.manual &&
      settings.recovery !== false &&
      !signal.aborted &&
      (a.task === 'page' || a.op === 'launch')
    ) {
      if (durable) ledger.remove(entry.id);
      const observed = await inspectSettings(a, ctx, check);
      if (observed) {
        learn('ocr', true);
        return observed;
      }
    }
    if (
      !signal.aborted &&
      !plan.readonly &&
      settings.recovery !== false &&
      item.scope === 'desktop' &&
      e.uncertain &&
      !e.manual
    ) {
      check();
      ctx.stage?.('Checking the destination again');
      const found = await reconcile(plan, ctx).catch(() => null);
      check();
      if (found) {
        if (durable) ledger.remove(entry.id);
        learn('readback', true);
        return found;
      }
    }
    if (durable && !signal.aborted && (e.rejected || e.manual)) ledger.remove(entry.id);
    throw e;
  }
}
module.exports = {
  inspectSettings,
  diagnose,
  spec,
  perform,
  observe,
  reconcile,
  record,
  retryable,
  Ledger,
  sha,
};
