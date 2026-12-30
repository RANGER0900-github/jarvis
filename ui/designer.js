'use strict';
async function designDocument() {
  const doc = a,
    project = activeProject,
    dialog = $('designer'),
    D = StudioDesign;
  const node = (type, text, index = 0) => ({
    id: crypto.randomUUID(),
    type,
    text,
    size: type === 'Heading' ? 36 : 16,
    width: 10,
    height: [15, 46, 17][index % 3],
    x: 6,
    y: [4, 23, 74][index % 3],
    page: Math.min(100, 1 + Math.floor(index / 3)),
    rotation: 0,
  });
  const starter = [
    node(
      'Heading',
      doc.title.replace(/\.csv$/i, '').replace(/^./, (x) => x.toUpperCase()),
    ),
    node(doc.table ? 'Bars' : 'Source', doc.table?.[0]?.[1] || '', 1),
  ];
  let d = structuredClone(
      doc.design || {
        schema: 2,
        palette: 'Ocean',
        mode: doc.table ? 'Dashboard' : 'Document',
        nodes: starter,
      },
    ),
    id = d.nodes[0].id;
  const past = [],
    future = [];
  const presets = [
    ['Event brief', 'Purpose|Venue and timing|What to bring'],
    ['Meeting notes', 'Agenda|Decisions|Follow-up'],
    ['Project brief', 'Objective|Scope|Risks'],
    ['Study guide', 'Concept|Example|Practice'],
    ['Interview', 'Background|Questions|Observations'],
    ['Research review', 'Question|Evidence|Limitations'],
    ['Proposal', 'Opportunity|Approach|Cost'],
    ['Travel plan', 'Destination|Transport|Accommodation'],
    ['Weekly review', 'Wins|Obstacles|Next week'],
    ['Product launch', 'Audience|Positioning|Channels'],
    ['Race plan', 'Training|Equipment|Race day'],
    ['Personal goals', 'Goal|Milestones|Review date'],
    ['Lesson plan', 'Learning goal|Exercise|Assessment'],
    ['Experiment', 'Hypothesis|Method|Results'],
    ['Reading notes', 'Summary|Quotes|Reflections'],
    ['Decision memo', 'Options|Trade-offs|Decision'],
    ['Incident report', 'Impact|Timeline|Prevention'],
    ['Design brief', 'Audience|Visual direction|Deliverables'],
    ['Client update', 'Progress|Dependencies|Next delivery'],
    ['Conference', 'Sessions|Speakers|Logistics'],
    ['Budget review', 'Income|Spending|Savings'],
    ['Sales update', 'Pipeline|Revenue|Forecast'],
    ['Campaign', 'Reach|Engagement|Conversions'],
    ['Operations', 'Capacity|Throughput|Bottlenecks'],
    ['Fitness', 'Activity|Recovery|Targets'],
    ['Pitch deck', 'Problem|Solution|Ask'],
    ['Roadmap', 'Now|Next|Later'],
    ['Portfolio', 'About|Selected work|Contact'],
    ['Workshop', 'Welcome|Group activity|Takeaways'],
    ['Retrospective', 'Keep|Change|Try'],
  ];
  const opts = (items) => items.map((x) => '<option>' + esc(x) + '</option>').join('');
  dialog.innerHTML =
    '<div class="designBar"><b>✦ &nbsp; Design</b><select id="layoutMode" aria-label="Layout">' +
    opts(D.modes) +
    '</select><select id="layoutPalette" aria-label="Palette">' +
    opts(Object.keys(D.palettes)) +
    '</select><select id="preset" aria-label="Insert outline"><option value="">Insert outline…</option>' +
    opts(presets.map((x) => x[0])) +
    '</select><button id="backEdit">Undo</button><button id="nextEdit">Redo</button><button id="finishDesign">Done</button></div><div class="designGrid"><aside><small>COMPONENTS</small><div id="components"></div><small>LAYERS</small><div id="layers"></div></aside><div id="designScroll"><div id="surface"></div></div><aside><small>PROPERTIES</small><div id="properties"></div><div id="designWarning"></div></aside></div><div class="designBar"><span id="designStatus" role="status">Changes create a new version</span><select aria-label="Preview width" id="device"><option>Desktop</option><option>Tablet</option><option>Mobile</option></select><button id="discardDesign">Discard session edits</button></div>';
  const root = $('surface'),
    status = $('designStatus');
  const selected = () => d.nodes.find((x) => x.id === id);
  let pending = 0,
    delay,
    chain = Promise.resolve(),
    generation = 0,
    flushed = 0;
  function save() {
    clearTimeout(delay);
    chain = chain
      .catch(() => {})
      .then(async () => {
        if (flushed === generation) return;
        const snapshot = structuredClone(d),
          stamp = generation;
        if (a !== doc || project !== activeProject) throw Error('Project changed. Reopen this document.');
        D.check(snapshot);
        pending++;
        try {
          const result = await send('saveDesign', { project, design: snapshot });
          doc.version = result.version;
          doc.design = snapshot;
          flushed = stamp;
          versions(result.versions);
          status.textContent = flushed === generation ? 'Saved · v' + doc.version : 'Editing…';
        } finally {
          pending--;
        }
      });
    return chain;
  }
  function failed(e) {
    status.textContent = 'Unsaved · ' + e.message;
  }
  function dirty() {
    generation++;
    status.textContent = 'Editing…';
    clearTimeout(delay);
    delay = setTimeout(() => save().catch(failed), 650);
  }
  function remember() {
    past.push(structuredClone(d));
    if (past.length > 40) past.shift();
    future.length = 0;
  }
  function paint() {
    D.render(root, d, doc, id);
    const issues = D.issues(d, doc);
    if (
      d.mode === 'Slides' &&
      [...root.querySelectorAll('[data-node]')].some((el) => el.scrollHeight > el.clientHeight + 2)
    )
      issues.push('Text may be clipped. Increase height or reduce font size.');
    $('designWarning').textContent = issues.join(' ');
  }
  function draw() {
    if (!selected()) id = d.nodes[0].id;
    const n = selected();
    $('layoutMode').value = d.mode;
    $('layoutPalette').value = d.palette;
    $('layers').innerHTML = d.nodes
      .map(
        (x, i) =>
          '<button data-layer="' +
          x.id +
          '" aria-pressed="' +
          (x.id === id) +
          '">' +
          (i + 1) +
          ' · ' +
          esc(x.text.slice(0, 22) || x.type) +
          '</button>',
      )
      .join('');
    $('properties').innerHTML =
      '<b>' +
      n.type +
      '</b>' +
      (['Source', 'Table', 'Divider', 'Shape'].includes(n.type)
        ? ''
        : '<textarea rows="5" id="blockText" aria-label="Component text" maxlength="12000">' +
          esc(n.text) +
          '</textarea>') +
      [
        'size',
        ...(d.mode === 'Document' ? [] : ['width']),
        ...(d.mode === 'Slides' ? ['x', 'y', 'height', 'rotation', 'page'] : []),
      ]
        .map(
          (k) => '<label>' + k + '<input type="number" data-prop="' + k + '" value="' + n[k] + '"></label>',
        )
        .join('') +
      '<button id="moveEarlier">Move up</button><button id="moveLater">Move down</button><button id="cloneBlock">Duplicate</button><button id="removeBlock">Delete</button>';
    const mutate = (fn) => {
      remember();
      fn();
      draw();
      dirty();
    };
    if ($('blockText')) {
      $('blockText').onfocus = remember;
      $('blockText').oninput = (e) => {
        n.text = e.target.value;
        paint();
        dirty();
      };
    }
    for (const field of $('properties').querySelectorAll('input'))
      field.onchange = () => {
        const key = field.dataset.prop,
          old = n[key];
        remember();
        n[key] = Number(field.value);
        try {
          D.check(d);
          dirty();
        } catch (e) {
          n[key] = old;
          status.textContent = e.message;
        }
        draw();
      };
    const i = d.nodes.indexOf(n);
    const move = (k) =>
      mutate(() => {
        d.nodes.splice(i, 1);
        d.nodes.splice(Math.max(0, i + k), 0, n);
      });
    $('moveEarlier').onclick = () => move(-1);
    $('moveLater').onclick = () => move(1);
    $('cloneBlock').onclick = () => insert({ ...n, id: crypto.randomUUID(), y: Math.min(95, n.y + 3) });
    $('removeBlock').onclick = () => {
      if (d.nodes.length > 1) mutate(() => d.nodes.splice(i, 1));
    };
    paint();
  }
  function insert(n) {
    if (d.nodes.length >= 500) return;
    remember();
    d.nodes.push(n);
    id = n.id;
    draw();
    dirty();
  }
  $('components').innerHTML = D.types
    .map((t) => '<button data-type="' + t + '">＋ ' + t + '</button>')
    .join('');
  $('components').onclick = (e) => {
    const t = e.target.dataset.type;
    if (t) insert(node(t, t, d.nodes.length));
  };
  $('layers').onclick = (e) => {
    if (e.target.dataset.layer) {
      id = e.target.dataset.layer;
      draw();
    }
  };
  for (const [el, key] of [
    ['layoutMode', 'mode'],
    ['layoutPalette', 'palette'],
  ])
    $(el).onchange = (e) => {
      remember();
      d[key] = e.target.value;
      draw();
      dirty();
    };
  $('preset').onchange = (e) => {
    const i = e.target.selectedIndex - 1;
    if (i < 0 || d.nodes.length > 493) return;
    const [title, sections] = presets[i];
    remember();
    d.mode = i >= 25 ? 'Slides' : i >= 20 ? 'Dashboard' : 'Document';
    const page = 1 + Math.max(...d.nodes.map((x) => x.page));
    if (page > 98) {
      status.textContent = 'The slide limit is 100.';
      return;
    }
    sections.split('|').forEach((text, k) => {
      const h = node('Heading', text),
        b = node(i >= 20 && i < 25 ? 'Metric' : 'Paragraph', 'Add ' + text.toLowerCase() + ' here', 1);
      h.page = b.page = page + k;
      if (d.mode === 'Dashboard') h.width = b.width = 6;
      d.nodes.push(h, b);
      if (!k) id = h.id;
    });
    e.target.selectedIndex = 0;
    draw();
    dirty();
    status.textContent = 'Inserted ' + title;
  };
  $('device').onchange = (e) => (root.style.maxWidth = ['100%', '740px', '355px'][e.target.selectedIndex]);
  function history(from, to) {
    if (!from.length) return;
    to.push(d);
    d = from.pop();
    draw();
    dirty();
  }
  $('backEdit').onclick = () => history(past, future);
  $('nextEdit').onclick = () => history(future, past);
  root.onkeydown = (e) => {
    if (e.key === 'Enter' && e.target.dataset.node) {
      id = e.target.dataset.node;
      draw();
    }
  };
  root.onpointerdown = (e) => {
    const el = e.target.closest('[data-node]');
    if (!el || e.button !== 0) return;
    id = el.dataset.node;
    const n = selected(),
      bounds = el.parentNode.getBoundingClientRect(),
      x = n.x,
      y = n.y;
    const resizing = e.target.classList.contains('sizeGrip'),
      w = n.width,
      h = n.height;
    let moved = false;
    root.setPointerCapture(e.pointerId);
    root.onpointermove = (event) => {
      if (Math.hypot(event.clientX - e.clientX, event.clientY - e.clientY) < 5 && !moved) return;
      if (!moved) {
        remember();
        moved = true;
      }
      if (resizing) {
        n.width = Math.min(
          12,
          Math.max(1, Math.round(w + (12 * (event.clientX - e.clientX)) / bounds.width)),
        );
        if (d.mode === 'Slides') {
          n.height = Math.min(
            100,
            Math.max(5, Math.round(h + (100 * (event.clientY - e.clientY)) / bounds.height)),
          );
          el.style.width = (n.width * 100) / 12 + '%';
          el.style.height = n.height + '%';
        } else el.style.gridColumn = 'span ' + n.width;
      } else if (d.mode === 'Slides') {
        n.x = Math.max(0, Math.min(95, Math.round(x + (100 * (event.clientX - e.clientX)) / bounds.width)));
        n.y = Math.max(0, Math.min(95, Math.round(y + (100 * (event.clientY - e.clientY)) / bounds.height)));
        el.style.left = n.x + '%';
        el.style.top = n.y + '%';
      }
    };
    root.onpointerup = root.onpointercancel = (event) => {
      root.onpointermove = root.onpointerup = root.onpointercancel = null;
      if (moved && !resizing && d.mode !== 'Slides') {
        const other = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-node]')
          ?.dataset.node;
        const index = d.nodes.findIndex((x) => x.id === other);
        if (index >= 0) {
          d.nodes.splice(d.nodes.indexOf(n), 1);
          d.nodes.splice(index, 0, n);
        }
      }
      if (moved) dirty();
      draw();
    };
  };
  async function finish() {
    try {
      await save();
      if (flushed !== generation) return finish();
      dialog.close();
      await send('switch', { target: doc.id });
    } catch (e) {
      failed(e);
    }
  }
  $('finishDesign').onclick = finish;
  $('discardDesign').textContent = 'Discard unsaved changes';
  $('discardDesign').onclick = () => {
    if (pending) return;
    clearTimeout(delay);
    dialog.close();
    send('switch', { target: doc.id }).catch(error);
  };
  dialog.oncancel = (e) => {
    e.preventDefault();
    finish();
  };
  dialog.onkeydown = (e) => {
    if (e.ctrlKey && ['z', 'y'].includes(e.key) && !e.target.matches('input,textarea')) {
      e.preventDefault();
      $(e.key === 'z' ? 'backEdit' : 'nextEdit').click();
    }
  };
  dialog.showModal();
  draw();
}
