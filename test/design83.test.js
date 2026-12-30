'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../ui/design');
const slide = {
  id: 'a',
  type: 'Heading',
  text: 'Quarterly update',
  size: 32,
  width: 10,
  x: 5,
  y: 5,
  height: 20,
  rotation: 0,
  page: 1,
};
const design = {
  schema: 2,
  mode: 'Slides',
  palette: 'Forest',
  nodes: [slide, { ...slide, id: 'b', type: 'Bars', y: 30, height: 60, text: 'Revenue' }],
};
const doc = {
  title: 'Summary',
  design,
  table: [
    ['Quarter', 'Revenue'],
    ['Q1', 60],
    ['Q2', 32],
  ],
};
test('structured slides export editable headings and native chart data', async () => {
  const bytes = await require('../src/office').slides(doc);
  const zip = await require('jszip').loadAsync(bytes, { checkCRC32: true });
  assert.match(await zip.file('ppt/slides/slide1.xml').async('string'), /Quarterly update/);
  assert.match(await zip.file('ppt/charts/chart1.xml').async('string'), /Q1/);
  assert.deepEqual(D.issues(design, doc), []);
});
test('component validation rejects conflicting IDs, unsafe markup types and invalid geometry', () => {
  for (const patch of [{ type: 'iframe' }, { width: 13 }, { rotation: NaN }, { id: 'b' }, { x: -1 }]) {
    assert.throws(() => D.check({ ...design, nodes: [{ ...slide, ...patch }, design.nodes[1]] }));
  }
  assert.throws(() => D.check({ ...design, palette: 'constructor' }));
  assert.ok(D.issues(design, {}).length);
});
test('10,000 deterministic visual mutations preserve data and allow round trips', () => {
  const d = structuredClone(design);
  for (let i = 0; i < 10000; i++) {
    const n = d.nodes[i % 2];
    n.x = (i * 13) % 90;
    n.width = (i % 12) + 1;
    n.rotation = (i % 360) - 180;
    const saved = JSON.parse(JSON.stringify(d));
    assert.deepEqual(D.check(saved), d);
  }
  assert.equal(doc.design.nodes[0].x, 5);
});
test('English and Hinglish design commands only modify a matching component', () => {
  const { change, parse } = require('../src/design-edits');
  for (const q of ['Make the heading bigger', 'Is heading ko thoda bada karo']) {
    const d = change(design, parse(q));
    assert.equal(d.nodes[0].size, 36);
    assert.equal(design.nodes[0].size, 32);
  }
  assert.throws(() => change(design, parse('Make heading 3 bigger')));
});
