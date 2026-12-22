'use strict';
const { Memory } = require('./memory');
const { classify, secret, sensitive, dimension, rank } = require('./recall');
const path = require('node:path'),
  fs = require('node:fs');
const day = 86400000;
function attach(w, vault, settings, invalidate) {
  if (w.memory) return w.memory;
  try {
    w.unavailable = false;
    const m = new Memory(w, vault);
    w.memory = m;
    m.invalidate = invalidate;
    m.private = !!w.private;
    m.dir = path.join(path.dirname(w.root), 'multilingual-e5-small');
    m.restart = () => {
      m.semantic?.close();
      m.semantic = null;
      if (!m.private && settings.semanticMemory && settings.projectTools !== false) {
        const { Semantic } = require('./semantic');
        m.semantic = new Semantic(m.dir, () =>
          m
            .all()
            .filter((e) => !e.pending && !e.localOnly)
            .slice(0, 2000)
            .map((e) => [e.id, e.text]),
        );
      }
    };
    m.resetVectors = () => {
      clearTimeout(m.timer);
      if (m.semantic && m.semantic.state !== 'Offline fallback') {
        m.semantic.state = 'Updating';
        m.timer = setTimeout(() => m.semantic?.reset(), 250);
        m.timer.unref();
      }
    };
    m.restart();
    return m;
  } catch {
    w.unavailable = true;
    return null;
  }
}
function alter(m, a) {
  if (!m || m.private) throw Error('Unlock memory and exit private mode first.');
  if (a.op === 'retention') {
    if (![7, 30, 90, 365].includes(a.days)) throw Error('Invalid retention');
    m.set('retention', String(a.days));
    m.prune();
    return;
  }
  const e = m.rows.get(a.id);
  if (!m.visible(e) || e.revision !== a.revision) throw Error('Memory changed. Refresh Workspace.');
  if (a.op === 'remove' || (a.op === 'undo' && !e.versions?.length)) return m.save({ ...e, remove: true });
  if (a.op === 'pin') return m.save({ ...e, pinned: !e.pinned, source: 'user' });
  if (a.op === 'restore' || a.op === 'undo') {
    const prev = e.versions?.[a.op === 'undo' ? 0 : a.index];
    if (!prev) throw Error('No earlier revision.');
    return m.save({
      ...prev,
      revision: e.revision,
      localOnly: prev.localOnly || e.localOnly,
      source: 'restored',
    });
  }
  if (a.op === 'accept') {
    if (!e.pending || !['project', 'preference', 'global'].includes(a.scope))
      throw Error('Review the suggestion again.');
    const old = m.matching(e.slot).filter((v) => v.scope === a.scope);
    if (old.length > 1) throw Error('Several memories match. Edit the intended memory instead.');
    if (
      (old.length && (!e.target || e.target.id !== old[0].id || e.target.revision !== old[0].revision)) ||
      (e.target?.scope === a.scope && !old.length)
    )
      throw Error('The matching memory changed. Review the current record before editing.');
    return m.save({
      id: old[0]?.id,
      text: e.text,
      scope: a.scope,
      localOnly: old[0]?.localOnly || false,
      suggestion: e,
    });
  }
  throw Error('Unknown memory action.');
}
async function archive(m, op, password, dialog, window, valid) {
  const saving = op === 'backup';
  const opts = { filters: [{ name: 'Jarvis encrypted memories', extensions: ['jrm'] }] };
  const choice = saving
    ? await dialog.showSaveDialog(window, { ...opts, defaultPath: 'Jarvis-memories.jrm' })
    : await dialog.showOpenDialog(window, { ...opts, properties: ['openFile'] });
  if (choice.canceled || !valid()) return '';
  if (saving) {
    const bytes = await m.backup(password);
    if (!valid()) return '';
    fs.writeFileSync(choice.filePath, bytes, { flag: 'wx', mode: 0o600, flush: true });
    return 'Encrypted backup saved.';
  }
  const f = choice.filePaths[0],
    st = fs.lstatSync(f);
  if (!st.isFile() || st.size > 128e6) throw Error('Choose a backup smaller than 128 MB.');
  const list = await m.readBackup(await fs.promises.readFile(f), password);
  if (!valid()) return '';
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    buttons: ['Cancel', 'Merge as local only'],
    defaultId: 0,
    cancelId: 0,
    message: 'Review ' + list.length + ' backup records',
    detail:
      'Only missing records for existing projects will be added. Deleted IDs stay blocked.\n' +
      list
        .slice(0, 8)
        .map((e) => (e.project || e.scope) + ' · ' + e.text.slice(0, 64))
        .join('\n'),
  });
  if (response !== 1 || !valid()) return '';
  return m.restore(list) + ' local memories restored.';
}
function direct(m, q, p) {
  if (!m || m.private || !p.projectTools || secret(q)) return;
  if (/^why did you (remember|use) (that|this)\??$/i.test(q))
    return {
      message:
        m.why.map((x) => x.reason + ' · ' + m.rows.get(x.id)?.text).join('\n') ||
        'No saved memories were used in the last lookup.',
    };
  if (/^(what did (we|i) (do|accomplish) (this|last) week|pichle hafte kya kiya)\??$/i.test(q)) {
    const now = new Date(),
      end = new Date(now);
    end.setHours(0, 0, 0, 0);
    end.setDate(end.getDate() - ((end.getDay() + 6) % 7) + (/this/i.test(q) ? 7 : 0));
    const start = new Date(end);
    start.setDate(start.getDate() - 7);
    return {
      message:
        m
          .all()
          .filter((e) => e.category === 'episode' && e.at >= +start && e.at < +end)
          .slice(0, 8)
          .map((e) => e.text)
          .join('\n') || 'No saved activity for that week.',
    };
  }
  const forget = q.match(/^forget (?:my |the )?(.+)$/i);
  if (forget && !/^(this conversation|yesterday|what i said yesterday)/i.test(forget[1])) {
    const hits = m.search(forget[1].replace(/^old /i, ''));
    if (!hits.length) return { message: 'No matching saved memory.' };
    return {
      open: true,
      query: forget[1].replace(/^old /i, ''),
      message: 'Review the matching memories and choose which to forget.',
    };
  }
  if (/^restore (my |the )?previous preference/i.test(q))
    return { open: true, message: 'Open History on the preference you want to restore.' };
  if (/^(?:i am|my|mera|meri|mere)\b/i.test(q) && sensitive(q) && q.length <= 600 && !q.includes('?'))
    return { review: true, text: q, scope: 'project', category: 'relationship' };
  const save = q.match(/^(?:remember (?:this )?permanently|yaad rakho)[:, ]+(.+)$/i);
  if (save && !secret(save[1])) return { review: true, text: save[1], scope: 'project' };
  const explicit = /^(remember |save )/i.test(q) && require('./workspace').parseWorkspace(q);
  if (explicit?.op === 'remember' && sensitive(explicit.text) && !secret(explicit.text))
    return { review: true, text: explicit.text, scope: explicit.scope, category: 'relationship' };
  if (!p.useMemory) return;
  if (/^remember this permanently[.!]?$/i.test(q))
    return { open: true, message: 'Enter the exact detail to remember in Workspace.' };
  if (
    /\b(what (?:was|is) my|kitn[ae]|kya tha|do you remember|kya rakha tha)\b/i.test(q) &&
    /\b(budget|limit|kharch|paise|deadline|name|naam)\b/i.test(q)
  ) {
    const kind = /\b(budget|limit|kharch|paise)\b/i.test(q)
      ? 'budget:'
      : /deadline/i.test(q)
        ? 'deadline'
        : 'name';
    const hits = rank(
      m.candidates(q, true).filter((e) => !e.pending && e.slot?.startsWith(kind)),
      q,
    );
    if (hits.length) {
      if (hits.length > 1 && (kind === 'budget:' || hits[0].score - hits[1].score < 1))
        return { open: true, query: q, message: 'Which saved detail do you mean?' };
      m.why = [{ id: hits[0].e.id, reason: hits[0].reason }];
      return { message: hits[0].e.text };
    }
  }
  if (
    p.autoRemember &&
    classify(q) &&
    !/(?:\bthen\b|\bmeanwhile\b|\band (?:open|send|create|build|play|search)\b)/i.test(q)
  ) {
    const r = m.learn(q);
    if (r?.unchanged) return { message: 'Already remembered.' };
    if (r)
      return {
        ...r,
        message:
          r.review || r.pending
            ? 'Choose how to remember this.'
            : p.language === 'hinglish'
              ? 'Yaad rakhunga.'
              : 'Memory saved.',
      };
  }
}
module.exports = { attach, alter, archive, direct };
