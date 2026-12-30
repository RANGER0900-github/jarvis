'use strict';
const clean = (value) => String(value ?? '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
async function workbook(table) {
  if (!table?.length || !table.every(Array.isArray)) throw Error('Choose an artifact with tabular data.');
  const rows = table.map((row, i) =>
    row.map((value) => {
      const v = typeof value === 'number' && Number.isFinite(value) ? value : clean(value);
      if (typeof v === 'string' && v.length > 32767)
        throw Error('A cell is too long for Excel. Export CSV instead.');
      return i ? v : { value: v, fontWeight: 'bold', backgroundColor: '#153949', color: '#FFFFFF' };
    }),
  );
  const columns = rows[0].map((_, j) => ({
    width: Math.min(62, Math.max(14, ...table.slice(0, 150).map((r) => clean(r[j]).length + 3))),
  }));
  return require('write-excel-file/node').default(rows, { columns, stickyRowsCount: 1 }).toBuffer();
}
async function slides(a) {
  const Pptx = require('pptxgenjs'),
    ppt = new Pptx();
  ppt.layout = 'LAYOUT_WIDE';
  ppt.author = 'Jarvis';
  ppt.title = clean(a.title);
  if (a.design?.mode === 'Slides') {
    const D = require('../ui/design'),
      design = D.check(a.design);
    const [bg, accent, ink] = D.palettes[design.palette].map((x) => x.slice(1));
    const pages = new Map();
    for (const n of [...design.nodes].sort((a, b) => a.page - b.page)) {
      if (!pages.has(n.page)) {
        const page = ppt.addSlide();
        page.background = { color: bg };
        pages.set(n.page, page);
        page.addText(clean(a.title), { x: 0.15, y: 7.2, w: 13, h: 0.22, fontSize: 9, color: accent });
      }
      const slide = pages.get(n.page);
      const rect = {
        x: (n.x * 13.333) / 100,
        y: (n.y * 7.5) / 100,
        w: (n.width * 13.333) / 12,
        h: (n.height * 7.5) / 100,
        rotate: n.rotation,
      };
      if (n.type === 'Table' && a.table)
        slide.addTable(
          a.table.slice(0, 101).map((r) => r.map(clean)),
          { ...rect, fontSize: 11, color: ink, autoPage: false },
        );
      else if (n.type === 'Bars' && D.bars(a.table).length) {
        const data = D.bars(a.table);
        slide.addChart(
          ppt.ChartType.bar,
          [{ name: clean(n.text), labels: data.map((r) => r[0]), values: data.map((r) => r[1]) }],
          { ...rect, chartColors: [accent], catAxisLabelColor: ink, valAxisLabelColor: ink },
        );
      } else if (n.type === 'Divider')
        slide.addShape(ppt.ShapeType.line, { ...rect, h: 0, line: { color: accent } });
      else
        slide.addText(clean(n.type === 'Source' ? a.body || a.title : n.text), {
          ...rect,
          fontSize: n.size * 0.96,
          bold: n.type === 'Heading',
          color: n.type === 'Heading' ? accent : n.type === 'Shape' ? bg : ink,
          ...(n.type === 'Shape' ? { fill: { color: accent } } : {}),
          fit: 'shrink',
          valign: 'top',
        });
    }
    return ppt.write({ outputType: 'nodebuffer', compression: true });
  }
  const series = a.table?.map((row) => row.join('   ·   ')) || [];
  const lines = [...clean(a.body).split(/\n+/), ...series]
    .map((s) => s.replace(/^#+\s*|\*\*/g, '').trim())
    .filter(Boolean);
  if (!lines.length) throw Error('Choose a written report or table for a slide deck.');
  function add(kicker, title, body = '') {
    const slide = ppt.addSlide();
    slide.background = { color: '10182C' };
    const text = (s, x, y, w, h, sz, color, bold = false) =>
      slide.addText(clean(s), {
        x,
        y,
        w,
        h,
        fontFace: 'Aptos',
        fontSize: sz,
        color,
        bold,
        margin: 0,
        fit: 'shrink',
        valign: 'middle',
        paraSpaceAfter: 9,
      });
    text(kicker, 0.83, 0.55, 11.6, 0.42, 13, '72E8CF', true);
    text(title, 0.8, body ? 1.17 : 1.9, 11.7, body ? 1.05 : 3, body ? 32 : 48, 'F1F5FF', true);
    if (body) text(body, 0.84, 2.45, 11.43, 4.1, 21, 'CAD7EF');
    text('J A R V I S    /    S T U D I O', 0.85, 6.88, 6, 0.28, 10, '93ACD2');
    text(String(ppt._slides?.length || 1).padStart(2, '0'), 11.97, 6.88, 0.7, 0.28, 11, '72E8CF');
  }
  add('BRIEFING    /    ' + new Date().toISOString().slice(0, 10), a.title);
  const chunks = lines.flatMap((s) => s.match(/[\s\S]{1,310}/gu) || []);
  if (chunks.length > 180) throw Error('Shorten this report before creating slides.');
  for (let i = 0; i < chunks.length; i += 3)
    add('OVERVIEW    /    ' + (1 + i / 3), a.title, chunks.slice(i, i + 3).join('\n\n'));
  const sources = a.sources || [];
  for (let i = 0; i < sources.length; i += 3)
    add(
      'EVIDENCE',
      'Sources',
      sources
        .slice(i, i + 3)
        .map((s, j) => '[' + (i + j + 1) + '] ' + s.title + '\n' + s.url)
        .join('\n\n'),
    );
  return ppt.write({ outputType: 'nodebuffer', compression: true });
}
function changes(old, current) {
  const keys = ['title', 'body', 'html', 'params', 'table', 'sources', 'bank', 'method'];
  return keys
    .filter((k) => JSON.stringify(old[k]) !== JSON.stringify(current[k]))
    .map((key) => {
      const preview = (v) => clean(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 900);
      return { key, before: preview(old[key]), after: preview(current[key]) };
    });
}
module.exports = { slides, workbook, changes };
