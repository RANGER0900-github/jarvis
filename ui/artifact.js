'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const fmt = (n) =>
  Math.round(n).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const standalone = !window.jarvis;
const say = (s) => {
  if ($('feedback')) $('feedback').textContent = s;
};
let activeProject;
let a,
  chart,
  old,
  mode = 'chart',
  saving,
  busy = false,
  timer;
function send(op, extra = {}) {
  if (!standalone) return window.jarvis.call('artifact', { op, id: a?.id, version: a?.version, ...extra });
}
function error(e) {
  say(e.message || 'Could not complete this action.');
}
const table = (rows) =>
  '<div class="table"><table>' +
  rows
    .map(
      (r, i) =>
        '<tr>' +
        r.map((x) => (i ? '<td>' + inline(x) + '</td>' : '<th>' + esc(x) + '</th>')).join('') +
        '</tr>',
    )
    .join('') +
  '</table></div>';
const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/\[(\d+)\]/g, (_, n) =>
      a.sources?.[Number(n) - 1] ? '<a href="#ref' + n + '">[' + n + ']</a>' : _,
    );
function textBlock(body) {
  let i = 0;
  return (
    '<div class="copy ' +
    (a.kind === 'visual' ? 'flow' : '') +
    '">' +
    String(body || '')
      .split(/\n/)
      .map((line) => {
        const s = line.trim();
        if (!s || (a.table && s.startsWith('|'))) return '';
        if (/^#+ /.test(s)) return '<h2>' + inline(s.replace(/^#+ /, '')) + '</h2>';
        if (/^(?:\d+[.)]|[-*])\s/.test(s))
          return (
            '<div class="step"><span class="index">' +
            String(++i).padStart(2, '0') +
            '</span><div>' +
            inline(s.replace(/^(?:\d+[.)]|[-*])\s*/, '')) +
            '</div></div>'
          );
        return '<p>' + inline(s) + '</p>';
      })
      .join('') +
    '</div>'
  );
}
function refs() {
  if (!a.sources?.length) return '';
  return (
    '<details id="references"><summary>Sources & evidence · ' +
    a.sources.length +
    '</summary>' +
    a.sources
      .map((s, i) => {
        let url;
        try {
          url = new URL(s.url);
          if (url.protocol !== 'https:') return '';
        } catch {
          return '';
        }
        return (
          '<div class="source" id="ref' +
          (i + 1) +
          '"><span class="index">' +
          (i + 1) +
          '</span><div><strong><a href="' +
          esc(url.href) +
          '" data-link="' +
          i +
          '">' +
          esc(s.title) +
          '</a></strong><small>' +
          esc(url.hostname) +
          (s.date ? ' · Published ' + esc(s.date.slice(0, 10)) : '') +
          ' · Checked ' +
          esc(s.checked.slice(0, 10)) +
          '</small><p class="note">' +
          esc(s.excerpt.slice(0, 450)) +
          '</p></div></div>'
        );
      })
      .join('') +
    '</details>'
  );
}
const colors = ['#71eed6', '#a49aff', '#f6bd6b'];
function graph(labels, series, currency = false, bar = false) {
  chart?.dispose();
  chart = echarts.init($('plot'), null, { renderer: 'svg' });
  chart.setOption({
    animation: !a.reduce && !matchMedia('(prefers-reduced-motion: reduce)').matches,
    animationDuration: 530,
    color: colors,
    grid: { left: 6, right: 12, top: 16, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      renderMode: 'richText',
      confine: true,
      valueFormatter: (v) => (currency ? fmt(v) : v),
    },
    xAxis: {
      type: 'category',
      boundaryGap: bar,
      data: labels,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: '#949ab2', hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      axisLabel: {
        color: '#949ab2',
        formatter: (n) =>
          new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(n),
      },
      splitLine: { lineStyle: { color: '#8f96c225', type: 'dashed' } },
    },
    series: series.map(([name, data], i) => ({
      name,
      data,
      type: bar ? 'bar' : 'line',
      smooth: 0.23,
      showSymbol: false,
      lineStyle: { width: i ? 2 : 3, type: i === 1 ? 'dashed' : 'solid' },
      itemStyle: { borderRadius: 6 },
      areaStyle:
        !i && !bar
          ? {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#60efcf60' },
                { offset: 1, color: '#60efcf00' },
              ]),
            }
          : undefined,
    })),
  });
}
function project() {
  const p = a.params;
  const { paid, sip, gain, points, rd, term } = calculateSIP(p, a.bank);
  $('estimate').textContent = fmt(sip);
  $('totals').innerHTML =
    '<div><small>Total invested</small><b>' +
    fmt(paid) +
    '</b></div><div><small>Projected growth</small><b class="mint">' +
    fmt(gain) +
    '</b></div>' +
    (term
      ? '<div><small>Canara RD · ' + term.rate + '%</small><b>' + fmt(rd) + '</b></div>'
      : '<div><small>Growth multiple</small><b>' + (sip / paid).toFixed(2) + '×</b></div>');
  $('legend').innerHTML =
    '<span>SIP projection</span><span>Contributions</span>' + (term ? '<span>Recurring deposit</span>' : '');
  $('bank').textContent = term
    ? 'Canara Bank · ' +
      term.period +
      ' · ' +
      term.rate +
      '% p.a. · Effective ' +
      a.bank.effective +
      '. Quarterly compounding, estimated with monthly equivalents for general public deposits below ₹3 crore.'
    : a.canara
      ? a.bank
        ? 'No matching deposit for these inputs. Use fixed monthly instalments in multiples of ₹50 and an eligible term up to ten years.'
        : 'Bank rate unavailable. Check official sources or refresh. No deposit rate was assumed.'
      : '';
  const series = [
    ['SIP', [0, ...points.map((x) => x.sip)]],
    ['Invested', [0, ...points.map((x) => x.paid)]],
  ];
  if (term) series.push(['Deposit', [0, ...points.map((x) => x.rd)]]);
  if (mode === 'chart') graph(['0', ...points.map((x) => 'Y' + x.year)], series, true);
  else
    $('yearsTable').innerHTML = table([
      ['Year', 'Invested', 'SIP', ...(term ? ['RD'] : [])],
      ...points.map((x) => [x.year, fmt(x.paid), fmt(x.sip), ...(term ? [fmt(x.rd)] : [])]),
    ]);
}
const inputs = [
  ['monthly', 'Monthly SIP · ₹', 1, 10000000, 100000, 500],
  ['years', 'Duration · years', 1, 50, 40, 1],
  ['rate', 'Expected return · %', -50, 50, 30, 0.5],
  ['step', 'Yearly step-up · %', 0, 30, 30, 1],
];
function calculator() {
  return (
    '<div class="grid"><div class="card"><h3>Investment details</h3><div class="fields">' +
    inputs
      .map(
        ([k, label, min, max, limit, step]) =>
          '<label><div class="line">' +
          label +
          '<input id="' +
          k +
          '" type="number" min="' +
          min +
          '" max="' +
          max +
          '" step="' +
          (k === 'years' ? 1 : 'any') +
          '" value="' +
          a.params[k] +
          '"></div><input aria-label="' +
          label +
          '" type="range" id="r' +
          k +
          '" min="' +
          (k === 'monthly' ? 500 : k === 'rate' ? 0 : min) +
          '" max="' +
          limit +
          '" step="' +
          step +
          '" value="' +
          a.params[k] +
          '"></label>',
      )
      .join('') +
    '</div><small>Amounts in Indian rupees. Adjust a slider or type an exact value.</small></div><div class="card"><div class="topline"><div><small>Projected value</small><div id="estimate" class="value"></div></div><div class="switch"><button class="active" id="chartMode">Chart</button><button id="tableMode">Table</button></div></div><div id="legend" class="legend"></div><div id="plot"></div><div id="yearsTable" hidden></div><div class="numbers" id="totals"></div></div></div><div class="note" id="bank"></div><details><summary>How the projection works</summary><p class="note">The contribution is invested at the start of each month. The balance grows by the assumed annual percentage divided by twelve. The optional increase applies each year. Returns are hypothetical and exclude taxes and fees. SIP returns depend on markets. A bank deposit follows its own terms.</p></details>'
  );
}
async function flush() {
  if (!standalone) await savePanes();
  clearTimeout(timer);
  if (standalone || a?.kind !== 'sip') return;
  if (saving) await saving;
  if (JSON.stringify(a.params) === old) return;
  const params = { ...a.params };
  const id = a.id;
  saving = send('adjust', { params })
    .then((r) => {
      if (a.id === id) {
        a.version = r.version;
        old = JSON.stringify(params);
        versions(r.versions);
        say('Saved · v' + a.version);
      }
    })
    .finally(() => {
      saving = null;
    });
  await saving;
}
function setupCalc() {
  old = JSON.stringify(a.params);
  for (const [k] of inputs) {
    for (const input of [$(k), $('r' + k)]) {
      input.oninput = () => {
        if (!input.value || !input.validity.valid) {
          say('Enter a value within range.');
          return;
        }
        a.params[k] = Number(input.value);
        (input === $(k) ? $('r' + k) : $(k)).value = input.value;
        project();
        clearTimeout(timer);
        timer = setTimeout(() => flush().catch(error), 460);
      };
      input.onchange = () => {
        input.value = a.params[k];
      };
    }
  }
  const choose = (m) => {
    mode = m;
    $('plot').hidden = m !== 'chart';
    $('yearsTable').hidden = m === 'chart';
    $('chartMode').classList.toggle('active', m === 'chart');
    $('tableMode').classList.toggle('active', m !== 'chart');
    project();
  };
  $('chartMode').onclick = () => choose('chart');
  $('tableMode').onclick = () => choose('table');
  choose('chart');
}
function setupData() {
  const [head, ...data] = a.table;
  const choices = head.map((name, i) => '<option value="' + i + '">' + esc(name) + '</option>').join('');
  $('category').innerHTML = $('metric').innerHTML = choices;
  $('metric').value = '1';
  const update = () => {
    const rows = data.filter((row) => row.join(' ').toLowerCase().includes($('filter').value.toLowerCase()));
    const numbers = rows.map((row) => {
      const raw = String(row[$('metric').value] ?? '')
        .replace(/[,₹$%]/g, '')
        .trim();
      return raw ? Number(raw) : NaN;
    });
    $('plot').hidden = !rows.length || numbers.some((n) => !Number.isFinite(n));
    if (!$('plot').hidden)
      graph(
        rows.map((r) => r[$('category').value]),
        [[head[$('metric').value], numbers]],
        false,
        $('kind').value === 'bar',
      );
    $('dataset').innerHTML = table([head, ...rows]);
  };
  for (const id of ['category', 'metric', 'filter', 'kind']) $(id).oninput = update;
  update();
}
function versions(items) {
  if (!standalone)
    $('versions').innerHTML = items
      .map((v, i) =>
        i
          ? '<option value="compare-' +
            v +
            '">Compare v' +
            v +
            '</option><option value="' +
            v +
            '">Restore v' +
            v +
            '</option>'
          : '<option value="' + v + '">v' + v + '</option>',
      )
      .join('');
}
function render(data) {
  a = data.artifact;
  activeProject = data.project;
  $('paper').dataset.theme = a.theme || 'ocean';
  if (!standalone) {
    panes.clear();
    $('linked').hidden = !a.event || a.kind === 'app';
    $('eventChanges').close();
  }
  if (!standalone && data.tabs) {
    $('otherDoc').hidden = true;
    document.querySelector('main').classList.remove('divided');
    drawTabs(data.tabs);
  }
  mode = 'chart';
  chart?.dispose();
  chart = null;
  clearTimeout(timer);
  $('paper').classList.toggle('reduce', !!a.reduce);
  $('paper').hidden = false;
  const title = {
    sip: 'Investment planner',
    app: 'Interactive app',
    table: 'Data explorer',
    guide: 'Step-by-step guide',
    compare: 'Comparison',
    report: 'Document',
    research: 'Research notes',
    media: 'Web collection',
    choice: 'Investment planner',
    visual: 'Visual guide',
  }[a.kind];
  let html =
    '<div class="eyebrow">' +
    esc(title || 'Artifact') +
    '</div><h1>' +
    esc(a.title) +
    '</h1><div class="small">' +
    esc(
      a.kind === 'sip'
        ? 'Explore a monthly investment over time. Returns are illustrative.'
        : a.method || 'Saved in ' + data.project,
    ) +
    '</div>';
  if (a.shot?.startsWith('data:image/'))
    html += '<img width="100%" src="' + esc(a.shot) + '" alt="App preview">';
  if (a.kind === 'sip') html += calculator();
  if (a.kind === 'choice')
    html +=
      '<div class="actions"><button data-bank="canara">Canara Bank · India</button><button data-bank="canada">India vs Canada</button></div>';
  if (a.kind === 'app') html += '<div id="guest"></div>';
  if (a.kind === 'table')
    html +=
      '<div class="actions"><select aria-label="Category" id="category"></select><select aria-label="Series" id="metric"></select><select aria-label="Chart type" id="kind"><option value="bar">Bars</option><option value="line">Line</option></select><input type="search" id="filter" placeholder="Filter rows…"></div><div id="plot"></div><div id="dataset"></div>';
  else if (a.table) html += table(a.table);
  html += textBlock(a.body);
  if (a.media)
    html += a.media
      .map(
        (m, i) =>
          '<div class="source"><span class="index">' +
          (i + 1) +
          '</span><div><strong>' +
          esc(m.title || m.kind) +
          '</strong><small>' +
          esc(m.url.slice(0, 130)) +
          '</small></div><button data-media="Analyze ' +
          (i + 1) +
          '">Analyze</button><button data-media="Save ' +
          (i + 1) +
          '">Save</button></div>',
      )
      .join('');
  $('paper').innerHTML = html + refs();
  if (a.design) {
    const layout = document.createElement('div');
    $('paper').querySelector('h1')?.after(layout);
    StudioDesign.render(layout, a.design, a);
  }
  if (!standalone && a.binding?.conflicts?.length) {
    const banner = document.createElement('details');
    banner.innerHTML =
      '<summary>Calendar changed · kept your edits to ' +
      esc(a.binding.conflicts.join(', ')) +
      '</summary><pre>' +
      esc(JSON.stringify(a.binding.base, null, 2)) +
      '</pre>';
    $('paper').prepend(banner);
  }
  if (a.kind === 'sip') setupCalc();
  if (a.kind === 'table') setupData();
  if (standalone) return;
  $('source').hidden = true;
  $('code').textContent = 'Code';
  $('code').hidden = a.kind === 'choice';
  $('refresh').hidden = !a.request || a.kind === 'choice';
  $('export').hidden = a.kind === 'choice';
  $('export').querySelector('[value="csv"]').disabled = !a.table && a.kind !== 'sip';
  $('export').querySelector('[value="xlsx"]').disabled = !a.table && a.kind !== 'sip';
  $('export').querySelector('[value="pptx"]').disabled = !a.table && !a.body && a.kind !== 'sip';
  $('versions').hidden = a.kind === 'choice';
  versions(data.versions);
  say('Saved · v' + a.version);
  $('paper').parentElement.scrollTop = 0;
  if (a.kind === 'app') position();
}
function position() {
  if (standalone || a?.kind !== 'app') return;
  if (!$('guest')) return;
  const r = $('guest').getBoundingClientRect();
  const y = Math.max(r.y, document.querySelector('header').offsetHeight);
  const bottom = Math.min(r.bottom, document.querySelector('footer').offsetTop);
  send('bounds', { rect: { x: r.x, y, width: r.width, height: bottom - y } }).catch(error);
}
addEventListener('resize', () => {
  chart?.resize();
  position();
});
async function edit(text) {
  if (busy || !text.trim()) return;
  await flush();
  await savePanes();
  await send('edit', { text });
  $('revise').querySelector('input').value = '';
}
const panes = new Map();
async function savePanes() {
  for (const flushPane of panes.values()) await flushPane();
}
if (standalone) {
  render({
    artifact: JSON.parse(
      new TextDecoder().decode(Uint8Array.from(atob($('payload').textContent), (c) => c.charCodeAt(0))),
    ),
    project: 'Jarvis',
  });
} else {
  document.querySelector('main').onscroll = position;
  window.jarvis.listen((type, data) => {
    if (type === 'artifact') render(data);
    if (type === 'view') {
      busy = ['working', 'approval', 'listening'].includes(data.phase);
      $('send').textContent = busy ? '■' : '↑';
      if (busy) say(data.phase === 'approval' ? 'Review the request above' : data.title || 'Listening…');
      else if (data.phase === 'error') say(data.text);
      else if (data.phase === 'done') say('Saved · v' + a.version);
    }
  });
  $('revise').onsubmit = (e) => {
    e.preventDefault();
    if (busy) return window.jarvis.call('cancel');
    edit($('revise').querySelector('input').value).catch(error);
  };
  $('paper').onclick = (e) => {
    const d = e.target.dataset;
    if (d.bank)
      edit(
        (d.bank === 'canada' ? 'India and Canada' : 'Canara') +
          ' bank SIP calculator ' +
          a.request.replace(/indian? canada bank/gi, ''),
      ).catch(error);
    if (d.media) edit(d.media).catch(error);
    if (d.link !== undefined) {
      e.preventDefault();
      send('link', { index: Number(d.link) }).catch(error);
    }
    if (e.target.hash?.startsWith('#ref')) $('references').open = true;
  };
  for (const id of ['close', 'full', 'library', 'refresh'])
    $(id).onclick = async () => {
      try {
        await flush();
        await send(id);
      } catch (e) {
        error(e);
      }
    };
  $('code').onclick = async () => {
    await flush();
    $('paper').hidden = !$('paper').hidden;
    $('source').hidden = !$('paper').hidden;
    $('code').textContent = $('source').hidden ? 'Code' : 'Preview';
    $('source').textContent =
      a.html || (a.kind === 'sip' ? calculateSIP.toString() + '\n\n' : '') + JSON.stringify(a, null, 2);
    position();
    chart?.resize();
  };
  $('versions').onchange = async (e) => {
    const selected = e.target.value;
    const n = +selected.replace('compare-', '');
    e.target.selectedIndex = 0;
    try {
      await flush();
      if (selected.startsWith('compare-')) {
        const rows = await send('compare', { n });
        $('difference').innerHTML =
          '<p>v' +
          n +
          ' → v' +
          a.version +
          '</p>' +
          (rows
            .map(
              (r) =>
                '<h3>' +
                esc(r.key) +
                '</h3><section><div>' +
                esc(r.before) +
                '</div><div>' +
                esc(r.after) +
                '</div></section>',
            )
            .join('') || 'No content changes.');
        $('comparison').showModal();
        return;
      }
      await send('restore', { n });
    } catch (e) {
      error(e);
    }
  };
  $('export').onchange = async (e) => {
    const format = e.target.value;
    e.target.value = '';
    if (!format) return;
    try {
      await flush();
      say('Exporting…');
      await send('export', { format });
      say('Saved · Open exports');
    } catch (e) {
      error(e);
    }
  };
  $('feedback').onclick = () => send('folder').catch(error);
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
      if (busy) window.jarvis.call('cancel');
      else $('close').click();
    }
  });
}
function drawTabs(tabs) {
  const root = $('documentTabs');
  root.hidden = false;
  root.innerHTML =
    tabs
      .map(
        (x) =>
          '<button draggable="true" data-doc="' +
          esc(x.id) +
          '" aria-pressed="' +
          (x.id === a.id) +
          '">' +
          (x.pinned ? '◆ ' : '') +
          esc(x.title) +
          '</button>',
      )
      .join('') +
    (!['app', 'choice', 'sip'].includes(a.kind) ? '<button data-cmd="design">✦ Design</button>' : '') +
    '<button data-cmd="compose">Edit</button><button data-cmd="pin">Pin</button><button data-cmd="rename">Rename</button><button data-cmd="close">Close tab</button><button data-cmd="zip">Export ZIP</button>' +
    (tabs.length > 1
      ? '<select aria-label="Compare side by side" id="splitDoc"><option value="">Split view</option>' +
        tabs
          .filter((t) => t.id !== a.id)
          .map((t) => '<option value="' + esc(t.id) + '">' + esc(t.title) + '</option>')
          .join('') +
        '</select>'
      : '');
  const update = async (change) => drawTabs(await send('tabs', { change }));
  root.ondragstart = (e) => e.dataTransfer.setData('text/plain', e.target.dataset.doc);
  root.ondragover = (e) => e.preventDefault();
  root.ondrop = (e) => {
    e.preventDefault();
    update({ move: e.dataTransfer.getData('text/plain'), before: e.target.dataset.doc }).catch(error);
  };
  root.onclick = async (e) => {
    try {
      const { doc, cmd } = e.target.dataset;
      if (busy || saving) return say('Wait for the current edit to finish.');
      if (!doc && !cmd) return;
      await savePanes();
      if (cmd === 'design') return await designDocument();
      if (cmd === 'compose') {
        if (panes.has(a.id)) return send('switch', { target: a.id });
        if (a.kind === 'app') await send('bounds', { rect: { x: 0, y: 0, width: 0, height: 0 } });
        return compose($('paper'), a);
      }
      if (doc && doc !== a.id) await send('switch', { target: doc });
      if (cmd === 'pin') await update({ pin: a.id });
      if (cmd === 'zip') say('Saved ' + (await send('collectionExport')));
      if (cmd === 'close') {
        const rest = await send('tabs', { change: { close: a.id } });
        if (rest.length) await send('switch', { target: rest.at(-1).id });
        else await send('close');
      }
      if (cmd === 'rename') {
        const input = document.createElement('input');
        input.value = a.title;
        input.maxLength = 160;
        e.target.replaceWith(input);
        input.select();
        input.onkeydown = (ev) => {
          if (ev.key === 'Enter') send('rename', { title: input.value }).catch(error);
          if (ev.key === 'Escape') drawTabs(tabs);
        };
      }
    } catch (e) {
      error(e);
    }
  };
  root.onchange = async (e) => {
    const id = e.target.value,
      box = $('otherDoc');
    try {
      await savePanes();
      for (const key of panes.keys()) if (key !== a.id) panes.delete(key);
      const x = id && (await send('split', { target: id }));
      box.hidden = !x;
      document.querySelector('main').classList.toggle('divided', !!x);
      if (x) compose(box, x);
      window.dispatchEvent(new Event('resize'));
    } catch (e) {
      error(e);
    }
  };
}
function compose(box, doc) {
  const app = doc.kind === 'app',
    project = activeProject;
  box.dataset.theme = doc.theme || 'ocean';
  box.innerHTML =
    '<h2>' +
    esc(doc.title) +
    '</h2><div class="composer"><div class="actions"><button data-save>Save</button><button data-preview>Preview</button><select aria-label="Accent"><option value="ocean">Ocean</option><option value="mint">Mint</option><option value="violet">Violet</option></select><small role="status"></small></div>' +
    (app
      ? ''
      : '<div class="actions"><button data-prefix="## ">Heading</button><button data-prefix="**">Bold</button><button data-prefix="- ">List</button></div>') +
    '<textarea aria-label="' +
    (app ? 'Application HTML' : 'Document text') +
    '"></textarea><div class="table"></div></div>';
  const get = (s) => box.querySelector(s),
    area = get('textarea'),
    status = get('small'),
    theme = get('select');
  area.placeholder = app
    ? 'Edit the isolated application HTML'
    : doc.table
      ? 'Add notes or describe the table…'
      : 'Start writing…';
  area.value = app ? doc.html : doc.body || '';
  if (app) {
    // Only expose explicitly prefixed CSS colour tokens. Never execute app code in the editor.
    const tools = document.createElement('div');
    tools.className = 'actions';
    const tokens = [
      ...new Set(
        [...area.value.matchAll(/--jarvis-[a-z0-9-]+(?=\s*:\s*#[a-f0-9]{6}\s*[;}])/gi)].map((x) => x[0]),
      ),
    ].slice(0, 16);
    for (const key of tokens) {
      const pattern = new RegExp('(' + key + '\\s*:\\s*)(#[a-f0-9]{6})(?=\\s*[;}])', 'gi');
      const label = document.createElement('label'),
        picker = document.createElement('input');
      label.textContent = key.slice(9) + ' ';
      picker.type = 'color';
      picker.value = pattern.exec(area.value)[2];
      picker.oninput = (e) => {
        e.stopPropagation();
        area.value = area.value.replace(pattern, (_, prefix) => prefix + picker.value);
        changed();
      };
      label.append(picker);
      tools.append(label);
    }
    const preview = document.createElement('button');
    preview.textContent = 'Run split preview';
    preview.onclick = async () => {
      await flushPane();
      await send('previewCode', { project, target: doc.id, expected: doc.version });
      positionSplit();
    };
    function positionSplit() {
      const r = box.getBoundingClientRect();
      send('bounds', {
        rect: {
          x: r.left + r.width * 0.53,
          y: Math.max(55, r.top + 8),
          width: r.width * 0.45,
          height: r.height - 35,
        },
      }).catch(error);
      box.querySelector('.composer').style.width = '51%';
    }
    if (doc.id === a.id) {
      tools.append(preview);
      area.before(tools);
    }
  }
  theme.value = box.dataset.theme;
  status.textContent = 'v' + doc.version;
  let dirty = false,
    delay,
    chain = Promise.resolve();
  const grid = get('.table');
  if (doc.table) {
    const table = document.createElement('table');
    function row(values) {
      const tr = table.insertRow();
      for (const value of values) {
        const input = document.createElement('input');
        input.value = value;
        input.setAttribute('aria-label', 'Row ' + table.rows.length + ' column ' + (tr.cells.length + 1));
        tr.insertCell().append(input);
      }
    }
    doc.table.forEach(row);
    const add = document.createElement('button');
    add.textContent = '+ Add row';
    add.onclick = () => {
      if (table.rows.length < 2001) {
        row(doc.table[0].map(() => ''));
        changed();
      }
    };
    grid.append(table, add);
  }
  function flushPane() {
    clearTimeout(delay);
    chain = chain
      .catch(() => {})
      .then(async () => {
        if (!dirty || !box.contains(area)) return;
        dirty = false;
        const patch = { theme: theme.value, [app ? 'html' : 'body']: area.value };
        if (doc.table)
          patch.table = Array.from(grid.querySelectorAll('tr'), (tr) =>
            Array.from(tr.querySelectorAll('input'), (x) => x.value),
          );
        try {
          const result = await send('revisePane', { project, target: doc.id, expected: doc.version, patch });
          Object.assign(doc, patch, { version: result.version });
          if (doc === a) versions(result.versions);
          status.textContent = dirty ? 'Editing…' : 'Saved · v' + doc.version;
        } catch (e) {
          dirty = true;
          status.textContent = 'Unsaved';
          throw e;
        }
      });
    return chain;
  }
  panes.set(doc.id, flushPane);
  function changed() {
    dirty = true;
    status.textContent = 'Editing…';
    box.dataset.theme = theme.value;
    clearTimeout(delay);
    delay = setTimeout(() => flushPane().catch(error), 850);
  }
  get('.composer').oninput = changed;
  for (const b of box.querySelectorAll('[data-prefix]'))
    b.onclick = () => {
      const p = b.dataset.prefix;
      area.setRangeText(
        p + area.value.slice(area.selectionStart, area.selectionEnd) + (p === '**' ? p : ''),
        area.selectionStart,
        area.selectionEnd,
        'end',
      );
      area.focus();
      changed();
    };
  get('[data-save]').onclick = () => flushPane().catch(error);
  get('[data-preview]').onclick = () =>
    savePanes()
      .then(() => send('switch', { target: doc.id }))
      .catch(error);
}

if (!standalone)
  $('linked').onclick = async () => {
    try {
      await savePanes();
      const dialog = $('eventChanges'),
        project = activeProject;
      const { current, suggested, rev, event, zone, undo, redo, recurring, documents, conflicts } =
        await send('linkedPreview', {
          project,
        });
      const labels = {
        day: 'Start date',
        end: 'End date',
        time: 'Local time',
        duration: 'Duration in minutes',
        alerts: 'Reminder minutes before event, separated by commas',
        checklist: 'Tasks · one per line, [x] for done',
      };
      const format = (k, v) =>
        k === 'links'
          ? v.join('\n')
          : k === 'checklist'
            ? v.map((x) => (x.done ? '[x] ' : '[ ] ') + x.text).join('\n')
            : k === 'alerts'
              ? v.join(', ')
              : String(v);
      dialog.innerHTML =
        '<h2>Review calendar changes</h2><p>' +
        esc(current.title) +
        ' · ' +
        esc(zone) +
        ' · v' +
        rev +
        '</p>' +
        (conflicts.length ? '<p>Review overlapping edits · ' + esc(conflicts.join(', ')) + '</p>' : '') +
        (recurring
          ? '<section><label>Change<select id="editScope"><option value="">Choose scope</option><option value="single">One occurrence</option><option value="future">This and future dates</option><option value="series">Entire series</option></select></label><div id="splitChoices" hidden>Occurrence date <input id="occurrenceDay" type="date" value="' +
            esc(current.day) +
            '"><p>Copy documents to the new event</p>' +
            documents
              .map(
                (x, i) => '<label><input type="checkbox" data-copy="' + i + '">' + esc(x.title) + '</label>',
              )
              .join('') +
            '</div></section>'
          : '') +
        Object.keys(current)
          .map((k) => {
            const before = format(k, current[k]),
              after = format(k, suggested[k] ?? current[k]);
            const type = ['end', 'day'].includes(k)
              ? 'date'
              : k === 'time'
                ? 'time'
                : k === 'duration'
                  ? 'number'
                  : 'text';
            return (
              '<section><label><input type="checkbox" data-select="' +
              k +
              '"> ' +
              esc(labels[k] || k) +
              ' </label><small>Current · ' +
              esc(before || 'Empty') +
              '</small>' +
              (['notes', 'checklist', 'links'].includes(k)
                ? '<textarea rows="4" aria-label="' +
                  k +
                  '" data-field="' +
                  k +
                  '">' +
                  esc(after) +
                  '</textarea>'
                : '<input aria-label="' +
                  k +
                  '" data-field="' +
                  k +
                  '" type="' +
                  type +
                  '" value="' +
                  esc(after) +
                  '">') +
              '</section>'
            );
          })
          .join('') +
        '<footer><span role="status"></span><button id="discardLink">Cancel</button>' +
        (undo ? '<button id="undoLink">Undo last edit</button>' : '') +
        (redo ? '<button id="redoLink">Redo</button>' : '') +
        '<button id="applyLink">Apply selected</button></footer>';
      const apply = async (op) => {
        try {
          const patch = {};
          if (op === 'linkedApply')
            for (const box of dialog.querySelectorAll('[data-select]:checked')) {
              const k = box.dataset.select,
                v = dialog.querySelector('[data-field="' + k + '"]').value.trim();
              if (v === format(k, current[k])) continue;
              patch[k] =
                k === 'links'
                  ? v
                    ? v.split('\n')
                    : []
                  : k === 'duration'
                    ? Number(v)
                    : k === 'alerts'
                      ? v
                        ? v.split(',').map((x) => (x.trim() ? Number(x) : NaN))
                        : []
                      : k === 'checklist'
                        ? v
                          ? v.split('\n').map((line) => ({
                              text: line.replace(/^\[[ x]\]\s*/i, '').trim(),
                              done: /^\[x\]/i.test(line),
                            }))
                          : []
                        : v;
            }
          const scope = $('editScope')?.value;
          const copies = Array.from(
            dialog.querySelectorAll('[data-copy]:checked'),
            (x) => documents[x.dataset.copy],
          );
          await send(op, {
            project,
            event,
            rev,
            patch,
            scope,
            occurrence: $('occurrenceDay')?.value,
            copies,
          });
          dialog.close();
          say(
            op !== 'linkedUndo' ? 'Calendar updated · Reopen Calendar here to undo' : 'Calendar edit undone',
          );
        } catch (e) {
          dialog.querySelector('[role=status]').textContent = e.message;
        }
      };
      $('discardLink').onclick = () => dialog.close();
      $('applyLink').onclick = () => apply('linkedApply');
      if (recurring)
        $('editScope').onchange = () => {
          $('splitChoices').hidden = !['single', 'future'].includes($('editScope').value);
        };
      if (redo) $('redoLink').onclick = () => apply('linkedRedo');
      if (undo) $('undoLink').onclick = () => apply('linkedUndo');
      dialog.showModal();
    } catch (e) {
      error(e);
    }
  };
