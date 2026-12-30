'use strict';
const { randomUUID } = require('node:crypto');
const { Browser } = require('./browser');
const { plan, execute } = require('./router');
const { Library, enabled } = require('./library');
const { contextual } = require('./flows');
const { compare, shopping, verify, Discord, marketFor } = require('./connectors');
const { publicFile, publicUrl, links } = require('./research');
const { Scheduler, Journal, wait, modes } = require('./jobs');
const { hasSecret } = require('./tasks');
const { catalog } = require('./models');
const path = require('node:path');
const questions = require('./questions');
const { question, answer, choicesFor } = require('./dialogue');

// Preserve the original session key for the first branch and older jobs.
function branchWindow(job, group) {
  return group ? { id: job.id + '/' + group } : job;
}
class Windows {
  constructor(options = {}) {
    this.options = options;
    this.sessions = new Map();
  }
  async launch(j, channel, signal) {
    const previous = this.sessions.get(j.id);
    if (previous?.engine.isConnected()) return previous;
    const { chromium } = require('playwright-core');
    const open = (name) =>
      chromium.launch({ channel: name, headless: false, timeout: 15000, ...this.options });
    let engine;
    try {
      engine = await open(channel === 'chrome' ? 'chrome' : 'msedge');
    } catch {
      if (channel !== 'browser') throw wait('Install ' + channel + ' or edit the browser step.');
      signal.throwIfAborted();
      engine = await open('chrome').catch(() => {
        throw wait('Install Edge or Chrome first.');
      });
    }
    try {
      signal.throwIfAborted();
      const context = await engine.newContext({ acceptDownloads: false, viewport: null });
      await context.addInitScript(() => {
        window.__jarvisEdited = false;
        for (const type of ['input', 'change', 'keydown', 'pointerdown'])
          addEventListener(
            type,
            (e) => {
              if (e.isTrusted) window.__jarvisEdited = true;
            },
            true,
          );
      });
      const browser = new Browser({ profileDir: '.' });
      browser.context = context;
      const page = await context.newPage();
      signal.throwIfAborted();
      const session = { engine, browser, page, owned: new Map([[page, page.url()]]) };
      context.setDefaultTimeout(6000);
      context.setDefaultNavigationTimeout(15000);
      this.sessions.set(j.id, session);
      engine.on('disconnected', () => {
        if (this.sessions.get(j.id) === session) this.sessions.delete(j.id);
      });
      return session;
    } catch (e) {
      await engine.close();
      throw e;
    }
  }
  async search(j, query, signal) {
    const session = this.sessions.get(j.id);
    if (!session) return [];
    const p = session.page;
    if (p.isClosed() || p.url() !== session.owned.get(p) || (await p.evaluate(() => !!window.__jarvisEdited)))
      throw wait('The search tab changed. Resume after restoring the page.');
    signal.throwIfAborted();
    await p.goto('https://www.google.com/search?q=' + encodeURIComponent(query), {
      waitUntil: 'domcontentloaded',
      timeout: 15000,
    });
    signal.throwIfAborted();
    const url = p.url();
    const html = await p.content();
    signal.throwIfAborted();
    if (p.url() !== url || (await p.evaluate(() => window.__jarvisEdited !== false)))
      throw wait('The search tab changed. Review it before continuing.');
    signal.throwIfAborted();
    session.owned.set(p, url);
    return links(html, url);
  }
  async close(j, signal) {
    const sessions = [...this.sessions.entries()]
      .filter(([key]) => key === j.id || key.startsWith(j.id + '/'))
      .map(([, session]) => session);
    if (!sessions.length) return { text: 'No tracked job tabs to close.' };
    let closed = 0,
      kept = 0;
    for (const session of sessions) {
      for (const [page, url] of session.owned) {
        signal?.throwIfAborted();
        if (page.isClosed()) continue;
        if (
          page.url() !== url ||
          (await page
            .evaluate(
              () =>
                window.__jarvisEdited !== false ||
                !!document.querySelector('input[type=file], [contenteditable=true], iframe') ||
                [...document.querySelectorAll('input, textarea, option')].some((field) =>
                  field instanceof HTMLOptionElement
                    ? field.selected !== field.defaultSelected
                    : field.value !== field.defaultValue ||
                      (field instanceof HTMLInputElement && field.checked !== field.defaultChecked),
                ),
            )
            .catch(() => true))
        ) {
          kept++;
          continue;
        }
        signal?.throwIfAborted();
        if (page.url() !== url) {
          kept++;
          continue;
        }
        await page.close().catch(() => {});
        page.isClosed() ? closed++ : kept++;
      }
      if (!session.browser.context.pages().length) await session.engine.close().catch(() => {});
    }
    return {
      verified: true,
      evidence: 'tab state inspected',
      text: closed + ' job tabs closed. ' + kept + ' changed or editable tabs preserved.',
    };
  }
}

class Agent {
  constructor(options) {
    Object.assign(this, options);
    this.windows = options.windows || new Windows();
    this.discord = options.discord || new Discord(() => this.vault.open(this.settings.discordKey));
    this.compare = options.compare || compare;
    this.verify = options.verify || verify;
    let store = options.store;
    if (!store && options.dataDir)
      try {
        this.vault.seal('check');
        store = new Journal(path.join(options.dataDir, 'tasks.sqlite'), this.vault);
      } catch {}
    this.queue = new Scheduler({
      ...options,
      store,
      run: (...a) => this.run(...a),
      // Stop cancels pending cleanup too. Leave any open windows for the user.
    });
  }
  contacts() {
    try {
      return this.settings.contacts ? JSON.parse(this.vault.open(this.settings.contacts)) : [];
    } catch {
      this.queue.warning = 'Re-connect Discord to restore contact access.';
      return [];
    }
  }
  snapshot(compact = false) {
    const queue = this.queue;
    const all = queue.list();
    // Do not transfer the entire private journal on each progress tick.
    const jobs = compact
      ? all.filter((j, i) => i === 0 || (!j.saved && !['completed', 'cancelled'].includes(j.status)))
      : all;
    return {
      project: this.settings.project,
      warning:
        queue.warning || (!queue.store ? 'Secure task storage unavailable. Jobs are in memory only.' : ''),
      jobs: jobs.map((j) => ({
        ...j,
        steps: j.steps.map((s) => (s.need ? { ...s, options: choicesFor(j, s).map((x) => x.label) } : s)),
      })),
      contacts: this.contacts(),
      connected: !!this.settings.discordKey,
    };
  }
  async control(arg) {
    const { settings: p, queue: q } = this;
    if (arg.op === 'list') {
      if (!q.store && !q.jobs.size && this.dataDir) {
        try {
          this.vault.seal('check');
          q.attach(new Journal(path.join(this.dataDir, 'tasks.sqlite'), this.vault));
          q.wake();
        } catch {}
      }
      return this.snapshot(arg.compact);
    }
    if (arg.op === 'recheck') return this.recheck(arg.id, arg.step);
    if (arg.op === 'save') q.submit(arg.text, { saved: true });
    else if (arg.op === 'start') q.submit(arg.text);
    else if (arg.op === 'options') {
      if (!Object.hasOwn(modes, arg.mode)) throw Error('Choose a valid performance mode.');
      Object.assign(p, {
        autonomy: arg.autonomy === undefined ? p.autonomy : arg.autonomy === 'on',
        jobMode: arg.mode,
        jobCalls: Math.min(100, Math.max(1, Math.floor(+arg.calls || 12))),
        jobTokens: Math.min(500000, Math.max(1000, Math.floor(+arg.tokens || 60000))),
      });
      this.save();
      q.pump();
    } else if (arg.op === 'discord') {
      if (q.active.size) throw Error('Pause running tasks before changing Discord.');
      if (arg.remove) {
        p.discordKey = '';
        p.contacts = '';
      } else {
        if (!/^[\w.-]{20,256}$/.test(arg.key)) throw Error('Enter a Discord bot token.');
        p.discordKey = this.vault.seal(arg.key);
        p.contacts = '';
      }
      this.save();
    } else if (['contact', 'forgetContact'].includes(arg.op)) {
      if (q.active.size) throw Error('Pause running tasks before changing contacts.');
      const token = p.discordKey,
        original = p.contacts;
      const contacts = this.contacts().filter((c) => c.id !== arg.id);
      if (arg.op === 'contact') {
        enabled(p, 'messaging');
        enabled(p, 'cloud');
        const alias = String(arg.alias || '').trim();
        if (!p.discordKey || !alias || alias.length > 80 || hasSecret(alias))
          throw Error('Connect a bot and enter a contact alias.');
        const u = await this.discord.contact(String(arg.id), AbortSignal.timeout(12000));
        if (q.active.size || !p.messaging || !p.cloud || token !== p.discordKey || original !== p.contacts)
          throw Error('Try again when idle.');
        contacts.push({ ...u, alias });
      }
      p.contacts = this.vault.seal(JSON.stringify(contacts));
      this.save();
    } else if (arg.op === 'focusQuestion') {
      const j = q.get(arg.id),
        s = j.steps[arg.step];
      if (j.status !== 'waiting' || s?.status !== 'waiting' || !s.need || s.questionId !== arg.questionId)
        throw Error('This question has changed.');
      q.prompt = { id: j.id, step: s.id, questionId: s.questionId, until: Date.now() + 90000 };
    } else if (arg.op === 'fields') {
      const j = q.get(arg.id),
        s = j.steps[arg.step];
      if (
        !s?.form ||
        s.questionId !== arg.questionId ||
        j.status !== 'waiting' ||
        s.status !== 'waiting' ||
        s.committed ||
        q.running(j)
      )
        throw Error('This question has changed.');
      s.fields = questions.resolve(s.data, { ...s.partial, ...arg.values });
      q.prompt = null;
      q.control({ op: 'resume', id: j.id, step: s.id });
    } else if (arg.op === 'answer') {
      const j = q.get(arg.id),
        s = j.steps[arg.step];
      if (
        !s ||
        s.need !== arg.need ||
        s.questionId !== arg.questionId ||
        !Number.isInteger(arg.index) ||
        choicesFor(j, s)[arg.index]?.label !== arg.label
      )
        throw Error('That choice has changed.');
      answer(q, j, s, arg.index);
      q.prompt = null;
    } else if (arg.op === 'inspect') {
      const j = q.get(arg.id),
        output = j.steps[arg.step]?.output;
      if (!output?.artifactId) throw Error('Artifact not available.');
      enabled(p, 'projectTools');
      await this.show(this.library.select(output.artifactId));
    } else if (arg.op === 'source') {
      const j = q.get(arg.id),
        s = j.steps[arg.step];
      if (
        (j.status !== 'waiting' && j.status !== 'paused' && j.status !== 'failed') ||
        q.running(j) ||
        !s?.output?.sources?.[arg.index] ||
        j.steps.some((x) => x.tool === 'send' && x.committed)
      )
        throw Error('Pause before selecting an unsent source.');
      s.output.url = publicUrl(s.output.sources[arg.index]);
      for (const x of j.steps) if (x.tool === 'send' && x.data.source === s.id) delete x.draft;
      j.status = 'paused';
      q.save(j);
    } else if (arg.op === 'offer') {
      const j = q.get(arg.id),
        s = j.steps[arg.step];
      if (
        (j.status !== 'waiting' && j.status !== 'paused' && j.status !== 'failed') ||
        q.running(j) ||
        !s?.output?.rows ||
        j.steps.some((x) => x.tool === 'send' && (x.committed || x.receipt))
      )
        throw Error('Pause before changing an unsent offer.');
      if (!Number.isInteger(arg.index) || !s.output.rows[arg.index]) throw Error('Choose a listed offer.');
      if (arg.refresh) delete s.index;
      else s.index = arg.index;
      for (const x of j.steps) {
        if (x.data.price !== s.id && x !== s) continue;
        if (x === s && !arg.refresh) continue;
        delete x.output;
        delete x.error;
        delete x.draft;
        x.status = 'queued';
      }
      j.status = 'paused';
      q.save(j);
    } else q.control(arg);
    return this.snapshot(arg.compact);
  }
  async recheck(id, step) {
    const q = this.queue,
      j = q.get(id),
      s = j.steps[step];
    if (
      j.status !== 'waiting' ||
      !s?.intent ||
      s.status !== 'uncertain' ||
      q.running(j) ||
      q.suspended ||
      q.blocked()
    )
      throw Error('No matching interrupted operation.');
    const c = new AbortController(),
      stale = () =>
        j.status !== 'waiting' ||
        q.suspended ||
        q.running(j) ||
        q.blocked() ||
        q.jobs.get(id) !== j ||
        j.steps[step] !== s ||
        s.status !== 'uncertain' ||
        q.get(id) !== j;
    const key = this.settings.discordKey;
    const allowed = () =>
      !!key && key === this.settings.discordKey && this.settings.cloud && this.settings.messaging && !stale();
    const result =
      s.intent.family === 'discord'
        ? await this.discord.lookup(s.intent, c.signal, allowed)
        : await require('./recovery').reconcile(s.intent, {
            ...this.context(c.signal),
            signal: c.signal,
            settings: this.settings,
            blocked: stale,
          });
    if (!result || stale()) throw Error('The original state could not be confirmed. Nothing was repeated.');
    if (result.receipt) s.receipt = result.receipt;
    s.status = 'completed';
    s.output = result;
    s.evidence = result.evidence;
    delete s.error;
    delete s.diagnosis;
    j.status = 'queued';
    if (q.save(j) === false) {
      j.status = 'paused';
      throw Error('Checkpoint unavailable. Work is paused.');
    }
    q.pump();
    return this.snapshot(true);
  }
  model(j, s, c) {
    const m = Object.create(this.models);
    m.thread = null;
    m.ask = async (prompt, opts = {}) => {
      c.check();
      const size = Math.ceil((prompt.length + (opts.context?.length || 0)) / 3);
      if ((j.calls || 0) >= this.settings.jobCalls || (j.tokens || 0) + size > this.settings.jobTokens)
        throw wait('Model budget reached. Increase the allowance in Settings or shorten the request.');
      j.calls = (j.calls || 0) + 1;
      j.tokens = (j.tokens || 0) + size;
      if (catalog[opts.provider || this.settings.provider]?.agent) c.commit();
      const answer = await this.models.ask(prompt, { ...opts, isolated: true });
      j.tokens += Math.ceil(answer.text.length / 3);
      return answer;
    };
    return m;
  }
  async run(j, s, c) {
    const { signal, check, commit, confirm, stage } = c;
    const p = this.settings,
      d = s.data;
    let conditional;
    const reference = s.reference || d.reference;
    if (d.reuse || d.options || reference) {
      check();
      if (
        p.projectTools === false ||
        this.workspace.private ||
        ((d.options || reference?.implicit) && p.useMemory === false)
      )
        throw wait('Enable project access and memory to reuse earlier work.');
      if (!reference && d.options)
        throw question('savedDocument', 'Which saved document should I use?', d.options);
      if (d.reuse) {
        if (!reference) throw wait('Open the saved document in this project first.');
        const saved = this.library.data(reference.id).at(-1);
        if (saved?.version !== reference.version)
          throw wait('This document changed. Choose the latest version.');
        check();
        await this.show(this.library.select(reference.id), signal);
        return {
          text: 'Using ' + saved.title + ' · v' + saved.version,
          artifactId: saved.id,
          version: saved.version,
          private: true,
          verified: true,
          evidence: 'project document revision',
        };
      }
    }
    if (d.rule) {
      check();
      if (!p.autonomy) throw wait('Enable autonomous planning to check conditions.');
      let doc;
      if (require('./conditions').needsTable(d.rule)) {
        if (!reference || p.projectTools === false || this.workspace.private)
          throw wait('Open a project table and repeat the condition.');
        doc = new Library(this.workspace).data(reference.id).at(-1);
        if (doc?.version !== reference.version)
          throw wait('The source changed. Review the table and repeat the condition.');
      }
      if (doc) stage('Using ' + doc.title + ' · v' + doc.version);
      const decision = require('./conditions').choose(d.rule, doc);
      if (!decision) throw wait('Choose a table with one row per condition and matching units.');
      if (!decision.branch)
        return {
          text: 'Condition not met. No action taken.',
          private: true,
          verified: true,
          evidence: 'numeric comparison',
        };
      stage(decision.yes ? 'Condition met' : 'Using the alternative');
      const item = plan(decision.branch.text, 'offline', j.language);
      if (
        item.scope !== decision.branch.scope ||
        (item.action?.kind || item.action?.op || item.scope) !== decision.branch.action
      )
        throw wait('Review the selected action.');
      conditional = item;
    }
    if (s.tool === 'monitor') return require('./watches').start(j, s, c, this.queue);
    if (s.tool === 'plan') {
      const expansion = await require('./autonomy').expand(j, p, this.model(j, s, c), c);
      return { text: 'Plan ready.', verified: true, evidence: 'Validated dependencies', expansion };
    }
    const prior = j.steps
      .slice(0, s.id)
      .filter(
        (x) =>
          (j.version === 2 ? x.id === (j.steps[d.source]?.data.price ?? d.source) : x.group === s.group) &&
          x.status === 'completed',
      );
    const last = prior.length
      ? { ...prior.at(-1).output, query: prior.at(-1).data.text || prior.at(-1).title }
      : undefined;
    const library = new Library(this.workspace);
    if (s.tool === 'synthesis') {
      const sources = new Map(),
        bodies = [],
        numbers = new Map();
      for (const id of d.inputs) {
        const ref = j.steps[id]?.output;
        if (!ref?.artifactId || !s.deps.includes(id))
          throw wait('Source missing. Refresh the research first.');
        const a = library.select(ref.artifactId);
        if (a.version !== ref.version) throw wait('Sources changed. Please review the latest version.');
        for (const source of a.sources || []) {
          if (!sources.has(source.url)) numbers.set(source.url, sources.size + 1);
          sources.set(source.url, source);
        }
        const body = (a.body || '').replace(/\[(\d+)\]/g, (match, num) => {
          const n = numbers.get(a.sources?.[Number(num) - 1]?.url);
          return n ? '[' + n + ']' : match;
        });
        bodies.push(a.title + '\n' + body);
      }
      if (!sources.size) throw wait('No sources available to combine.');
      if (sources.size > 80) throw wait('More than 80 sources. Split the report to keep citations intact.');
      const rows = [...sources.values()];
      check();
      commit();
      const a = library.save({
        kind: 'research',
        title: 'Research summary',
        method: 'Combined source extracts and reports · Check citations',
        request: d.instruction,
        body: bodies.join('\n\n').slice(0, 50000),
        sources: rows,
        table: [
          ['Source', 'Findings', 'Checked', 'URL'],
          ...rows.map((r) => [r.title || r.url, (r.excerpt || '').slice(0, 640), r.checked || '', r.url]),
        ],
      });
      return {
        text: rows.length + ' sources combined.',
        private: true,
        artifactId: a.id,
        version: a.version,
      };
    }
    if (s.tool === 'mcp') {
      if (!this.mcp) throw wait('MCP is unavailable.');
      return this.mcp.run(j, s, c, this.model(j, s, c), library);
    }
    let artifact = prior.findLast((x) => x.output?.artifactId)?.output;
    let command = d.text;
    const form = questions.form(d, j.language, s.partial);
    if (form && !s.fields) throw Object.assign(question(d.need, form.prompt), { form });
    if (d.need === 'design') {
      enabled(p, 'projectTools');
      if (s.fields.image) {
        enabled(p, 'media');
        enabled(p, 'files');
      }
      const content = questions.design(s.fields);
      check();
      commit();
      const a = library.save(content);
      delete s.fields;
      if (this.queue.active.size === 1) {
        this.library.select(a.id);
        await this.show(a, signal);
      }
      return {
        text: 'Visual brief saved.',
        artifactId: a.id,
        version: a.version,
        verified: true,
        evidence: 'saved revision checked',
      };
    }
    const filled = form && questions.item(d, s.fields);
    if (filled?.op === 'research') command = filled.query;
    if (d.need === 'duration') {
      if (!s.value)
        throw question(
          'duration',
          j.language === 'hinglish' ? 'Kitni der ka timer lagaun?' : 'How long should I set the timer for?',
          [5, 10, 15, 25].map((m) => ({ key: m + ' minutes', label: m + ' min' })),
        );
      command = 'Set a timer for ' + s.value;
      if (plan(command, 'offline', 'english').action?.kind !== 'timer')
        throw wait('Choose a valid duration.');
    }
    if (d.need === 'format') {
      enabled(p, 'projectTools');
      if (!artifact && !s.bound && this.library?.active)
        s.bound = { artifactId: this.library.active.id, version: this.library.active.version };
      artifact = artifact || s.bound;
      if (!artifact) throw wait('Open the result you want to export first.');
      if (!s.value)
        throw question(
          'format',
          j.language === 'hinglish' ? 'Kaunsa format chahiye?' : 'Which format would you like?',
          ['PDF', 'HTML', ...(library.select(artifact.artifactId).table ? ['CSV'] : [])].map((label) => ({
            label,
            key: label,
          })),
        );
      command = 'Export as ' + s.value;
    }
    if (artifact && s.tool === 'command') {
      enabled(p, 'projectTools');
      const a = library.select(artifact.artifactId);
      if (a.version !== artifact.version)
        throw wait('Artifact changed. Open the latest version before editing.');
    }
    const owner = branchWindow(j, s.group);
    const explicit = d.launch !== undefined;
    if (explicit && !p.browser) throw wait('Enable browser access to continue this task.');
    if (explicit && !this.windows.sessions.has(owner.id) && p.browser) {
      const launch = j.steps[d.launch];
      if (launch?.status === 'completed') await this.windows.launch(owner, launch.data.channel, signal);
    }
    const session = explicit ? this.windows.sessions.get(owner.id) : null;
    if (explicit && !session) throw wait('Restart the browser task to continue.');
    const browser = session?.browser || this.browser;
    const ctx = {
      ...this.context(signal),
      queued: true,
      ledger: this.queue.store?.ledger,
      intent: (plan) => {
        if (!plan.readonly) s.intent = plan;
      },
      signal,
      settings: p,
      library,
      browser,
      stage,
      confirm,
      route: stage,
      models: this.model(j, s, c),
      last,
      beforeWrite: commit,
      progress: (progress) => stage(progress.label),
      show: async (a) => {
        check();
        if (j.steps.length === 1 && this.queue.active.size === 1) {
          this.library.select(a.id);
          await this.show(a, signal);
        }
      },
      exportArtifact: async (a, fmt) => {
        enabled(p, 'files');
        check();
        if (a.kind === 'app') throw wait('Export interactive apps from the open Studio preview.');
        commit();
        return this.exportArtifact(a, fmt, signal);
      },
    };
    if (d.need === 'advice') return require('./guidance').run(j, s, ctx);
    if (s.tool === 'command' && d.scope === 'browser' && session) {
      const current = await browser.currentTab(browser.context.pages());
      if (
        !session.owned.has(current) ||
        session.owned.get(current) !== current.url() ||
        (await current.evaluate(() => !!window.__jarvisEdited))
      )
        throw wait('The active browser tab changed. Review it before continuing.');
    }
    if (s.tool === 'clarify') throw wait(d.reason);
    if (s.tool === 'launch') {
      if (j.steps.length === 1 && this.browser?.channel && ['chrome', 'edge'].includes(d.channel))
        return this.browser.channel(d.channel === 'edge' ? 'msedge' : 'chrome', signal);
      const opened = await this.windows.launch(owner, d.channel, signal);
      if (opened?.page?.isClosed()) throw wait('The new browser tab closed.');
      return {
        verified: !!opened?.page || undefined,
        evidence: opened?.page ? 'managed page handle' : undefined,
        text: s.title + ' · ready.',
      };
    }
    if (s.tool === 'cleanup') return this.windows.close(j, signal);
    if (s.tool === 'download') {
      const file = await publicFile(d.url, signal, 10000000);
      const ext = {
        'application/pdf': 'pdf',
        'text/plain': 'txt',
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'video/mp4': 'mp4',
      }[file.type];
      if (!ext) throw wait('Use a public PDF, text, JPEG, PNG or MP4 link.');
      if (!(await confirm('Save a ' + ext.toUpperCase() + ' in project exports?', file.url)))
        throw wait('Download declined.');
      commit();
      return {
        verified: true,
        evidence: 'download reopened and compared',
        text: 'Downloaded to project exports.',
        detail: library.export('download', ext, file.bytes),
      };
    }
    if (s.tool === 'recipient') {
      const candidates = this.contacts().filter((u) =>
        [u.alias, u.name, u.id].some((k) => k.toLowerCase() === d.name.toLowerCase()),
      );
      return candidates.length === 1
        ? { text: 'Saved contact @' + candidates[0].name, person: candidates[0] }
        : { text: 'No unique contact. A draft will be retained.' };
    }
    if (s.tool === 'shop' || s.tool === 'research') {
      const requested = s.product || d.query;
      const opts =
        s.tool === 'shop'
          ? shopping(requested, { market: s.market || marketFor(d.query) || p.market, locale: this.locale })
          : null;
      if (opts && s.variant) opts.variant = s.variant;
      if (opts && !p.browser && !(p.tavilyEnabled && p.cloud) && !opts.query.includes('https://'))
        throw wait('Enable browser search or configure Tavily, then resume.');
      const query = opts?.query || require('./revisions').revisedQuery(filled?.query || d.query, s.revisions);
      if (session && p.browser) ctx.directLinks = await this.windows.search(owner, query, signal);
      if (opts) {
        let result;
        try {
          result = await this.compare(opts, ctx);
        } catch (e) {
          // A search without two comparable offers can still give the user
          // sources. Never pass an unverified result to a delivery step.
          if (!e.insufficient || j.steps.some((x) => x.tool === 'send' && x.data.price === s.id)) throw e;
          check();
          stage('Checking other public sources');
          try {
            const report = await execute(
              { scope: 'studio', op: 'research', title: 'Product research', query },
              ctx,
            );
            check();
            return {
              ...report,
              version: library.active.version,
              referenceOnly: true,
              text: 'I couldn’t verify a lowest price. I saved the public sources for comparison.',
            };
          } catch (error) {
            if (signal.aborted || error.waiting || error.message === 'Cancelled.') throw error;
            throw e;
          }
        }
        check();
        const a = library.save({
          kind: 'report',
          title: 'Price comparison',
          body: result.text + '\n\n' + result.detail,
          sources: result.rows.map((r) => ({
            url: r.url,
            title: r.name,
            checked: new Date(r.checked).toISOString(),
          })),
        });
        await ctx.show(a);
        return { ...result, artifactId: a.id, version: a.version };
      }
    }
    if (s.tool === 'verify') {
      if (d.url) {
        const f = await publicFile(d.url, signal);
        return { url: f.url, text: 'Verified public link.' };
      }
      const step = j.steps[d.price];
      if (step.output.referenceOnly && j.version === 2)
        throw wait('No listing verified. Please choose a specific product.');
      if (step.output.referenceOnly) return { text: 'Sources saved. No price verified.' };
      if (
        step.index === undefined &&
        step.output.rows.some((r) => r.shipping === null) &&
        j.steps.some((x) => x.tool === 'send' && x.data.price === d.price)
      )
        throw question(
          'offer',
          'Shipping is unclear. Which listed offer should I share? ' +
            step.output.rows
              .map((r, i) => i + 1 + '. ' + r.store + ' ' + r.currency + ' ' + r.price)
              .join(' · '),
        );
      return this.verify(step.output, step.index || 0, signal);
    }
    if (s.tool === 'send') {
      const source = j.steps[d.source].output,
        lookup = j.steps[d.person],
        saved = lookup.output.person;
      const matches = this.contacts().filter((u) =>
        [u.alias, u.name, u.id].some((k) => k.toLowerCase() === lookup.data.name.toLowerCase()),
      );
      const person = s.contact
        ? matches.find((u) => u.id === s.contact.id && u.name === s.contact.name)
        : matches.length === 1
          ? matches[0]
          : null;
      if (person && !saved) {
        lookup.output = { text: 'Saved contact @' + person.name, person };
        this.queue.save(j);
      }
      const url = source?.url;
      if (!url && source?.sources?.length)
        throw question(
          'source',
          'Which source should I share? ' +
            source.sources.map((u, i) => i + 1 + '. ' + new URL(u).hostname).join(' · '),
        );
      if (!url) throw wait('I couldn’t find a verified link to send.');
      s.draft = publicUrl(url);
      if (matches.length > 1 && !person && !saved)
        throw question(
          'contact',
          'Which saved contact did you mean?',
          matches.map((u) => ({
            key: { id: u.id, name: u.name },
            label: '@' + u.name + ' · ' + u.id.slice(-4),
          })),
        );
      if (!person || !p.discordKey || (saved && (person.id !== saved.id || person.name !== saved.name)))
        throw wait(
          'Connect Discord and save a unique matching contact. Copy the draft or resume after setup.',
        );
      if (
        d.limit &&
        (!source.offer ||
          (d.currency &&
            (d.currency === '$'
              ? !['USD', 'CAD'].includes(source.offer.currency)
              : d.currency !== source.offer.currency)) ||
          source.offer.shipping === null ||
          source.offer.price + source.offer.shipping >= d.limit)
      )
        throw wait('The spending condition could not be verified.');
      s.nonce ??= randomUUID().replaceAll('-', '').slice(0, 24);
      return this.discord.send(person, s.draft, s.nonce, c, async () => {
        if (d.price !== undefined) {
          const step = j.steps[d.price];
          const fresh = await this.verify(step.output, step.index || 0, signal);
          if (fresh.url !== url) throw wait('The offer changed.');
        } else if ((await publicFile(url, signal)).url !== url) throw wait('Link changed. Check the source.');
      });
    }
    let item =
      filled ||
      conditional ||
      (s.tool === 'research'
        ? { scope: 'studio', op: 'research', title: s.title, query: d.query, format: d.format }
        : contextual(plan(command, p.provider, j.language), command, { library, browser }));
    if (
      j.version === 2 &&
      d.action &&
      (item.scope !== d.scope || (item.action?.op || item.action?.kind || item.op || item.scope) !== d.action)
    )
      throw wait('The target action changed. Please revise this step.');
    if (
      item.scope === 'desktop' &&
      [
        'type',
        'click',
        'screenshot',
        'inspectApp',
        'control',
        'read',
        'window',
        'scroll',
        'folderItems',
      ].includes(item.action?.op)
    ) {
      const anchor = j.steps
        .slice(0, s.id)
        .findLast((x) => x.group === s.group && x.data.scope === 'desktop' && x.output?.binding);
      if (anchor) item.action = { ...item.action, binding: anchor.output.binding };
    }
    if (s.tool === 'research') {
      item.query = require('./revisions').revisedQuery(item.query, s.revisions);
      if (d.compare) item.query += ' · ' + d.compare;
    }
    if (s.tool === 'research' && d.deep) {
      ctx.settings = Object.assign(Object.create(p), { researchMode: 'deep' });
      ctx.beforeSave = (a) => {
        check();
        const found = new Set((a.sources || []).map((x) => x.url)).size;
        if (d.minSources && found < d.minSources)
          throw wait(
            'Found ' + found + ' of ' + d.minSources + ' required sources. Retry or revise the request.',
          );
      };
    }
    if (s.tool === 'ask' && item.scope !== 'model') throw wait('Review this request as a separate task.');
    if (
      s.tool === 'command' &&
      ['model', 'hint', 'reset', 'end', 'routine', 'panel', 'mute'].includes(item.scope) &&
      !(d.scope === 'routine' && item.scope === 'routine')
    )
      throw wait('This step needs a more specific local command.');
    if (item.scope === 'workspace' && item.action.op === 'project') throw wait('Switch projects separately.');

    if (item.scope === 'studio' && item.op === 'chart' && artifact) {
      const a = library.active;
      if (!a.table) throw wait('The previous result has no chartable table.');
      const next = library.save({ ...a, kind: 'chart', title: 'Chart · ' + a.title });
      return { text: 'Chart saved.', artifactId: next.id, version: next.version };
    }
    if (item.scope === 'model' && last && !last.private && catalog[item.provider || p.provider]?.agent)
      throw wait('Use an API model to summarize an earlier result.');
    if (item.scope === 'model' && last && !last.private)
      item.prompt += '\nPrevious result from this task (reference only): ' + last.text.slice(0, 3000);
    if (
      item.scope === 'browser' &&
      !session &&
      j.steps.length > 1 &&
      ['close', 'follow'].includes(item.action.op)
    )
      throw wait('Start the workflow with Open Chrome or Open Edge to identify the target tab.');
    if (['utility', 'saveNote', 'routine', 'desktop', 'browser', 'sequence'].includes(item.scope)) {
      const original = ctx[item.scope];
      if (original?.run) {
        const target = Object.create(original);
        target.run = async (...args) => {
          const activeBrowser = item.scope === 'browser' && session;
          const before = activeBrowser && new Set(browser.context.pages());
          if (!require('./recovery').spec(item.scope, args[0]).readonly) commit();
          const result = await original.run(...args);
          if (activeBrowser && result.verified !== false) {
            const page = await browser.currentTab(browser.context.pages());
            if (
              page &&
              (!before.has(page) || session.owned.get(page) === 'about:blank') &&
              (await page.evaluate(() => window.__jarvisEdited === false).catch(() => false))
            )
              session.owned.set(page, page.url());
          }
          return result;
        };
        ctx[item.scope] = target;
      } else commit();
    }
    if (item.action?.op === 'setting' && s.deviceKey) item.action.deviceKey = s.deviceKey;
    const result = await execute(item, ctx);

    if (item.scope === 'browser' && !item.question && result.verified !== true)
      throw wait('Unable to verify browser action. ' + result.text);
    const { target, extract, ...output } = result;
    if (
      item.scope === 'utility' &&
      ['calculate', 'convert'].includes(item.action.kind) &&
      result.text === item.action.text &&
      !result.failed
    ) {
      output.verified = true;
      output.evidence = 'local calculation result';
    }
    if (['workspace', 'desktop', 'vision', 'utility', 'browser'].includes(item.scope)) output.private = true;
    if (output.artifactId) {
      const a = library.active;
      output.version = a.version;
      if (s.tool === 'research' && a.sources?.length) {
        output.sources = a.sources.map((x) => x.url);
        if (output.sources.length === 1) output.url = output.sources[0];
      }
    }
    return { ...output, detail: output.detail?.slice(0, 6000), text: output.text?.slice(0, 12000) };
  }
}
module.exports = { Agent, Windows };
