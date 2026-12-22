'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');

const scopes = ['global', 'preference', 'project'];
const extensions = new Set(
  'txt md json yaml yml toml csv xml html css js jsx mjs cjs ts tsx py rb lua php java kt rs go c cpp h hpp cs swift sql vue svelte dart r'.split(
    ' ',
  ),
);
const limit = 128 * 1024;
function part(raw) {
  if (
    typeof raw !== 'string' ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_. -]{0,74}$/.test(raw) ||
    /[. ]$/.test(raw) ||
    /^(?:CON|PRN|AUX|NUL|COM\d|LPT\d)(?:\.|$)/i.test(raw)
  )
    throw new Error('Choose a simple Windows name starting with a letter or number.');
  return raw;
}
function relativeName(raw) {
  const parts = String(raw).replaceAll('\\', '/').split('/').map(part);
  if (
    parts.length > 5 ||
    raw.length > 150 ||
    !extensions.has(path.extname(parts.at(-1)).slice(1).toLowerCase())
  )
    throw new Error('Use a supported text or source-code file name inside this project.');
  return parts.join('/');
}
function guard(filename, dir = false) {
  const s = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!s) return false;
  if (s.isSymbolicLink() || (dir ? !s.isDirectory() : !s.isFile() || s.nlink !== 1 || s.size > limit))
    throw new Error('This workspace entry is a link, too large or unavailable.');
  return true;
}
function directory(root, parts = [], create = true) {
  let dir = root;
  for (const seg of ['', ...parts]) {
    if (seg) dir = path.join(dir, part(seg));
    if (!guard(dir, true)) {
      if (!create) return null;
      fs.mkdirSync(dir, { mode: 0o700 });
    }
  }
  return dir;
}
function read(file) {
  if (!guard(file)) return null;
  const content = fs.readFileSync(file);
  if (content.length > limit || content.includes(0))
    throw new Error('Only small UTF-8 text files can be opened.');
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(content);
  } catch {
    throw new Error('This file is not valid UTF-8.');
  }
}
function version(text) {
  return text === null ? null : createHash('sha256').update(text).digest('hex');
}
function write(file, text, expected) {
  if (typeof text !== 'string' || text.includes('\0') || Buffer.byteLength(text) > limit)
    throw new Error('Use plain text up to 128 KiB.');
  const tmp = path.join(path.dirname(file), '.' + randomUUID() + '.tmp');
  fs.writeFileSync(tmp, text, { mode: 0o600, flag: 'wx', flush: true });
  try {
    if (version(read(file)) !== expected) throw new Error('The file changed. Open it again before saving.');
    if (expected === null) fs.linkSync(tmp, file);
    else fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
function parseWorkspace(text) {
  const q = text.trim();
  let m;
  if (/^(?:show|open) (?:my |the )?(?:memories|memory|workspace|projects?|project files)$/i.test(q))
    return { op: 'show', title: 'Workspace' };
  if (/^(?:list|show) (?:my |the )?(?:project )?files$/i.test(q))
    return { op: 'list', title: 'Project files' };
  if (
    (m = q.match(/^(?:create (?:a )?(?:new )?project|switch to project|open project|switch project) *(.+)$/i))
  )
    return { op: 'project', title: 'Change project', name: part(m[1].trim()), create: /^create/i.test(q) };
  if (
    (m = q.match(
      /^(?:remember (globally|for (?:this |the )?project|my preference|that i prefer)|save (a preference|global memory|project memory))[: ,]+(.+)$/i,
    ))
  ) {
    const mode = (m[1] || m[2]).toLowerCase(),
      scope = mode.includes('global') ? 'global' : mode.includes('project') ? 'project' : 'preference';
    return { op: 'remember', scope, text: m[3], title: 'Save memory' };
  }
  if (
    (m = q.match(
      /^save (?:that |this |the |your )?(?:last |previous )?(?:answer|reply|code|summary|explanation|response) as (.+)$/i,
    ))
  )
    return { op: 'last', name: relativeName(m[1]), title: 'Save reply' };
  if ((m = q.match(/^(?:read|show) (?:project )?file (.+)$/i)))
    return { op: 'read', name: relativeName(m[1]), title: 'Read file' };
  if (
    (m = q.match(
      /^(?:create|make|write) (?:a )?(?:new )?(?:text )?file (.+?)(?: (?:containing|with text|saying) ([\s\S]+))?$/i,
    ))
  )
    return { op: 'create', name: relativeName(m[1]), text: m[2] || '', title: 'New file' };
  if (
    (m = q.match(
      /^(write (?:code )?(?:in|for|to)|generate|edit|update) (?:file )?(\S+\.\w+)(?:\s+(?:to |that |with )?|: )([\s\S]+)$/i,
    ))
  )
    return {
      op: 'code',
      edit: /edit|update/i.test(m[1]),
      name: relativeName(m[2]),
      request: m[3],
      title: 'Write code',
    };
  return null;
}
function unwrap(text) {
  const only = text.trim().match(/^\x60{3}[a-zA-Z0-9._+#-]*\r?\n([\s\S]*?)\r?\n\x60{3}$/);
  return only ? only[1] + '\n' : text;
}
class Workspace {
  constructor(dataDir, active = 'Default') {
    this.root = path.join(dataDir, 'Workspace');
    this.active = part(active);
    directory(this.root, ['projects', this.active, 'files']);
  }
  folder(segments = [], create = true) {
    return directory(this.root, ['projects', this.active, 'files', ...segments], create);
  }
  projects() {
    return fs
      .readdirSync(directory(this.root, ['projects']), { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.isSymbolicLink())
      .map((e) => e.name)
      .sort();
  }
  select(name, create = false) {
    const requested = part(name.trim());
    const found = this.projects().find((p) => p.toLowerCase() === requested.toLowerCase());
    if (!found && !create) throw new Error('This project does not exist. Create it first.');
    const chosen = found || requested;
    directory(this.root, ['projects', chosen, 'files']);
    this.active = chosen;
    return chosen;
  }
  memoryPath(scope) {
    if (!scopes.includes(scope)) throw new Error('Unknown memory scope.');
    const dir = scope === 'project' ? directory(this.root, ['projects', this.active]) : directory(this.root);
    return path.join(dir, scope + '.json');
  }
  items(scope) {
    if (this.memory) return this.memory.all().filter((e) => e.scope === scope && !e.pending);
    if (this.unavailable) return [];

    const file = this.memoryPath(scope),
      raw = read(file);
    if (!raw) return [];
    try {
      const entries = JSON.parse(raw);
      if (
        !Array.isArray(entries) ||
        entries.some((e) => typeof e.text !== 'string' || typeof e.id !== 'string')
      )
        throw new Error();
      return entries;
    } catch {
      throw new Error('Check the ' + scope + ' memory file. Your data was preserved.');
    }
  }
  memories() {
    return scopes.flatMap((scope) => this.items(scope).map((e) => ({ ...e, scope })));
  }
  remember(scope, value, id, remove = false, localOnly) {
    if (this.memory) return this.memory.save({ scope, text: value, id, remove, localOnly });
    if (this.unavailable) throw Error('Unlock memory storage first.');
    const file = this.memoryPath(scope),
      before = version(read(file));
    const items = this.items(scope),
      current = items.find((e) => e.id === id);
    if (id && !current) throw new Error('This memory has changed. Refresh the workspace.');
    if (remove && !current) throw new Error('Choose a memory to remove.');
    const next = items.filter((e) => e.id !== id);
    if (!remove) {
      const text = String(value || '').trim();
      if (!text || text.length > 600) throw new Error('Write a memory from 1 to 600 characters.');
      if (/(?:api[_ -]?key|password|secret|bearer)\s*[:= ]|(?:sk-|nvapi-|AIza)[A-Za-z0-9_-]{12,}/i.test(text))
        throw new Error('Keep keys and passwords out of memory.');
      if (next.some((e) => e.text.toLowerCase() === text.toLowerCase())) return;
      if (next.length >= 100) throw new Error('This memory list is full. Remove an item first.');
      next.unshift({
        id: id || randomUUID(),
        source: 'user',
        confidence: 1,
        category: text.startsWith('Goal · ') ? 'goal' : scope,
        text,
        at: Date.now(),
        localOnly: localOnly ?? current?.localOnly ?? false,
      });
    }
    write(file, JSON.stringify(next, null, 2), before);
  }
  context(prompt) {
    return this.memory
      ? this.memory.context(prompt)
      : require('./recall').context(
          this.memories().map((e) => ({ ...e, slot: require('./recall').dimension(e.text) })),
          prompt,
        );
  }
  list() {
    const found = [];
    const visit = (parts) => {
      const dir = this.folder(parts, false);
      if (!dir) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (found.length >= 200) break;
        const name = parts.concat(e.name).join('/');
        if (e.isSymbolicLink()) continue;
        try {
          if (e.isDirectory() && parts.length < 4) {
            part(e.name);
            visit([...parts, e.name]);
          } else if (e.isFile() && guard(path.join(dir, e.name))) found.push(relativeName(name));
        } catch {
          /* Skip unsupported or unreadable project entries. */
        }
      }
    };
    visit([]);
    return found.sort();
  }
  read(name) {
    const segments = relativeName(name).split('/'),
      leaf = segments.pop();
    const parent = this.folder(segments, false);
    const text = parent ? read(path.join(parent, leaf)) : null;
    return { name, text, version: version(text), project: this.active };
  }
  save({ name, text, version: expected, project }) {
    if (project !== this.active) throw new Error('The active project changed.');
    const segments = relativeName(name).split('/'),
      leaf = segments.pop();
    const file = path.join(this.folder(segments), leaf);
    const previous = read(file);
    if (version(previous) !== expected) throw Error('The file changed. Open it again before saving.');
    if (previous !== null && previous !== text) {
      const dir = this.historyDir(name, true);
      write(path.join(dir, Date.now() + '-' + randomUUID() + '.txt'), previous, null);
      for (const old of this.versions(name).slice(10)) {
        const item = path.join(dir, old);
        if (guard(item)) fs.unlinkSync(item);
      }
    }
    write(file, text, expected);
    const saved = this.read(name);
    if (saved.text !== text) throw Error('The saved file changed. Review it before retrying.');
    return saved;
  }
  routines() {
    const file = path.join(directory(this.root, ['projects', this.active]), 'routines.json');
    const rows = JSON.parse(read(file) ?? '[]');
    if (
      !Array.isArray(rows) ||
      rows.length > 24 ||
      rows.some(
        (x) =>
          typeof x?.name !== 'string' ||
          !Array.isArray(x.lines) ||
          x.lines.some((l) => typeof l !== 'string'),
      )
    )
      throw Error('Check routines.json for this project.');
    return rows;
  }
  updateRoutine({ name, lines, project, remove, previous }) {
    if (project !== this.active) throw Error('The active project changed.');
    name = part(name.trim());
    const file = path.join(directory(this.root, ['projects', this.active]), 'routines.json');
    const before = version(read(file)),
      rows = this.routines();
    const old = rows.find((r) => r.name.toLowerCase() === name.toLowerCase());
    if (JSON.stringify(old?.lines) !== JSON.stringify(previous))
      throw Error('Routine changed. Reopen the project to review it.');
    const next = rows.filter((r) => r !== old);
    if (!remove)
      next.unshift({
        name,
        lines,
        enabled: old?.enabled !== false,
        versions: old ? [old.lines, ...(old.versions || [])].slice(0, 5) : [],
      });
    if (next.length > 24) throw Error('Keep up to 24 routines per project.');
    write(file, JSON.stringify(next, null, 2), before);
  }
  toggleRoutine(name, project) {
    if (project !== this.active) throw Error('Project changed.');
    const file = path.join(directory(this.root, ['projects', this.active]), 'routines.json');
    const before = version(read(file)),
      rows = this.routines(),
      r = rows.find((x) => x.name === name);
    if (!r) throw Error('Routine no longer exists.');
    r.enabled = r.enabled === false;
    write(file, JSON.stringify(rows), before);
  }
  historyDir(name, create = false) {
    return directory(
      this.root,
      ['projects', this.active, 'versions', version(relativeName(name).toLowerCase())],
      create,
    );
  }
  versions(name) {
    const dir = this.historyDir(name);
    if (!dir) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => /^\d{13}-[0-9a-f-]{36}\.txt$/.test(f))
      .sort()
      .reverse();
  }
  previous({ name, project, id }) {
    if (project !== this.active || !this.versions(name).includes(id))
      throw Error('This version is unavailable.');
    const text = read(path.join(this.historyDir(name), id));
    if (text === null) throw Error('Version removed.');
    return text;
  }
  clearVersions({ name, project }) {
    if (project !== this.active) throw Error('The project changed.');
    for (const id of this.versions(name)) {
      const file = path.join(this.historyDir(name), id);
      if (guard(file)) fs.unlinkSync(file);
    }
  }
  snapshot(query, offset = 0, scores) {
    const m = this.memory;
    const results = m ? m.search(query, scores) : this.memories();
    offset = Math.min(offset, Math.max(0, Math.floor((results.length - 1) / 60) * 60));
    return {
      active: this.active,
      projects: this.projects(),
      routines: this.routines(),
      memories: results.slice(offset, offset + 60),
      memoryInfo: {
        search: query,
        offset,
        total: results.length,
        private: !!this.private,
        offline: !!this.unavailable,
        warning: m?.meta('warning'),
        retention: m?.meta('retention') || 30,
        semantic: m?.semantic?.state || 'Lightweight',
        why: m?.why || [],
      },
      files: this.list(),
    };
  }
}
module.exports = { directory, Workspace, parseWorkspace, relativeName, unwrap };
