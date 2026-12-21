'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const { slides, workbook, changes } = require('../src/office');
const { identify } = require('../src/flows');
test('PowerPoint, workbook and version comparison use the saved artifact', async () => {
  const a = {
    title: 'Market report',
    body: 'Findings [1]',
    table: [
      ['Units', 'Title'],
      [500, '=2+3'],
    ],
    sources: [{ title: 'Public evidence', url: 'https://example.org/' }],
  };
  const ppt = await slides(a),
    sheet = await workbook(a.table);
  assert.ok(ppt.includes(Buffer.from('ppt/slides/slide3.xml')));
  assert.ok(sheet.includes(Buffer.from('xl/worksheets/sheet1.xml')));
  assert.deepEqual(changes({ ...a, title: 'old' }, a), [{ key: 'title', before: 'old', after: a.title }]);
  assert.equal(identify('Make a presentation about railways', {}).format, 'pptx');
  assert.equal(identify('Export as Excel', {}).format, 'xlsx');
});
