'use strict';
const { directory } = require('./workspace');
const { hasSecret } = require('./tasks');
const { randomUUID, createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');
const permissions = [
  'browser',
  'desktop',
  'research',
  'calendar',
  'calendarAlerts',
  'projectTools',
  'media',
  'cloud',
  'agentTools',
  'mcp',
  'background',
  'messaging',
  'files',
  'downloads',
  'recovery',
];
function access(settings, update) {
  if (!['ask', 'custom', 'full'].includes(update?.mode)) throw Error('Invalid access mode.');
  const previous = settings.beforeFull;
  if (update.mode === 'full' && !previous)
    settings.beforeFull = Object.fromEntries(permissions.map((k) => [k, settings[k] !== false]));
  for (const k of permissions) {
    if (update.mode === 'full') settings[k] = true;
    else if (update.mode === 'ask' && previous) settings[k] = previous[k] !== false;
    else if (update.mode === 'custom' && typeof update[k] === 'boolean') settings[k] = update[k];
  }
  settings.access = update.mode;
  if (update.mode !== 'full') delete settings.beforeFull;
}
function enabled(settings, name) {
  if (settings[name] === false)
    throw Error(
      'Enable ' +
        ({ projectTools: 'project tools', agentTools: 'external agents' }[name] || name) +
        ' in Permissions.',
    );
}
const builtin = {
  research: [
    'Web research',
    'Prioritize primary sources. Cite evidence by its supplied number. Preserve uncertainty and date-sensitive facts.',
  ],
  finance: [
    'Investment projections',
    'Distinguish hypothetical fund performance from contractual deposits. Retain currency and compounding assumptions.',
  ],
  chart: [
    'Charts & CSV',
    'Compare numerical series with clear units, labels and meaningful scales. Preserve missing values.',
  ],
  report: [
    'Reports & PDF',
    'Lead with findings. Use descriptive headings, short paragraphs, tables and traceable sources.',
  ],
  app: [
    'Mini-app design',
    'Build a polished, self-contained offline interface. Include accessible labels, empty states and responsive layout.',
  ],
  media: [
    'Images & video',
    'Describe visible evidence and timestamps. State when sampling is incomplete. Do not infer audio from images.',
  ],
  collect: [
    'Web media collection',
    'Select public media URLs. Preserve the source and any available author or licensing information.',
  ],
  compare: [
    'Comparisons',
    'Use the same criteria, separate costs from benefits and explain which option fits each need.',
  ],
  guide: [
    'Plans & study guides',
    'Break work into ordered steps. State dependencies, expected outcomes and checks.',
  ],
  visual: [
    'Timelines & diagrams',
    'Use short connected steps in chronological or dependency order, with one explanation per step.',
  ],
  check: [
    'Quality checks',
    'Check units, totals, dates, citations, accessibility and consistency before delivery.',
  ],
};
function parseSkill(raw, source) {
  if (typeof raw !== 'string' || Buffer.byteLength(raw) > 64000 || hasSecret(raw))
    throw Error('Select a credential-free SKILL.md under 64 KB.');
  const match = raw.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]+?)\r?\n---\r?\n([\s\S]+)$/);
  if (!match) throw Error('Expected SKILL.md with YAML metadata.');
  const meta = YAML.parse(match[1], { schema: 'failsafe', maxAliasCount: 0 });
  if (
    !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(meta?.name || '') ||
    meta.name.length > 64 ||
    Object.hasOwn(builtin, meta.name) ||
    typeof meta.description !== 'string' ||
    !meta.description.trim() ||
    !match[2].trim()
  )
    throw Error('Choose a unique lowercase skill name and include a description and instructions.');
  return {
    name: meta.name,
    description: meta.description.slice(0, 600),
    instructions: match[2].trim(),
    license: String(meta.license || 'Not specified').slice(0, 200),
    source,
    hash: createHash('sha256').update(raw).digest('hex'),
  };
}
function read(file, fallback) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return fallback;
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > 24 * 1024 * 1024)
    throw Error('Unsafe or oversized project data.');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function write(file, obj) {
  const data = JSON.stringify(obj);
  if (Buffer.byteLength(data) > 24 * 1024 * 1024) throw Error('This project record is too large.');
  const tmp = file + '.' + randomUUID();
  fs.writeFileSync(tmp, data, { flag: 'wx', mode: 0o600, flush: true });
  try {
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
const clean = (text) =>
  String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
function compact(messages, budget = 12000) {
  return require('./context').pack(messages, budget);
}
function summarize(old, messages) {
  const lines = (old || '').split('\n').filter(Boolean);
  for (const { role, content } of messages) {
    if (!content || hasSecret(content)) continue;
    const sentence = clean(content).slice(0, 240);
    if (!sentence) continue;
    if (role === 'user') {
      const { dimension } = require('./recall');
      const key = dimension(sentence);
      if (key && !sentence.includes('?'))
        for (let i = lines.length - 1; i >= 0; i--) {
          if (lines[i].startsWith('User · ') && dimension(lines[i].slice(7)) === key)
            lines.splice(i, lines[i + 1]?.startsWith('Answer · ') ? 2 : 1);
        }
    }
    if (
      role === 'user' &&
      /^(?:(?:my |the |new )?budget|(?:actually,? )?(?:change|set|make|reduce|raise) (?:my |the )?budget)\b/i.test(
        sentence,
      ) &&
      /\d/.test(sentence)
    ) {
      for (let i = lines.length - 1; i >= 0; i--)
        if (/^User · (?:my |the |new )?budget\b/i.test(lines[i]) && /\d/.test(lines[i])) lines.splice(i, 1);
    }
    lines.push((role === 'user' ? 'User · ' : 'Answer · ') + sentence);
  }
  const unique = [...new Set(lines)];
  const decisions = unique
    .filter(
      (x) =>
        /^User · /i.test(x) &&
        /\b(decided|prefer|choose|use|selected|need|must|budget|goal|keep|deadline|chahiye|rakho|pasand|monthly|always)\b/i.test(
          x,
        ),
    )
    .slice(-8);
  return [...new Set([...decisions, ...unique.slice(-10)])].join('\n').slice(0, 4300);
}
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
class Library {
  constructor(workspace) {
    this.workspace = workspace;
    this.reset();
  }
  reset() {
    this.active = null;
    this.focus = '';
    this.pending = null;
    this.attachment = null;
    this.choices = null;
  }
  dir(...parts) {
    return directory(this.workspace.root, ['projects', this.workspace.active, 'studio', ...parts]);
  }
  file(name) {
    return path.join(this.dir(), name + '.json');
  }
  key() {
    const vault = this.workspace.studioVault;
    if (!vault) return;
    const file = this.file('studio-key');
    if (this.keyFile === file) return this.secret;
    let wrapped = read(file, null);
    if (!wrapped) {
      wrapped = vault.seal(require('node:crypto').randomBytes(32).toString('base64'));
      write(file, wrapped);
    }
    const key = Buffer.from(vault.open(wrapped), 'base64');
    if (key.length !== 32) throw Error('Unable to unlock Studio.');
    this.keyFile = file;
    this.secret = key;
    return key;
  }
  collections(change) {
    const key = this.key();
    if (!key) return [];
    const file = this.file('unfinished-collections');
    const { encrypt, decrypt } = require('./calendar');
    const box = read(file, null);
    let rows = box ? decrypt(key, Buffer.from(box.sealed, 'base64')) : [];
    if (change) {
      rows = rows.filter((r) => r.group !== change.group);
      if (!change.done) rows.unshift(change);
      write(file, { sealed: encrypt(key, rows).toString('base64') });
    }
    return rows;
  }
  store(id, rows) {
    if (!uuid.test(id)) throw Error('Unknown artifact.');
    const key = this.key();
    if (!key) return write(this.file(id), rows);
    const { encrypt, decrypt } = require('./calendar');
    const box = { sealed: encrypt(key, rows).toString('base64') };
    if (JSON.stringify(decrypt(key, Buffer.from(box.sealed, 'base64'))) !== JSON.stringify(rows))
      throw Error('Studio encryption failed.');
    write(this.file(id), box);
  }
  data(id) {
    if (!uuid.test(id)) throw Error('Unknown artifact.');
    const raw = read(this.file(id), null);
    if (!raw) return [];
    const key = this.key();
    if (Array.isArray(raw)) {
      if (key && !this.workspace.private) {
        this.store(id, raw);
        return this.data(id);
      }
      return raw;
    }
    const rows = require('./calendar').decrypt(key, Buffer.from(raw.sealed, 'base64'));
    if (rows.some((x) => x.id !== id)) throw Error('Document identity mismatch.');
    return rows;
  }
  importDocuments(documents, apply) {
    const added = [];
    try {
      for (const { project, id, rows } of documents) {
        if (project !== this.workspace.active || this.data(id).length) continue;
        if (
          !Array.isArray(rows) ||
          !rows.length ||
          rows.length > 11 ||
          rows.some((x) => x.id !== id || !Number.isInteger(x.version)) ||
          hasSecret(JSON.stringify(rows))
        )
          throw Error('Invalid Studio backup.');
        for (const x of rows) require('./connected').inspect(x);
        this.store(id, rows);
        added.push(id);
        if (JSON.stringify(this.data(id)) !== JSON.stringify(rows))
          throw Error('Document verification failed.');
      }
      return apply();
    } catch (e) {
      for (const id of added) fs.rmSync(this.file(id), { force: true });
      throw e;
    }
  }
  list() {
    this.catalog ??= new Map();
    return fs
      .readdirSync(this.dir())
      .filter((x) => uuid.test(x.slice(0, -5)) && x.endsWith('.json'))
      .map((x) => {
        const id = x.slice(0, -5),
          file = this.file(id),
          st = fs.lstatSync(file, { bigint: true });
        const stamp = String(st.ino) + '/' + st.mtimeNs;
        if (this.catalog.get(file)?.stamp === stamp) return this.catalog.get(file).item;
        const a = this.data(id).at(-1);
        const item = a && {
          id: a.id,
          title: a.title,
          kind: a.kind,
          group: a.group,
          at: a.at,
          version: a.version,
        };
        this.catalog.set(file, { stamp, item });
        return item;
      })
      .filter(Boolean)
      .sort((a, b) => b.at - a.at);
  }
  tabs(active, change = {}) {
    const file = this.file('open-tabs'),
      state = read(file, { ids: [], pins: [] }),
      items = this.list();
    const index = new Map(items.map((x) => [x.id, x]));
    const group =
      active.group && !state.ids.includes(active.id)
        ? items.filter((x) => x.group === active.group).map((x) => x.id)
        : [];
    const ids = new Set([...state.ids, ...group, active.id]);
    if (change.close) ids.delete(change.close);
    const pins = new Set(state.pins.filter((x) => ids.has(x)));
    if (change.pin) {
      if (pins.has(change.pin)) pins.delete(change.pin);
      else pins.add(change.pin);
    }
    let order = [...ids].filter((x) => index.has(x));
    if (change.move && ids.has(change.move) && ids.has(change.before) && change.before !== change.move) {
      order = order.filter((x) => x !== change.move);
      order.splice(order.indexOf(change.before), 0, change.move);
    }
    while (order.length > 20) {
      const trim = order.find((x) => x !== active.id && !pins.has(x)) || order.find((x) => x !== active.id);
      order.splice(order.indexOf(trim), 1);
    }
    order.sort((a, b) => Number(pins.has(b)) - Number(pins.has(a)));
    if (!this.workspace.private) write(file, { ids: order, pins: [...pins] });
    return order.map((id) => ({ ...index.get(id), pinned: pins.has(id) }));
  }
  select(id) {
    const a = this.data(id).at(-1);
    if (!a) throw Error('Artifact unavailable.');
    this.active = a;
    this.focus = 'artifact';
    return a;
  }
  save(content, id, expected) {
    const versions = id ? this.data(id) : [];
    const last = versions.at(-1);
    if (id && (!last || expected !== last.version))
      throw Error('This version changed. Reopen the current artifact.');
    const a = {
      group: last?.group,
      slot: last?.slot,
      collection: last?.collection,
      tracked: last?.tracked,
      event: last?.event,
      binding: last?.binding,
      design: last?.design,
      ...content,
      id: id || randomUUID(),
      at: Date.now(),
      version: (last?.version || 0) + 1,
    };
    // Keep the comparison snapshot separate from the editable document tree.
    if (a.design) require('../ui/design').check(a.design);
    if (a.binding) a.binding = structuredClone(a.binding);
    if (hasSecret(JSON.stringify(a))) throw Error('Remove credentials before saving an artifact.');
    if (Buffer.byteLength(JSON.stringify(a)) > 1800000)
      throw Error('Artifact exceeds the project size limit.');
    this.store(a.id, [...versions.slice(-10), a]);
    if (JSON.stringify(this.data(a.id).at(-1)) !== JSON.stringify(a))
      throw Error('Saved revision could not be verified.');
    this.active = a;
    this.focus = 'artifact';
    return a;
  }
  restore(n) {
    const a = this.active,
      v = this.data(a?.id).find((x) => x.version === n);
    if (!v) throw Error('That version is unavailable.');
    return this.save({ ...v, design: v.design }, a.id, a.version);
  }
  remove(id) {
    this.data(id);
    fs.unlinkSync(this.file(id));
    if (this.active?.id === id) this.active = null;
  }
  export(name, ext, bytes) {
    const folder = this.dir('exports');
    const file = path.join(
      folder,
      'Jarvis-' +
        name.replace(/[^a-z0-9-]+/gi, '-').slice(0, 50) +
        '-' +
        randomUUID().slice(0, 8) +
        '.' +
        ext,
    );
    fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600, flush: true });
    try {
      require('./evidence').checkFile(file, ext, bytes);
    } catch (e) {
      fs.rmSync(file, { force: true });
      throw e;
    }
    return file;
  }
  learn(lines, now = Date.now()) {
    if (!Array.isArray(lines) || lines.length < 2 || lines.some((x) => hasSecret(x) || /[\\/@]/.test(x)))
      return;
    const checks = require('./router').routine(lines);
    if (checks.some((x) => x.action.kind === 'open')) return;
    const hash = createHash('sha256').update(JSON.stringify(lines)).digest('hex');
    const file = this.file('repetition');
    const rows = read(file, []).filter((x) => now - x.at < 30 * 86400000);
    const item = rows.find((x) => x.hash === hash);
    if (item && now - item.at < 60000) return;
    const count = (item?.count || 0) + 1;
    write(file, [{ at: now, count, hash }, ...rows.filter((x) => x !== item)].slice(0, 32));
    if (
      count % 3 === 0 &&
      !this.workspace.routines().some((r) => JSON.stringify(r.lines) === JSON.stringify(lines))
    )
      return {
        name: 'My mix ' + parseInt(hash.slice(0, 4), 16),
        lines,
        project: this.workspace.active,
        expires: now + 900000,
      };
  }
  clearLearning() {
    write(this.file('repetition'), []);
  }
  patterns(next) {
    const file = this.file('habits');
    if (next) write(file, next);
    return read(file, []);
  }
  notes() {
    if (this.workspace.memory) return this.workspace.memory.notes();
    if (this.workspace.unavailable) return {};

    return read(this.file('summaries'), {});
  }
  remember(key, value, snapshot = false) {
    if (!/^[a-z][\w-]{0,55}$/.test(key) || ['constructor', 'prototype'].includes(key) || hasSecret(value))
      throw Error('Invalid summary or sensitive content.');
    if (this.workspace.unavailable) throw Error('Unlock memory storage first.');
    if (this.workspace.memory) {
      if (!snapshot) this.workspace.memory.checkpoint(key, value, []);
      return;
    }
    if (!snapshot) require('./context').checkpoint(this, key);
    const obj = this.notes();
    if (value) obj[key] = String(value).slice(0, 4300);
    else delete obj[key];
    write(this.file('summaries'), obj);
  }
  forget() {
    require('./context').checkpoint(this);
    if (!this.workspace.memory && !this.workspace.unavailable) write(this.file('summaries'), {});
  }
  skills() {
    return read(this.file('skills'), []);
  }
  skill(item, remove = false) {
    const rows = this.skills().filter((s) => s.name !== item.name);
    if (!remove) {
      const previous = this.skills().find((s) => s.name === item.name);
      const versions = previous
        ? [previous, ...(previous.versions || [])].slice(0, 4).map(({ versions, ...s }) => s)
        : [];
      rows.push({ ...item, versions, failures: 0, successes: 0 });
    }
    if (rows.length > 50) throw Error('Remove a skill before adding another.');
    write(this.file('skills'), rows);
  }
  skillOutcome(name, success) {
    const rows = this.skills(),
      row = rows.find((s) => s.name === name);
    if (!row) return;
    row.failures = success ? 0 : (row.failures || 0) + 1;
    if (success) row.successes = (row.successes || 0) + 1;
    write(this.file('skills'), rows);
  }
  restoreSkill(name) {
    const row = this.skills().find((s) => s.name === name);
    if (!row?.versions?.length) throw Error('No previous skill version.');
    this.skill(row.versions[0]);
  }
  log(event) {
    const file = this.file('actions');
    write(file, [{ at: Date.now(), ...event }, ...read(file, []).slice(0, 99)]);
  }
  actions() {
    return read(this.file('actions'), []);
  }
}
module.exports = { Library, access, enabled, permissions, builtin, compact, summarize, parseSkill };
