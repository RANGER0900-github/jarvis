'use strict';
const os = require('node:os');
const { randomUUID, createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { build, validate, registry } = require('./planner');
const { hasSecret } = require('./tasks');

const modes = { auto: 4, performance: 8, balanced: 3, eco: 2, sequential: 1 };
const { safeRead, locks } = require('./capabilities');
const finished = (j) => ['completed', 'cancelled'].includes(j.status);
const limit = (mode, free = os.freemem(), cores = os.availableParallelism()) =>
  mode === 'auto'
    ? Math.min(free < 768 * 1024 ** 2 ? 1 : free < 2 * 1024 ** 3 ? 2 : 4, cores)
    : modes[mode] || 1;
const wait = (message) => Object.assign(Error(message), { waiting: true });
class Journal {
  constructor(file, vault) {
    const { DatabaseSync } = require('node:sqlite');
    this.db = new DatabaseSync(file);
    this.vault = vault;
    this.cache = new WeakMap();
    this.ledger = new (require('./recovery').Ledger)(this);
    this.db.exec(
      'PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS job_steps(job TEXT, step INTEGER, payload TEXT NOT NULL,PRIMARY KEY(job,step)); CREATE TABLE IF NOT EXISTS job_events(seq INTEGER PRIMARY KEY,job TEXT,payload TEXT NOT NULL);CREATE INDEX IF NOT EXISTS job_events_by_job ON job_events(job,seq);PRAGMA user_version=2',
    );
  }
  list() {
    const jobs = [];
    for (const row of this.db.prepare('SELECT * FROM jobs').all())
      try {
        const j = JSON.parse(this.vault.open(row.payload));
        if (j.journal === 2) {
          const steps = this.db
            .prepare('SELECT payload FROM job_steps WHERE job=? ORDER BY step')
            .all(row.id)
            .map(({ payload }) => JSON.parse(this.vault.open(payload)));
          if (steps.length !== j.count || steps.some((x) => x.job !== row.id))
            throw Error('Incomplete checkpoint');
          j.steps = steps.map((x) => x.step);
          delete j.journal;
          delete j.count;
        }
        validate(j.steps);
        if (j.id === row.id) jobs.push(j);
      } catch {
        this.unreadable = true;
      }
    return jobs;
  }
  save(j) {
    j.checkpoint = require('./checkpoints').job(j);
    const { steps, ...header } = j;
    const previous = this.cache.get(j) || [],
      next = [];
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const update = this.db.prepare('INSERT OR REPLACE INTO job_steps VALUES(?,?,?)');
      const event = this.db.prepare('INSERT INTO job_events(job,payload) VALUES(?,?)');
      for (const s of steps) {
        const payload = JSON.stringify({ job: j.id, step: s });
        const digest = createHash('sha256').update(payload).digest('base64');
        next.push(digest);
        if (previous[s.id] === digest) continue;
        update.run(j.id, s.id, this.vault.seal(payload));
        event.run(
          j.id,
          this.vault.seal(
            JSON.stringify({
              at: Date.now(),
              step: s.id,
              operationId: s.operationId,
              status: s.status,
              committed: !!s.committed,
              verified: !!s.evidence,
            }),
          ),
        );
      }
      this.db.prepare('DELETE FROM job_steps WHERE job=? AND step>=?').run(j.id, steps.length);
      this.db
        .prepare(
          'DELETE FROM job_events WHERE job=? AND seq <= (SELECT seq FROM job_events WHERE job=? ORDER BY seq DESC LIMIT 1 OFFSET 512)',
        )
        .run(j.id, j.id);
      this.db
        .prepare('INSERT OR REPLACE INTO jobs VALUES (?,?)')
        .run(j.id, this.vault.seal(JSON.stringify({ ...header, journal: 2, count: steps.length })));
      this.db.exec('COMMIT');
      this.cache.set(j, next);
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  remove(id) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const table of ['job_events', 'job_steps'])
        this.db.prepare('DELETE FROM ' + table + ' WHERE job=?').run(id);
      this.db.prepare('DELETE FROM jobs WHERE id=?').run(id);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  close() {
    this.db.close();
  }
}
function recover(j, automatic) {
  if (j.status === 'completed') return;
  if (j.interrupted) {
    j.status = 'queued';
    delete j.interrupted;
  }
  // A cancelled job can still have an in-flight write in the last checkpoint.
  const resume = automatic && ['running', 'queued'].includes(j.status);
  for (const s of j.steps) {
    delete s.uncovered;
    if (s.status === 'running' || s.status === 'approval') {
      if (s.committed) {
        s.status = 'uncertain';
        s.error = 'Check the destination. This action will not be repeated.';
      } else if (safeRead(s) && resume) s.status = 'queued';
      else {
        s.status = 'waiting';
        s.error = 'Review before resuming.';
      }
    } else if (s.status === 'queued' && !safeRead(s)) {
      s.status = 'waiting';
      s.error = 'Resume to confirm pending work.';
    }
  }
  if (!finished(j) && j.status !== 'paused') j.status = resume ? 'queued' : 'paused';
}
class Scheduler {
  constructor({
    settings,
    library,
    mcp,
    run,
    store,
    notify = () => {},
    done = () => {},
    blocked = () => false,
    dispose = () => {},
    now = Date.now,
  }) {
    Object.assign(this, { settings, library, mcp, run, store, notify, done, blocked, dispose, now });
    this.jobs = new Map();
    this.active = new Map();
    this.resources = new Set();
    this.approvals = new Map();
    this.warning = '';
    this.suspended = false;
    this.serial = 0;
    this.attach(store);
  }
  attach(store) {
    this.store = store;
    for (const j of store?.list() || []) {
      recover(j, this.settings.recovery !== false);
      // Old pending product requests must be rechecked with the current
      // matching rules. Preserve every confirmed or uncertain delivery.
      if (!finished(j) && !j.steps.some((s) => s.tool === 'send' && s.committed)) {
        for (const s of j.steps.filter((x) => x.tool === 'shop')) {
          if (s.output?.opts && Object.hasOwn(s.output.opts, 'edition')) {
            delete s.output;
            delete s.index;
            for (const x of j.steps.filter((x) => x === s || x.data.price === s.id)) {
              delete x.output;
              delete x.draft;
              x.status = 'waiting';
              x.error = 'Resume to check current prices.';
            }
            j.status = 'paused';
          } else if (s.status === 'waiting' && s.error?.includes('→ Connections'))
            s.error = 'Resume to check current prices.';
        }
      }
      this.jobs.set(j.id, j);
    }
    if (store?.unreadable) this.warning = 'Some encrypted jobs could not be read on this device.';
  }
  list() {
    return [...this.jobs.values()]
      .filter(
        (j) =>
          !!j.privateSession === !!this.private &&
          j.project === (this.settings.project || 'Default') &&
          !j.hidden,
      )
      .sort((a, b) => b.created - a.created);
  }
  get busy() {
    return this.active.size > 0 || this.list().some((j) => j.status === 'queued');
  }
  get(id) {
    const j = this.jobs.get(id);
    if (!j || !!this.private !== !!j.privateSession || j.project !== (this.settings.project || 'Default'))
      throw Error('Select a task in this project.');
    return j;
  }
  save(j) {
    if (this.store && !j.temporary)
      try {
        this.store.save(j);
      } catch {
        this.warning = 'Checkpoint failed. External changes paused until storage recovers.';
        j.storageFault = true;
        this.notify();
        return false;
      }
    delete j.storageFault;
    this.notify();
  }
  references(d) {
    const l = this.library;
    if (!l || l.workspace.private) return [];
    const fits = (x) =>
      d.rule
        ? !!require('./conditions').choose(d.rule, x)
        : new RegExp('\\b' + d.reuse + '\\b', 'i').test(x.title) ||
          x.kind === ({ calculator: 'sip', dashboard: 'table' }[d.reuse] || d.reuse);
    if (l.active && (d.rule || fits(l.active))) return [l.active];
    if (this.settings.useMemory === false) return [];
    if (d.reuse) return l.list().filter(fits).slice(0, 10);
    const candidates = [],
      seen = new Set();
    for (const job of this.list()) {
      for (const step of job.steps) {
        if (step.status !== 'completed' || !step.evidence) continue;
        const refs = step.output?.artifacts || [
          { id: step.output?.artifactId, version: step.output?.version },
        ];
        for (const { id, version } of refs) {
          if (!id || seen.has(id)) continue;
          seen.add(id);
          const doc = l.data(id).at(-1);
          if (doc && doc.version === version && fits(doc)) candidates.push(doc);
          if (candidates.length === 10) return candidates;
        }
      }
    }
    return candidates;
  }
  branch(text) {
    const m = text
      .trim()
      .match(
        /^(pause|stop|cancel|resume|retry) (?:only )?(?:the )?(research|calendar|browser|studio|branch \d+)(?: branch)?[.!]?$/i,
      );
    if (!m) return;
    const op = m[1].toLowerCase(),
      name = m[2].toLowerCase();
    const resume = ['resume', 'retry'].includes(op);
    const matches = [];
    for (const j of this.list()) {
      if (j.saved || ['completed', 'cancelled', 'paused'].includes(j.status)) continue;
      const groups = new Set(
        j.steps
          .filter((s) => s.tool === name || s.data.scope === name || name === 'branch ' + (s.group + 1))
          .map((s) => s.group),
      );
      for (const group of groups) {
        const steps = j.steps.filter(
          (s) => s.group === group && s.status !== 'completed' && s.status !== 'cancelled',
        );
        if (
          steps.some((s) =>
            resume
              ? ['waiting', 'failed'].includes(s.status)
              : ['queued', 'running', 'approval', 'waiting'].includes(s.status),
          )
        )
          matches.push({ j, steps });
      }
    }
    if (!matches.length) return;
    if (matches.length > 1) return 'Several branches match. Choose a branch number in one active request.';
    const { j, steps } = matches[0];
    if (steps.some((s) => s.committed || s.status === 'uncertain'))
      return 'Verify the pending change before changing this branch.';
    if (resume && steps.some((s) => s.need || s.tool === 'clarify' || this.active.has(j.id + '/' + s.id)))
      return 'Resolve the open question or wait for the branch to stop first.';
    for (const s of steps) {
      if (resume) {
        if (s.status === 'waiting' || s.status === 'failed') {
          s.status = 'queued';
          delete s.error;
        }
        delete s.branchHold;
      } else {
        s.branchHold = op === 'pause' ? 'waiting' : 'cancelled';
        this.active.get(j.id + '/' + s.id)?.controller.abort();
        s.status = s.branchHold;
        s.error = op === 'pause' ? 'Branch paused.' : 'Branch stopped.';
      }
    }
    j.status = 'queued';
    this.save(j);
    this.pump();
    return resume
      ? 'Branch resumed.'
      : op === 'pause'
        ? 'Branch paused.'
        : 'Branch stopped. Dependent steps are on hold.';
  }
  prepare(text) {
    const j = require('./autonomy').prepare(build(text, this.settings, this.mcp), this.settings);
    const d = j.steps[0].data;
    if (
      (d.reuse || (d.rule && require('./conditions').needsTable(d.rule))) &&
      this.settings.projectTools !== false &&
      !this.private
    ) {
      const matches = this.references(d);
      if (matches.length === 1)
        d.reference = {
          id: matches[0].id,
          version: matches[0].version,
          implicit: matches[0] !== this.library.active,
        };
      else if (matches.length)
        d.options = matches.map(({ id, title, version }, index) => ({
          key: { id, version, implicit: true },
          label: index + 1 + '. ' + title.slice(0, 65) + ' · v' + version,
        }));
    }
    return j;
  }
  submit(text, opts = {}) {
    const j = this.prepare(text);
    j.created = this.now();
    if (opts.saved) j.status = 'paused';
    j.saved = !!opts.saved;
    j.follow = !!opts.follow;
    j.voice = !!opts.voice;
    j.temporary = !this.store || !!this.private;
    if (this.private) j.privateSession = true;
    this.jobs.set(j.id, j);
    this.save(j);
    this.pump();
    return j;
  }
  pump() {
    if (this.suspended || this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.dispatch();
    });
  }
  dispatch() {
    if (this.suspended || this.blocked()) return;
    const cap = this.settings.background === false ? 1 : limit(this.settings.jobMode);
    const candidates = this.list().filter((j) => ['running', 'queued'].includes(j.status));
    for (const j of candidates) this.settle(j);
    while (this.active.size < cap) {
      const ready = candidates
        .filter((j) => ['running', 'queued'].includes(j.status))
        .sort(
          (a, b) =>
            (a.turn || 0) - a.priority * 3 - ((b.turn || 0) - b.priority * 3) || a.created - b.created,
        );
      let chosen;
      for (const j of ready) {
        if (j.follow && !j.reviewed && this.running(j)) continue;
        const until = j.budget;
        const s = j.steps.find(
          (s) =>
            !this.active.has(j.id + '/' + s.id) &&
            s.id < until &&
            s.status === 'queued' &&
            s.deps.every(
              (i) => j.steps[i].status === 'completed' && j.steps[i].output?.status !== 'running',
            ) &&
            !locks(s, j).some((k) => this.resources.has(k)),
        );
        if (s) {
          chosen = [j, s];
          break;
        }
      }
      if (!chosen) break;
      const [j, s] = chosen;
      j.turn = ++this.serial;
      void this.start(j, s);
    }
  }
  resolveScan(result) {
    const expired = result?.status === 'expired';
    if (
      !result?.scanId ||
      (!expired && (!result.verified || !['completed', 'failed', 'cancelled'].includes(result.status)))
    )
      return;
    for (const j of this.jobs.values()) {
      if (j.status === 'cancelled') continue;
      const s = j.steps.find(
        (x) =>
          x.status === 'completed' && x.output?.status === 'running' && x.output.scanId === result.scanId,
      );
      if (!s) continue;
      s.output = { ...result, private: true };
      if (result.status === 'completed') s.evidence = 'matching Defender completion event';
      else {
        s.status = expired ? 'uncertain' : 'failed';
        s.error = result.text;
        if (j.status === 'completed') j.status = expired ? 'waiting' : 'failed';
      }
      j.outcome = require('./evidence').outcome(j);
      if (this.save(j) === false) j.status = 'paused';
    }
    this.pump();
  }
  settle(j) {
    if (!['running', 'queued'].includes(j.status)) return;
    // An unrecognized clause could constrain an earlier action. Require a
    // revision of the workflow before starting any other branch.
    const unclear = j.steps.find((s) => s.tool === 'clarify');
    if (unclear && j.scopedClarification) {
      for (const step of j.steps)
        if (step.tool === 'clarify') {
          step.status = 'waiting';
          step.error = step.data.reason;
        }
    } else if (unclear) {
      unclear.status = 'waiting';
      unclear.error = unclear.data.reason;
      j.status = 'waiting';
      this.save(j);
      this.done(j);
      return;
    }
    if (j.steps.some((s) => ['approval', 'running'].includes(s.status))) return;
    const first = j.steps.findIndex((s) => s.status !== 'completed');
    if (
      first >= 0 &&
      first < j.budget &&
      j.steps.some(
        (s) =>
          s.id < j.budget && s.status === 'queued' && s.deps.every((i) => j.steps[i].status === 'completed'),
      )
    )
      return;
    if (first >= j.budget) {
      j.steps[first].status = 'waiting';
      j.steps[first].error = 'Resume to extend the step budget.';
    }
    j.status =
      first < 0
        ? 'completed'
        : j.steps.some((s) => s.need && s.status === 'waiting')
          ? 'waiting'
          : j.steps.some((s) => s.status === 'failed')
            ? 'failed'
            : 'waiting';
    j.outcome = require('./evidence').outcome(j);
    this.save(j);
    this.done(j);
  }
  async start(j, s) {
    const controller = new AbortController(),
      { signal } = controller;
    const key = j.id + '/' + s.id,
      held = locks(s, j);
    this.active.set(key, { controller, j, s });
    for (const k of held) this.resources.add(k);
    s.started = this.now();
    let deadline,
      expired = false;
    const arm = () => {
      if (j.version === 2)
        deadline = setTimeout(
          () => {
            expired = true;
            controller.abort();
          },
          Math.max(1, 600000 - (j.elapsed || 0) - (this.now() - s.started) + (s.approvalTime || 0)),
        );
    };
    arm();
    s.status = 'running';
    j.status = 'running';
    delete s.error;
    delete s.evidence;
    delete s.need;
    delete s.choices;
    delete s.form;
    delete s.questionId;
    delete s.stage;
    delete s.diagnosis;
    this.save(j);
    const check = () => {
      signal.throwIfAborted();
      if (j.version === 2 && this.settings.autonomy === false)
        throw wait('Autonomous execution is off. Enable it to resume.');
      if (j.project !== (this.settings.project || 'Default') || this.suspended)
        throw wait('Resume in the original project.');
      for (const k of registry[s.tool])
        if (this.settings[k] === false) throw wait('Enable ' + k + ' in Permissions, then resume.');
    };
    const confirm = (message, preview, image) => {
      check();
      if (this.settings.access === 'full') return Promise.resolve(true);
      return new Promise((resolve) => {
        const id = randomUUID();
        clearTimeout(deadline);
        const opened = this.now();
        const finish = (ok) => {
          if (!this.approvals.delete(id)) return;
          clearTimeout(timer);
          s.approvalTime = (s.approvalTime || 0) + this.now() - opened;
          arm();
          signal.removeEventListener('abort', deny);
          if (ok) {
            try {
              check();
            } catch {
              ok = false;
            }
          }
          if (!signal.aborted) s.status = 'running';
          this.notify();
          resolve(ok);
        };
        const deny = () => finish(false);
        const timer = setTimeout(deny, 300000);
        signal.addEventListener('abort', deny, { once: true });
        this.approvals.set(id, { id, job: j.id, step: s.id, message, preview, image, finish });
        s.status = 'approval';
        this.notify();
      });
    };
    try {
      check();
      if (j.version === 2 && j.elapsed >= 600000)
        throw wait('Active execution limit reached. Resume to extend.');
      if (j.follow && !j.reviewed) {
        if (!(await confirm('Continue this follow-up?', j.query))) {
          if (!signal.aborted) j.status = 'paused';
          throw wait('Follow-up declined.');
        }
        j.reviewed = true;
      }
      const recoveryStart = this.now();
      for (let n = 1; n <= 3; n++) {
        check();
        s.attempts = (s.attempts || 0) + 1;
        try {
          const result = await this.run(j, s, {
            signal,
            check,
            confirm,
            stage: (label) => {
              if (!signal.aborted) {
                s.stage = label;
                this.notify();
              }
            },
            commit: (intent) => {
              check();
              if (s.committed) return;
              if (
                !this.store &&
                !j.privateSession &&
                this.settings.autonomy &&
                ['send', 'mcp', 'monitor'].includes(s.tool)
              )
                throw wait('Unlock secure task storage before making external changes.');
              if (s.tool === 'send' && intent?.family === 'discord') s.intent = intent;
              s.operationId ||= randomUUID();
              s.committed = true;
              if (this.save(j) === false) {
                delete s.committed;
                throw wait('Checkpoint unavailable. Nothing was dispatched. Resume after restoring storage.');
              }
            },
          });
          if (s.tool === 'plan') {
            check();
            if (!Array.isArray(result?.expansion) || !result.expansion.length || j.steps.length !== 1)
              throw wait('Plan changed. Please revise this request.');
            validate([s, ...result.expansion]);
            j.steps.push(...result.expansion);
            delete result.expansion;
          }
          if (result && hasSecret(JSON.stringify(result))) throw Error('A sensitive result was withheld.');
          if (result?.status === 'partial' && result.artifacts?.length) {
            s.output = result;
            throw wait(result.text);
          }
          if (result?.failed || result?.verified === false)
            throw Error(result.text || 'The result was not verified.');
          if (result) s.evidence = require('./evidence').proof(s, result);
          if (result?.status === 'accepted' && j.steps.some((step) => step.deps.includes(s.id)))
            throw wait('The server acknowledged the action. Verify the destination before continuing.');
          if (result?.receipt && s.tool === 'send') {
            s.receipt = result.receipt;
            s.status = 'completed';
            s.output = result;
            break;
          }
          check();
          if (!result?.text || result.failed || result.verified === false)
            throw Error(result?.text || 'No verified result.');
          if (s.committed && s.tool === 'send') throw Error('No receipt. Check delivery first.');
          if (s.tool === 'mcp' && s.committed && (!result.verified || !result.evidence))
            throw Error('No authoritative receipt.');
          if (
            (j.version === 2 || (s.committed && s.intent)) &&
            !s.evidence &&
            s.tool !== 'ask' &&
            !['running', 'accepted'].includes(result.status)
          )
            throw wait('The expected outcome could not be verified.');
          s.output = result;
          s.status = 'completed';
          break;
        } catch (e) {
          if (
            signal.aborted ||
            s.committed ||
            !safeRead(s) ||
            this.settings.recovery === false ||
            !require('./recovery').retryable(e, s, n, this.now() - recoveryStart)
          )
            throw e;
          s.recoveries = [
            ...(s.recoveries || []),
            { at: this.now(), attempt: n, reason: e.status >= 500 ? 'server' : 'connection' },
          ].slice(-4);
          this.save(j);
          s.stage = 'Retrying · ' + (n + 1) + ' of 3';
          this.notify();
          await delay(500 * 2 ** (n - 1), undefined, { signal });
        }
      }
    } catch (e) {
      if (e.rejected) delete s.committed;
      s.diagnosis = require('./recovery').diagnose(e);
      if (e.manual && !s.committed) e.waiting = true;
      if (e.need && !signal.aborted && !s.committed) {
        s.questionId = randomUUID();
        s.need = e.need;
        s.form = e.form;
        s.choices = e.choices || [];
      }
      s.status = s.committed ? 'uncertain' : signal.aborted ? 'queued' : e.waiting ? 'waiting' : 'failed';
      s.error =
        s.status === 'uncertain'
          ? (e.manual && !hasSecret(e.message)
              ? String(e.message).slice(0, 250)
              : 'Outcome unknown. ' + s.diagnosis.advice) + ' I won’t repeat this automatically.'
          : hasSecret(e.message)
            ? 'Check the connection.'
            : String(e.message).slice(0, 360);
    } finally {
      clearTimeout(deadline);
      if (j.version === 2) {
        j.elapsed = (j.elapsed || 0) + Math.max(0, this.now() - s.started - (s.approvalTime || 0));
        delete s.approvalTime;
        if ((expired || j.elapsed >= 600000) && s.status === 'queued') {
          s.status = 'waiting';
          s.error = 'Active execution limit reached. Resume to extend.';
        }
      }
      delete s.stage;
      delete s.uncovered;
      if (s.branchHold && !s.committed && s.status !== 'completed') s.status = s.branchHold;
      this.active.delete(key);
      for (const k of held) this.resources.delete(k);
      if (j.status === 'cancelled' && !this.running(j)) this.dispose(j);
      this.save(j);
      if (j.interrupted && !this.suspended && !this.running(j)) this.wake();
      else this.pump();
    }
  }
  running(j) {
    return [...this.active.values()].some((a) => a.j === j);
  }
  stop(j, status) {
    j.status = status;
    delete j.interrupted;
    for (const a of this.active.values()) if (a.j === j) a.controller.abort();
    if (status === 'cancelled' && !this.running(j)) this.dispose(j);
    this.save(j);
  }
  suspend() {
    this.suspended = true;
    for (const j of this.list())
      if (['queued', 'running'].includes(j.status)) {
        this.stop(j, 'paused');
        j.interrupted = true;
        this.save(j);
      }
  }
  wake() {
    this.suspended = false;
    for (const j of this.list())
      if (j.interrupted && !this.running(j)) {
        delete j.interrupted;
        j.status = 'queued';
        recover(j, this.settings.recovery !== false);
        this.save(j);
      }
    this.pump();
  }
  control({ op, id, text, step }) {
    if (op === 'stopAll') {
      for (const j of this.list()) if (!finished(j) && !j.saved) this.stop(j, 'cancelled');
      return;
    }
    const j = this.get(id);
    if (op === 'repeat') {
      if (this.running(j) || (!finished(j) && !j.saved)) throw Error('Finish the current task first.');
      if (j.steps.some((s) => s.status === 'uncertain'))
        throw Error('Check the destination before starting a new task.');
      return this.submit(j.query);
    }
    if (op === 'delete' && !this.running(j) && !['queued', 'running'].includes(j.status)) {
      this.store?.remove(id);
      this.jobs.delete(id);
      this.dispose(j);
      this.notify();
      return;
    }
    if (finished(j)) throw Error('This task already ended.');
    if (op === 'cancel' || op === 'pause') return this.stop(j, op === 'pause' ? 'paused' : 'cancelled');
    if (op === 'priority') {
      j.priority = j.priority ? 0 : 1;
      this.save(j);
      this.pump();
      return;
    }
    if (this.running(j)) throw Error('Pause and wait for active steps to stop first.');
    if (op === 'skip') {
      const s = j.steps[step];
      if (
        !s ||
        s.committed ||
        !['waiting', 'failed'].includes(s.status) ||
        s.tool === 'clarify' ||
        j.steps.some((x) => x.deps.includes(step))
      )
        throw Error('Only uncommitted steps with no dependent work can be skipped.');
      s.status = 'completed';
      s.output = { status: 'skipped', text: 'Skipped by request.' };
      delete s.evidence;
      delete s.error;
      delete s.need;
      j.status = 'queued';
    } else if (op === 'edit') {
      const revised = this.prepare(text);
      const past = j.steps.filter(
        (s) =>
          s.tool !== 'plan' &&
          s.status === 'completed' &&
          (s.tool !== 'recipient' ||
            j.steps.some((a) => a.tool === 'send' && a.data.person === s.id && a.status === 'completed')),
      );
      if (j.steps.some((s) => s.status === 'uncertain'))
        throw Error('Verify the uncertain action before creating a new task.');
      for (const s of past) {
        const updated = revised.steps[s.id];
        if (
          !updated ||
          updated.tool !== s.tool ||
          JSON.stringify(updated.data) !== JSON.stringify(s.data) ||
          String(updated.deps) !== String(s.deps)
        )
          throw Error('Keep completed steps unchanged or start a new job.');
        revised.steps[s.id] = s;
      }
      delete j.amendment;
      delete j.watch;
      j.scopedClarification = revised.scopedClarification;
      j.version = revised.version;
      j.objective = revised.objective;
      j.revision = (j.revision || 0) + 1;
      j.query = revised.query;
      j.steps = revised.steps;
      j.status = 'paused';
      j.reviewed = false;
    } else if (op === 'resume') {
      if (j.elapsed >= 600000) j.elapsed = 0;
      for (const s of j.steps) {
        if (
          !s.branchHold &&
          ['waiting', 'failed'].includes(s.status) &&
          !s.committed &&
          (step === undefined || step === s.id)
        )
          s.status = 'queued';
      }
      if (j.steps.findIndex((s) => s.status !== 'completed') >= j.budget) j.budget += 256;
      j.status = 'queued';
      j.saved = false;
      delete j.interrupted;
    } else throw Error('Unknown job action.');
    this.save(j);
    this.pump();
  }
}
module.exports = { Scheduler, Journal, recover, wait, limit, modes, locks };
