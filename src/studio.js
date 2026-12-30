'use strict';
const { session, WebContentsView, shell, dialog, screen } = require('electron');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const Papa = require('papaparse');
const { enabled, builtin, parseSkill } = require('./library');
const { calculateSIP } = require('../ui/finance');
const { publicUrl, publicFile } = require('./research');
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const loaded = async (win, signal) => {
  if (win.webContents.isLoadingMainFrame()) await once(win.webContents, 'did-finish-load', { signal });
};
const guard =
  "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; base-uri 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; form-action 'none'; frame-src 'none'; connect-src 'none'; object-src 'none'\">";
function exportHTML(a) {
  const prefix =
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Jarvis artifact</title>';
  if (a.kind === 'app') {
    const src = (guard + a.html).replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
    return (
      prefix +
      '<style>body{margin:0}iframe{width:100vw;height:100vh;border:none}</style><iframe sandbox="allow-scripts" srcdoc="' +
      src +
      '"></iframe>'
    );
  }
  const script = (src) => '<script>' + read(src).replace(/<\/script/gi, '<\\/script') + '</script>';
  const { binding, collection, event, group, slot, ...visible } = a;
  const payload = Buffer.from(JSON.stringify(visible)).toString('base64');
  return (
    prefix +
    guard +
    '<style>' +
    read('ui/artifact.css').replace(/@font-face[^}]*}/, '') +
    '</style><main><article id="paper"></article></main><script type="application/json" id="payload">' +
    payload +
    '</script>' +
    script('node_modules/echarts/dist/echarts.min.js') +
    script('ui/finance.js') +
    script('ui/design.js') +
    script('ui/artifact.js')
  );
}
function tableOf(a) {
  let table = a.table;
  if (a.kind === 'sip') {
    const s = calculateSIP(a.params, a.bank);
    table = [
      ['Year', 'Invested INR', 'Projected SIP INR', ...(s.term ? ['Recurring deposit INR'] : [])],
      ...s.points.map((x) => [
        x.year,
        x.paid.toFixed(2),
        x.sip.toFixed(2),
        ...(s.term ? [x.rd.toFixed(2)] : []),
      ]),
    ];
  }
  if (!table) throw Error('No table is available for this artifact.');
  return table;
}
function exportCSV(a) {
  return '\uFEFF' + Papa.unparse(tableOf(a), { escapeFormulae: true });
}
async function importGitHub(link) {
  const url = new URL(publicUrl(link));
  const m = url.pathname.match(/^\/([\w.-]+)\/([\w.-]+)\/(?:blob|tree)\/([\w.-]+)\/(.+?)\/?$/);
  if (url.hostname !== 'github.com' || !m) throw Error('Paste a public GitHub folder or SKILL.md file link.');
  const [, owner, repo, ref, folder] = m;
  const base = 'https://api.github.com/repos/' + owner + '/' + repo + '/commits/' + ref;
  const hash = JSON.parse((await publicFile(base, null, 1500000)).bytes.toString()).sha;
  if (!/^[0-9a-f]{40}$/.test(hash)) throw Error('Could not resolve the revision.');
  const file =
    'https://raw.githubusercontent.com/' +
    owner +
    '/' +
    repo +
    '/' +
    hash +
    '/' +
    folder +
    (/SKILL\.md$/i.test(folder) ? '' : '/SKILL.md');
  return parseSkill((await publicFile(file, null, 64000)).bytes.toString(), file);
}
class Studio {
  constructor(opts) {
    Object.assign(this, opts);
    this.decoders = new Map();
  }
  discardGuest() {
    const guest = this.guest;
    if (guest) {
      this.guest = null;
      if (this.win && !this.win.isDestroyed()) this.win.contentView.removeChildView(guest);
      guest.webContents.close();
    }
  }
  close() {
    this.discardGuest();
    this.win?.destroy();
    this.win = null;
  }
  async preview(html) {
    const storage = session.fromPartition('preview-' + randomUUID(), { cache: false });
    storage.setPermissionCheckHandler(() => false);
    storage.setPermissionRequestHandler((_wc, _kind, cb) => cb(false));
    storage.on('will-download', (e) => e.preventDefault());
    storage.webRequest.onBeforeRequest((req, cb) => cb({ cancel: !req.url.startsWith('data:') }));
    const guest = (this.guest = new WebContentsView({
      webPreferences: {
        session: storage,
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
        webSecurity: true,
        disableDialogs: true,
        devTools: false,
        webviewTag: false,
        webgl: false,
      },
    }));
    guest.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    for (const name of ['will-navigate', 'will-frame-navigate', 'will-attach-webview'])
      guest.webContents.on(name, (e) => e.preventDefault());
    guest.webContents.on('unresponsive', () => {
      if (this.guest === guest) {
        guest.webContents.forcefullyCrashRenderer();
        this.discardGuest();
      }
    });
    guest.setVisible(false);
    this.win.contentView.addChildView(guest);
    const doc = '<!doctype html><meta charset="utf-8">' + guard + html;
    await guest.webContents.loadURL(
      'data:text/html;charset=utf-8;base64,' + Buffer.from(doc).toString('base64'),
    );
  }
  versions() {
    return this.lib
      .data(this.lib.active.id)
      .map((x) => x.version)
      .reverse();
  }
  async show(a, signal = AbortSignal.timeout(20000)) {
    signal.throwIfAborted();
    enabled(this.settings, 'projectTools');
    this.discardGuest();
    if (!this.win || this.win.isDestroyed()) {
      const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      const width = Math.min(1050, area.width),
        height = Math.min(795, area.height);
      const w = (this.win = this.windowFor('artifact', {
        width,
        height,
        minWidth: Math.min(590, width),
        minHeight: Math.min(480, height),
        x: Math.round(area.x + (area.width - width) / 2),
        y: Math.round(area.y + (area.height - height) / 2),
        title: 'Jarvis Studio',
        backgroundColor: '#0c0e16',
      }));
      w.once('closed', () => {
        if (this.win === w) {
          this.win = null;
          this.discardGuest();
        }
      });
      await loaded(w, signal);
    }
    signal.throwIfAborted();
    if (!this.win || this.lib.active?.id !== a.id) return;
    if (a.kind === 'app') await this.preview(a.html);
    signal.throwIfAborted();
    if (!this.win) return;
    this.win.webContents.send('message', 'artifact', {
      tabs: this.lib.tabs(a),
      artifact: { ...a, reduce: !this.settings.motion },
      versions: this.versions(),
      project: this.lib.workspace.active,
    });
    this.win.show();
    this.win.focus();
  }
  async exportArtifact(a, format, signal = AbortSignal.timeout(30000), retry = false) {
    signal.throwIfAborted();
    enabled(this.settings, 'projectTools');
    enabled(this.settings, 'files');
    let bytes;
    if (format === 'html') bytes = exportHTML(a);
    else if (format === 'csv') bytes = exportCSV(a);
    else if (format === 'pptx')
      bytes = await require('./office').slides(a.kind === 'sip' ? { ...a, table: tableOf(a) } : a);
    else if (format === 'xlsx') bytes = await require('./office').workbook(tableOf(a));
    else if (format === 'pdf') {
      const print = this.windowFor('artifact', {
        width: 1000,
        height: 780,
        focusable: false,
        skipTaskbar: true,
      });
      const destroy = () => {
        if (!print.isDestroyed()) print.destroy();
      };
      signal.addEventListener('abort', destroy, { once: true });
      try {
        await loaded(print, signal);
        if (a.kind === 'app') {
          if (!this.guest) await this.show(a, signal);
          const picture = await this.guest.webContents.capturePage();
          a = { ...a, kind: 'report', shot: picture.toDataURL(), body: 'Interactive app · Static preview' };
        }
        print.webContents.send('message', 'artifact', {
          artifact: { ...a, reduce: true },
          versions: [],
          project: this.lib.workspace.active,
        });
        await print.webContents.executeJavaScript(
          "new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('The print layout was not ready.')),8000);function check(){if(!document.querySelector('#paper h1'))return setTimeout(check,30);clearTimeout(t);for(const d of document.querySelectorAll('details'))d.open=true;document.fonts.ready.then(()=>setTimeout(resolve,250))}check()})",
        );
        bytes = await print.webContents.printToPDF({
          pageSize: 'A4',
          printBackground: true,
          margins: { top: 0.45, bottom: 0.45, left: 0.45, right: 0.45 },
          generateTaggedPDF: true,
        });
        if (bytes.subarray(0, 5).toString() !== '%PDF-') throw Error('PDF generation failed.');
      } finally {
        signal.removeEventListener('abort', destroy);
        destroy();
      }
    } else throw Error('Unknown export format.');
    signal.throwIfAborted();
    try {
      await require('./evidence').validateExport(
        bytes,
        format,
        format === 'xlsx' ? tableOf(a)[0][0] : a.title,
        (b) => this.decode(b, 'application/pdf', signal),
      );
    } catch (error) {
      signal.throwIfAborted();
      if (!retry) return this.exportArtifact(a, format, signal, true);
      throw error;
    }
    signal.throwIfAborted();
    enabled(this.settings, 'files');
    enabled(this.settings, 'projectTools');
    return this.lib.export(a.title, format, bytes);
  }
  async decode(bytes, type, signal, question) {
    const stop = AbortSignal.any([signal, AbortSignal.timeout(35000)]);
    const w = this.windowFor('decoder', { width: 40, height: 40, focusable: false, skipTaskbar: true });
    try {
      await loaded(w, stop);
      return await new Promise((resolve, reject) => {
        stop.throwIfAborted();
        stop.addEventListener('abort', () => reject(stop.reason), { once: true });
        this.decoders.set(w.webContents, (data) => (data.error ? reject(Error(data.error)) : resolve(data)));
        w.webContents.send('message', 'decode', { bytes, type, question });
      });
    } finally {
      this.decoders.delete(w.webContents);
      w.destroy();
    }
  }
  attach(file) {
    enabled(this.settings, 'media');
    enabled(this.settings, 'projectTools');
    if (!/\.(csv|png|jpg|jpeg|webp|mp4|webm|pdf)$/i.test(file)) throw Error('Unsupported attachment type.');
    this.lib.attachment = { file };
  }
  async control(arg, artifact = false) {
    const { lib: l, settings: s } = this;
    const a = l.active,
      op = arg.op;
    const match = arg.id === a?.id && arg.version === a?.version;
    if (artifact) {
      if (op === 'close') return this.close();
      if (op === 'full') return this.win.isMaximized() ? this.win.unmaximize() : this.win.maximize();
      if (op === 'library') return this.panel('library');
      if (op === 'bounds') {
        if (!this.guest || !match) return;
        const { x, y, width, height } = arg.rect,
          [w, h] = this.win.getContentSize();
        if (
          ![x, y, width, height].every(Number.isFinite) ||
          height <= 0 ||
          width <= 0 ||
          x < 0 ||
          y < 52 ||
          x + width > w + 1 ||
          y + height > h - 40
        )
          return this.guest.setVisible(false);
        this.guest.setBounds({
          x: Math.round(x),
          y: Math.round(y),
          width: Math.round(width),
          height: Math.round(height),
        });
        this.guest.setVisible(true);
        return;
      }
      if (op === 'revisePane') {
        enabled(s, 'projectTools');
        if (this.busy() || l.workspace.private || !a || arg.id !== a.id || arg.project !== l.workspace.active)
          throw Error('Reopen this project after the active request.');
        const doc = l.data(arg.target).at(-1);
        if (!doc || doc.version !== arg.expected)
          throw Error('Document changed. Reopen to review the latest revision.');
        const patch = arg.patch;
        const next = { ...doc };
        if (typeof patch.body === 'string' && doc.kind !== 'app') next.body = patch.body;
        if (typeof patch.html === 'string' && doc.kind === 'app') next.html = patch.html;
        if (
          doc.table &&
          Array.isArray(patch.table) &&
          patch.table.length >= 2 &&
          patch.table.length <= Math.max(doc.table.length, 2001) &&
          patch.table[0]?.length === doc.table[0].length
        )
          next.table = patch.table;
        if (['ocean', 'mint', 'violet'].includes(patch.theme)) next.theme = patch.theme;
        require('./connected').inspect(next);
        const selected = l.active;
        const saved = l.save(next, doc.id, doc.version);
        if (doc.id !== selected.id) l.active = selected;
        return {
          version: saved.version,
          versions: l
            .data(doc.id)
            .map((x) => x.version)
            .reverse(),
        };
      }
      if (!a || !match) throw Error('Reopen the latest version.');
      if (op === 'previewCode') {
        enabled(s, 'projectTools');
        if (
          this.busy() ||
          l.workspace.private ||
          l.workspace.active !== arg.project ||
          a.kind !== 'app' ||
          a.id !== arg.target ||
          a.version !== arg.expected
        )
          throw Error('Reopen the saved app.');
        this.discardGuest();
        return this.preview(a.html);
      }
      if (op === 'saveDesign') {
        enabled(s, 'projectTools');
        if (
          this.busy() ||
          l.workspace.private ||
          l.workspace.active !== arg.project ||
          ['app', 'choice', 'sip'].includes(a.kind)
        )
          throw Error('Reopen the document in the original project.');
        const design = require('../ui/design').check(arg.design);
        const saved = l.save({ ...a, design }, a.id, a.version);
        return { version: saved.version, versions: this.versions() };
      }
      if (['linkedPreview', 'linkedApply', 'linkedUndo', 'linkedRedo'].includes(op)) {
        enabled(s, 'calendar');
        enabled(s, 'projectTools');
        if (this.busy() || !a.event || arg.project !== l.workspace.active || l.workspace.private)
          throw Error('Reopen the linked project after the current task.');
        const key = [arg.project, a.id, a.version, a.event].join('/');
        if (op === 'linkedPreview') {
          const preview = this.linked(arg);
          this.previewKey = key + '/' + preview.rev;
          this.historyOp = preview.undo ? 'linkedUndo' : preview.redo ? 'linkedRedo' : null;
          return preview;
        }
        if (this.previewKey !== key + '/' + arg.rev) throw Error('Preview the event first.');
        const rev = this.linked({ ...arg, allowed: op === this.historyOp });
        this.previewKey = null;
        const updated = l.select(a.id);
        await this.show(updated);
        return rev;
      }
      if (['switch', 'split', 'tabs', 'rename', 'collectionExport'].includes(op)) {
        enabled(s, 'projectTools');
        if (this.busy()) throw Error('Finish the current request first.');
        if (op === 'switch') return this.show(l.select(arg.target));
        if (op === 'tabs') return l.tabs(a, arg.change);
        if (op === 'rename') {
          const title = String(arg.title).trim().slice(0, 160);
          if (!title) throw Error('Choose a title.');
          return this.show(l.save({ ...a, title }, a.id, a.version));
        }
        if (op === 'collectionExport') {
          enabled(s, 'files');
          const zip = new (require('jszip'))(),
            project = l.workspace.active;
          for (const t of l.tabs(a).filter((t) => !a.group || a.group === t.group)) {
            const x = l.data(t.id).at(-1);
            zip.file(
              t.title.replace(/[^a-z0-9 -]/gi, '_').slice(0, 70) + '-' + t.id.slice(0, 8) + '.html',
              exportHTML(x),
            );
          }
          const bytes = await zip.generateAsync({ type: 'nodebuffer' });
          await require('jszip').loadAsync(bytes, { checkCRC32: true });
          enabled(s, 'files');
          enabled(s, 'projectTools');
          if (project !== l.workspace.active || l.active !== a) throw Error('Project changed.');
          return l.export('Collection', 'zip', bytes);
        }
        const x = l.data(arg.target).at(-1);
        if (!x) throw Error('Reopen this artifact.');
        return {
          title: x.title,
          version: x.version,
          body: x.body,
          table: x.table,
          id: x.id,
          html: x.html,
          theme: x.theme,
          binding: x.binding,
          params: x.params,
          kind: x.kind,
        };
      }
      if (!['compare', 'restore', 'export', 'edit', 'refresh', 'adjust', 'folder', 'link'].includes(op))
        throw Error('Unsupported artifact action.');
    }
    if (op === 'list') {
      return {
        project: l.workspace.active,
        items: s.projectTools ? l.list() : [],
        skills: s.projectTools ? l.skills() : [],
        builtins: builtin,
        notes: s.projectTools ? l.notes() : {},
        actions: l.actions(),
        attachment: l.attachment && path.basename(l.attachment.file),
      };
    }
    if (op === 'detach') {
      l.attachment = null;
      return;
    }
    enabled(s, 'projectTools');
    if (op === 'folder') {
      if (await shell.openPath(l.dir('exports'))) throw Error('Could not open exports.');
      return;
    }
    if (this.busy()) throw Error('Finish the current request first.');
    switch (op) {
      case 'attach': {
        const file =
          arg.file ||
          (
            await dialog.showOpenDialog({
              properties: ['openFile'],
              filters: [
                {
                  name: 'Images, videos, PDF and CSV',
                  extensions: ['png', 'jpg', 'jpeg', 'webp', 'mp4', 'webm', 'pdf', 'csv'],
                },
              ],
            })
          ).filePaths[0];
        if (file) this.attach(file);
        return;
      }
      case 'open':
        return this.show(l.select(arg.id));
      case 'remove':
        l.remove(arg.id);
        if (!l.active) this.close();
        return;
      case 'summary':
        l.remember(arg.key, arg.value);
        this.models.switchProject();
        return;
      case 'forget':
        l.forget();
        this.models.switchProject();
        l.reset();
        this.close();
        return;
      case 'skillPreview': {
        let item;
        if (arg.link) {
          enabled(s, 'research');
          item = await importGitHub(arg.link);
        } else {
          const choice = await dialog.showOpenDialog({ properties: ['openDirectory'] });
          if (choice.canceled) return;
          const file = path.join(choice.filePaths[0], 'SKILL.md'),
            st = fs.lstatSync(file);
          if (!st.isFile() || st.isSymbolicLink() || st.size > 64000)
            throw Error('Select a folder with a small SKILL.md.');
          item = parseSkill(fs.readFileSync(file, 'utf8'), 'Local folder');
        }
        this.review = { item, project: l.workspace.active };
        return item;
      }
      case 'skillAdd':
        if (!this.review || this.review.project !== l.workspace.active || this.review.item.hash !== arg.hash)
          throw Error('Review the skill again.');
        l.skill(this.review.item);
        this.review = null;
        return;
      case 'skillRestore':
        return l.restoreSkill(arg.name);
      case 'skillRemove':
        l.skill({ name: arg.name }, true);
        return;
      case 'compare': {
        const older = l.data(a.id).find((row) => row.version === arg.n);
        if (!older) throw Error('Version no longer available.');
        return require('./office').changes(older, a);
      }
      case 'restore':
        return this.show(l.restore(arg.n));
      case 'adjust': {
        if (a.kind !== 'sip') throw Error('Select a calculator.');
        const { monthly, years, rate, step } = arg.params;
        const params = { monthly, years, rate, step };
        calculateSIP(params);
        const saved = l.save({ ...a, params }, a.id, a.version);
        return { version: saved.version, versions: this.versions() };
      }
      case 'edit':
        l.focus = 'artifact';
        return this.submit(arg.text, false, false, true);
      case 'refresh':
        return this.submit('Refresh sources');
      case 'link': {
        enabled(s, 'browser');
        const url = publicUrl(a.sources[arg.index].url);
        const page = await (await this.browser.start()).newPage();
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        return page.bringToFront();
      }
      case 'export': {
        const file = await this.exportArtifact(a, arg.format);
        shell.showItemInFolder(file);
        return;
      }
    }
  }
}
module.exports = { Studio, exportCSV, exportHTML };
