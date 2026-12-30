'use strict';
// A visual composition references the underlying report and table without rewriting either.
const StudioDesign = (() => {
  const types = [
    'Heading',
    'Paragraph',
    'Callout',
    'Checklist',
    'Metric',
    'Bars',
    'Table',
    'Source',
    'Divider',
    'Shape',
  ];
  const modes = ['Document', 'Dashboard', 'Slides'];
  const palettes = {
    Ocean: ['#10233b', '#71e4d1', '#eef7ff'],
    Iris: ['#231c42', '#c3adff', '#faf7ff'],
    Ink: ['#f4f5f9', '#344dac', '#15223c'],
    Forest: ['#103335', '#cbe784', '#ecfff3'],
  };
  function check(d) {
    if (
      d?.schema !== 2 ||
      !modes.includes(d.mode) ||
      !Object.hasOwn(palettes, d.palette) ||
      !Array.isArray(d.nodes) ||
      !d.nodes.length ||
      d.nodes.length > 500
    )
      throw Error('Choose a layout and up to 500 components.');
    const ids = new Set();
    for (const n of d.nodes) {
      if (
        !n ||
        typeof n.id !== 'string' ||
        !/^[a-z0-9-]{1,64}$/i.test(n.id) ||
        ids.has(n.id) ||
        !types.includes(n.type) ||
        typeof n.text !== 'string' ||
        n.text.length > 12000
      )
        throw Error('Invalid component or text length.');
      ids.add(n.id);
      for (const [key, min, max] of [
        ['size', 10, 96],
        ['width', 1, 12],
        ['x', 0, 95],
        ['y', 0, 95],
        ['height', 5, 100],
        ['page', 1, 100],
        ['rotation', -180, 180],
      ])
        if (!Number.isInteger(n[key]) || n[key] < min || n[key] > max)
          throw Error('Check ' + key + ' for ' + n.type);
    }
    return d;
  }
  function issues(d, a) {
    const warnings = new Set();
    for (const n of d.nodes) {
      if (['Table', 'Bars'].includes(n.type) && !a.table?.length)
        warnings.add('Add a data table to use charts and tables.');
      if (n.type === 'Bars' && a.table && !bars(a.table).length)
        warnings.add('The second column needs numeric values.');
      if (d.mode === 'Slides' && (n.x + (n.width * 100) / 12 > 100.01 || n.y + n.height > 100))
        warnings.add('A component extends beyond a slide.');
    }
    return [...warnings];
  }
  function bars(table) {
    return (table || [])
      .slice(1, 21)
      .filter((r) => String(r[1] ?? '').trim() && Number.isFinite(Number(r[1])))
      .map((r) => [String(r[0]), Number(r[1])]);
  }
  function render(root, d, a, selected) {
    check(d);
    const [bg, accent, ink] = palettes[d.palette];
    root.replaceChildren();
    root.className = 'designSurface ' + d.mode;
    root.style.setProperty('--d-bg', bg);
    root.style.setProperty('--d-highlight', accent);
    root.style.setProperty('--d-text', ink);
    const pages = new Map();
    const make = (tag, el, text) => {
      const x = document.createElement(tag);
      if (text != null) x.textContent = text;
      el.append(x);
      return x;
    };
    for (const n of [...d.nodes].sort((a, b) => (d.mode === 'Slides' ? a.page - b.page : 0))) {
      const p = d.mode === 'Slides' ? n.page : 1;
      if (!pages.has(p)) {
        const page = make('div', root);
        page.className = 'designPage';
        page.dataset.page = p;
        pages.set(p, page);
      }
      const x = make('div', pages.get(p));
      x.className = 'designNode ' + n.type + (selected === n.id ? ' chosen' : '');
      x.dataset.node = n.id;
      if (selected) {
        x.tabIndex = 0;
        x.setAttribute('role', 'button');
        x.setAttribute('aria-label', n.type + ' ' + n.text.slice(0, 50));
      }
      x.style.fontSize = n.size + 'px';
      if (d.mode === 'Dashboard') x.style.gridColumn = 'span ' + n.width;
      if (d.mode === 'Slides')
        Object.assign(x.style, {
          left: n.x + '%',
          top: n.y + '%',
          width: (n.width * 100) / 12 + '%',
          height: n.height + '%',
          transform: 'rotate(' + n.rotation + 'deg)',
          fontSize: n.size / 10 + 'cqw',
        });
      if (n.type === 'Divider') {
        make('hr', x);
        continue;
      }
      if (n.type === 'Source') x.textContent = a.body || a.title;
      else if (n.type === 'Table') {
        const table = make('table', x);
        for (const row of (a.table || []).slice(0, 101)) {
          const rowEl = make('tr', table);
          for (const val of row) make('td', rowEl, val);
        }
        if (a.table?.length > 101) make('small', x, 'First 100 rows · Full data below');
      } else if (n.type === 'Bars') {
        const data = bars(a.table),
          max = Math.max(1, ...data.map((r) => Math.abs(r[1])));
        make('strong', x, n.text);
        const plot = make('div', x);
        plot.className = 'designPlot';
        for (const [label, val] of data) {
          const column = make('div', plot);
          column.title = label + ' · ' + val;
          make('span', column, val);
          const bar = make('i', column);
          bar.style.height = (Math.abs(val) / max) * 68 + '%';
          if (val < 0) bar.style.background = '#ee987a';
          make('span', column, label);
        }
      } else if (n.type === 'Checklist') for (const line of n.text.split('\n')) make('div', x, '□  ' + line);
      else x.textContent = n.text;
      if (selected === n.id && d.mode !== 'Document') make('span', x).className = 'sizeGrip';
    }
  }
  return { types, modes, palettes, check, issues, bars, render };
})();
if (typeof module !== 'undefined') module.exports = StudioDesign;
