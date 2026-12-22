'use strict';
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { build, validate, registry } = require('./planner');
const { hasSecret } = require('./tasks');

const modes = { auto: 4, performance: 8, balanced: 3, eco: 2, sequential: 1 };
const safeRead = (s) =>
  ['shop', 'verify', 'research', 'recipient'].includes(s.tool) ||
  (s.tool === 'mcp' && s.data.candidates?.length > 0 && s.data.candidates.every((r) => r.effect === 'read'));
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
    this.db.exec(
      'PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, payload TEXT NOT NULL); PRAGMA user_version=1',
    );
  }
  list() {
    const jobs = [];
    for (const row of this.db.prepare('SELECT * FROM jobs').all())
      try {
        const j = JSON.parse(this.vault.open(row.payload));
        validate(j.steps);
        if (j.id === row.id) jobs.push(j);
      } catch {
        this.unreadable = true;
      }
    return jobs;
  }
  save(j) {
    j.checkpoint = require('./checkpoints').job(j);
    this.db.prepare('INSERT OR REPLACE INTO jobs VALUES (?,?)').run(j.id, this.vault.seal(JSON.stringify(j)));
  }
  remove(id) {
    this.db.prepare('DELETE FROM jobs WHERE id=?').run(id);
  }
  close() {
    this.db.close();
  }
}
function locks(s, j) {
  const type = s.data.scope;
  if (s.tool === 'send') return ['messaging'];
  if (['shop', 'research'].includes(s.tool) && s.data.launch !== undefined)
    return ['search/' + j.id + '/' + s.group];
  if (['launch', 'cleanup'].includes(s.tool) || ['browser', 'sequence', 'routine'].includes(type))
    return ['browser', 'input'];
  if (['desktop', 'vision'].includes(type)) return ['input'];
  if (['studio', 'workspace', 'saveNote'].includes(type) || s.data.source !== undefined || s.data.format)
    return ['project'];
  return [];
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
    mcp,
    run,
    store,
    notify = () => {},
    done = () => {},
    blocked = () => false,
    dispose = () => {},
    now = Date.now,
  }) {
    Object.assign(this, { settings, mcp, run, store, notify, done, blocked, dispose, now });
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
        this.warning = 'Task storage unavailable. New work is in memory only.';
        j.temporary = true;
        try {
          this.store.remove(j.id);
        } catch {}
      }
    this.notify();
  }
  submit(text, opts = {}) {
    const j = build(text, this.settings, this.mcp);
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
        const first = j.steps.findIndex((s) => s.status !== 'completed');
        const until = Math.min(j.budget, (Math.floor(first / 32) + 1) * 32);
        const s = j.steps.find(
          (s) =>
            !this.active.has(j.id + '/' + s.id) &&
            s.id < until &&
            s.status === 'queued' &&
            s.deps.every((i) => j.steps[i].status === 'completed') &&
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
  settle(j) {
    if (!['running', 'queued'].includes(j.status)) return;
    // An unrecognized clause could constrain an earlier action. Require a
    // revision of the workflow before starting any other branch.
    const unclear = j.steps.find((s) => s.tool === 'clarify');
    if (unclear) {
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
          s.id < Math.min(j.budget, (Math.floor(first / 32) + 1) * 32) &&
          s.status === 'queued' &&
          s.deps.every((i) => j.steps[i].status === 'completed'),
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
    s.status = 'running';
    j.status = 'running';
    delete s.error;
    delete s.evidence;
    delete s.need;
    delete s.choices;
    delete s.form;
    delete s.questionId;
    delete s.stage;
    this.save(j);
    const check = () => {
      signal.throwIfAborted();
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
        const finish = (ok) => {
          if (!this.approvals.delete(id)) return;
          clearTimeout(timer);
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
      if (j.follow && !j.reviewed) {
        if (!(await confirm('Continue this follow-up?', j.query))) {
          if (!signal.aborted) j.status = 'paused';
          throw wait('Follow-up declined.');
        }
        j.reviewed = true;
      }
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
            commit: () => {
              check();
              s.committed = true;
              this.save(j);
            },
          });
          if (result && hasSecret(JSON.stringify(result))) throw Error('A sensitive result was withheld.');
          if (result?.failed || result?.verified === false)
            throw Error(result.text || 'The result was not verified.');
          if (result) s.evidence = require('./evidence').proof(s, result);
          if (result?.receipt) {
            s.receipt = result.receipt;
            s.status = 'completed';
            s.output = result;
            break;
          }
          check();
          if (!result?.text || result.failed || result.verified === false)
            throw Error(result?.text || 'No verified result.');
          if (s.committed && s.tool === 'send') throw Error('No receipt. Check delivery first.');
          s.output = result;
          s.status = 'completed';
          break;
        } catch (e) {
          if (
            signal.aborted ||
            s.committed ||
            !safeRead(s) ||
            n === 3 ||
            !(e.unavailable || e.status >= 500 || /timed out|ECONNRESET|HTTP 50\d/.test(e.message))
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
      if (e.need && !signal.aborted && !s.committed) {
        s.questionId = randomUUID();
        s.need = e.need;
        s.form = e.form;
        s.choices = e.choices || [];
      }
      s.status = s.committed ? 'uncertain' : signal.aborted ? 'queued' : e.waiting ? 'waiting' : 'failed';
      s.error =
        s.status === 'uncertain'
          ? 'Outcome unknown. Verify manually before starting another action.'
          : hasSecret(e.message)
            ? 'Check the connection.'
            : String(e.message).slice(0, 360);
    } finally {
      delete s.stage;
      delete s.uncovered;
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
    if (op === 'edit') {
      const revised = build(text, this.settings, this.mcp);
      const past = j.steps.filter(
        (s) =>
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
      j.query = revised.query;
      j.steps = revised.steps;
      j.status = 'paused';
      j.reviewed = false;
    } else if (op === 'resume') {
      for (const s of j.steps) {
        if (['waiting', 'failed'].includes(s.status) && !s.committed && (step === undefined || step === s.id))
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
