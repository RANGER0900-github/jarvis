'use strict';
const { Calendar } = require('../src/calendar');
const { Library } = require('../src/library');
const { refresh, templates } = require('../src/connected');
const { run } = require('../src/collection');
const flows = require('../src/flows');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'j81-'));
const vault = { seal: (x) => x, open: (x) => x },
  pass = 'randomized stress backup',
  workspace = { root, active: 'Stress', studioVault: vault };
const l = new Library(workspace);
const ctx = {
  workspace,
  library: l,
  settings: { projectTools: true },
  stage() {},
  signal: AbortSignal.timeout(900000),
  show() {},
};
let fail = true;
const generate = flows.run;
flows.run = async (item, ctx) => {
  if (fail && item.query.includes('budget')) throw Error('request limit');
  ctx.library.save({ kind: 'report', body: item.query });
};
async function batch() {
  for (let n = 0; n < 1000; n++) {
    fail = true;
    const first = await run(['guide', 'budget', 'checklist'], ctx);
    assert.equal(first.status, 'partial');
    fail = false;
    const second = await run([], ctx);
    assert.equal(second.artifacts.length, 3);
    for (const a of second.artifacts) l.remove(a.id);
  }
  console.log('1000 partial collections recovered');
  const e = { title: 'Plan', day: '2031-01-05', id: 'target', rev: 1, links: [], checklist: [] };
  const base = templates(e)[2];
  const doc = l.save({ ...base, event: e.id, binding: { slot: 2, base, rev: 1 } });
  e.artifacts = [{ id: doc.id, project: workspace.active }];
  doc.table[1][1] = 'manual edit';
  l.save(doc, doc.id, 1);
  for (let n = 0; n < 25000; n++) {
    e.rev++;
    e.day = '2031-02-' + String(1 + (n % 28)).padStart(2, '0');
    refresh(l, e);
    assert.equal(l.active.table[1][1], 'manual edit');
    assert.equal(l.active.table[3][0], e.day);
  }
  console.log('25000 linked refreshes preserved edits');
}
function backup() {
  for (let i = 0; i < 1000; i++) {
    const c = new Calendar(':memory:', vault);
    const live = [];
    for (let n = 0; n < 10; n++) {
      const f = c.addFile('ticket.pdf', require('node:crypto').randomBytes(24), false);
      const a = c.save({ day: '2031-02-01', title: 'Meeting ' + n, files: [f], alerts: [] });
      if (n % 3 === 0) c.save(a, true);
      else live.push([a, c.file(f.id).data]);
    }
    const b = c.backup(pass);
    const dest = new Calendar(':memory:', vault);
    dest.restore(b, pass);
    assert.equal(dest.events.size, live.length);
    assert.equal(dest.db.prepare('select count(*) as n from files').get().n, live.length);
    for (const [a, data] of live) assert.equal(dest.file(dest.events.get(a.id).files[0].id).data, data);
    c.close();
    dest.close();
  }
  console.log('1000 authenticated backup round trips / 10000 random files');
}
(async () => {
  try {
    if (process.argv[2] === 'backup') backup();
    else await batch();
  } finally {
    flows.run = generate;
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
