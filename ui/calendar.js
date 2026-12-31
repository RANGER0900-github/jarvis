'use strict';
(() => {
  const by = (id) => document.getElementById(id);
  const root = document.createElement('dialog');
  root.id = 'calendarView';
  document.body.append(root);
  const esc = (x) => String(x ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
  const call = (op, args = {}) => window.jarvis.call('calendar', { op, ...args });
  const day = (d) =>
    [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join(
      '-',
    );
  const today = () => day(new Date()),
    dt = (d) => new Date(d + 'T12:00:00');
  const shift = (d, n) => {
    const x = dt(d);
    x.setDate(x.getDate() + n);
    return day(x);
  };
  const month = (d, n) => {
    const x = dt(d);
    x.setDate(1);
    x.setMonth(x.getMonth() + n);
    return day(x);
  };
  const week = (d) => shift(d, -((dt(d).getDay() + 6) % 7));
  const fmt = (d, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
    dt(d).toLocaleDateString('en-US', opts);
  const b = (op, label, extra = '', cls = '') =>
    '<button type="button" data-act="' + op + '" class="' + cls + '" ' + extra + '>' + label + '</button>';
  const options = (arr, v) =>
    arr.map((x) => '<option ' + (x === v ? 'selected' : '') + '>' + esc(x) + '</option>').join('');
  const cats = ['Personal', 'Work', 'Fitness', 'Study', 'Travel', 'Reminders'];
  const color = (e) => 'c' + (cats.indexOf(e.category) + 1);
  let focus = today(),
    view = 'Month',
    filter = '',
    category = '',
    data,
    active,
    last,
    request = 0,
    alerts,
    theme = 'Auto',
    searchTimer;
  const title = (d) => fmt(d, { month: 'long', year: 'numeric' });
  const notify = (s) => {
    const el = by('calMessage');
    if (el) el.textContent = s;
  };
  function fail(e) {
    notify(e.message || String(e));
  }
  function shell() {
    root.innerHTML =
      '<div id="calTop"><div class="calBrand"><img width="26" src="/assets/jarvis.svg">Calendar</div>' +
      b('prev', '‹', 'aria-label="Previous"') +
      b('next', '›', 'aria-label="Next"') +
      '<strong id="calHeading"></strong>' +
      b('today', 'Today') +
      '<input id="calSearch" type="search" placeholder="Search events" aria-label="Search events"><select id="calMode" aria-label="Calendar view">' +
      options(['Month', 'Week', 'Day', 'Agenda', 'Year'], view) +
      '</select>' +
      b('settings', '•••', 'aria-label="Calendar settings"') +
      b('exit', '×', 'aria-label="Close calendar"') +
      '</div><div id="calLayout"><section id="calBoard"></section><aside id="calSide"></aside></div><div id="calBottom">' +
      b('new', '＋ New event', '', 'accent') +
      '<select id="calFilter" aria-label="Category"></select><span id="calMessage" role="status"></span>' +
      b('undo', 'Undo', 'hidden id="calUndo"') +
      b('tools', 'Import / Export') +
      '</div>';
    by('calSearch').value = filter;
    by('calSearch').oninput = (e) => {
      // Discard a pending month response before it can render as search results.
      request++;
      filter = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => refresh().catch(fail), 180);
    };
    by('calMode').onchange = (e) => {
      view = e.target.value;
      refresh().catch(fail);
    };
    by('calFilter').onchange = (e) => {
      category = e.target.value;
      draw();
    };
  }
  let page = 0;
  async function refresh(select) {
    page = 0;
    const id = ++request;
    const full = filter || view === 'Year' || view === 'Agenda';
    const base = full ? focus.slice(0, 4) + '-01-01' : focus.slice(0, 7) + '-01';
    const next = await call('list', {
      from: shift(base, full ? -42 : -8),
      to: shift(month(base, full ? 12 : 1), full ? 42 : 14),
      query: filter,
      compact: true,
      lazy: true,
    });
    if (id !== request || !root.open) return;
    if (next.occurrences) {
      const index = new Map(next.events.map((e) => [e.id, e]));
      next.events = next.occurrences.map(([id, occurrence, through, start, finish]) => ({
        ...index.get(id),
        occurrence,
        through,
        start,
        finish,
      }));
      delete next.occurrences;
    }
    data = next;
    data.events.forEach((e, index) => (e.index = index));
    theme = data.theme;
    root.dataset.theme =
      theme === 'Auto' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'Light' : 'Dark') : theme;
    by('calFilter').innerHTML =
      '<option value="">All calendars</option>' +
      options([...new Set([...cats, ...data.events.map((x) => x.category)])], category);
    draw();
    if (select) {
      const e =
        data.events.find((x) => x.id === select && x.occurrence === focus) ||
        data.events.find((x) => x.id === select);
      if (e) edit(e);
    }
  }
  function row(e, small = false) {
    const label = (e.done ? '✓ ' : e.time ? esc(e.time) + ' ' : '') + esc(e.title);
    return b(
      'edit',
      small
        ? label
        : '<small>' +
            esc(e.time || 'ALL DAY') +
            (e.repeat !== 'none' ? ' · ↻' : '') +
            '</small><strong>' +
            esc(e.title) +
            '</strong>' +
            (e.location ? '<span>' + esc(e.location) + '</span>' : ''),
      'draggable="' +
        (!e.legacy && e.repeat === 'none') +
        '" data-event="' +
        e.index +
        '" title="' +
        esc(e.title) +
        '"',
      'calEvent ' + color(e) + (small ? ' tiny' : '') + (e.done ? ' finished' : ''),
    );
  }
  function draw() {
    active = null;
    const board = by('calBoard'),
      side = by('calSide');
    const events = data.events.filter((e) => !category || category === e.category);
    const days = new Map(),
      spans = [];
    for (const e of events) {
      if (e.through > e.occurrence) {
        spans.push(e);
        continue;
      }
      if (!days.has(e.occurrence)) days.set(e.occurrence, []);
      days.get(e.occurrence).push(e);
    }
    const daily = (d) => [
      ...spans.filter((e) => e.occurrence <= d && e.through >= d),
      ...(days.get(d) || []),
    ];
    const selected = (d) => (d === today() ? ' current' : '') + (d === focus ? ' selected' : '');
    const mode = filter ? 'Agenda' : view;
    by('calHeading').textContent =
      mode === 'Year' ? focus.slice(0, 4) : mode === 'Day' ? fmt(focus) : title(focus);
    by('calMode').value = view;
    by('calUndo').hidden = !last;
    board.className = 'mode' + mode;
    let html = '';
    if (mode === 'Month') {
      let grid = board.querySelector('.calMonth');
      if (!grid) {
        grid = document.createElement('div');
        grid.className = 'calMonth';
        grid.innerHTML = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
          .map((d) => '<small>' + d + '</small>')
          .join('');
        for (let i = 0; i < 42; i++) {
          const cell = document.createElement('div');
          cell.tabIndex = 0;
          cell.setAttribute('role', 'button');
          cell.innerHTML =
            '<span></span><button type="button" data-act="edit"></button><button type="button" data-act="edit"></button><small></small>';
          grid.append(cell);
        }
        board.replaceChildren(grid);
      }
      const start = week(month(focus, 0));
      for (let i = 0; i < 42; i++) {
        const d = shift(start, i),
          items = daily(d),
          cell = grid.children[i + 7];
        cell.dataset.day = d;
        cell.setAttribute('aria-label', d);
        cell.className = 'calCell' + selected(d) + (d.slice(5, 7) !== focus.slice(5, 7) ? ' faded' : '');
        cell.firstChild.textContent = Number(d.slice(-2));
        for (let n = 0; n < 2; n++) {
          const button = cell.children[n + 1],
            e = items[n];
          button.hidden = !e;
          if (!e) {
            button.textContent = '';
            button.title = '';
            button.className = '';
            delete button.dataset.event;
            continue;
          }
          button.textContent = (e.done ? '✓ ' : e.time ? e.time + ' ' : '') + e.title;
          button.draggable = !e.legacy && e.repeat === 'none';
          button.dataset.event = e.index;
          button.className = 'calEvent ' + color(e) + ' tiny' + (e.done ? ' finished' : '');
          button.title = e.title;
        }
        cell.lastChild.hidden = items.length <= 2;
        cell.lastChild.textContent = items.length > 2 ? '+' + (items.length - 2) : '';
      }
    } else if (mode === 'Year') {
      for (let i = 0; i < 12; i++) {
        const d = month(focus.slice(0, 4) + '-01-01', i);
        const n = events.filter((e) => e.occurrence.startsWith(d.slice(0, 7))).length;
        html += b(
          'month',
          '<strong>' +
            fmt(d, { month: 'long' }) +
            '</strong><div>' +
            Array.from(
              { length: Number(shift(month(d, 1), -1).slice(-2)) },
              (_, i) => '<i class="' + (daily(shift(d, i)).length ? 'occupied' : '') + '"></i>',
            ).join('') +
            '</div>' +
            n +
            ' events',
          'data-value="' + d + '"',
        );
      }
    } else if (mode === 'Agenda') {
      const list = events.filter((e) => filter || e.through >= focus);
      page = Math.max(0, Math.min(page, Math.ceil(list.length / 100) - 1));
      html =
        list
          .slice(page * 100, (page + 1) * 100)
          .map(
            (e) =>
              '<div class="calLine"><small>' +
              fmt(e.occurrence) +
              ' · ' +
              e.occurrence.slice(0, 4) +
              '</small>' +
              row(e) +
              '</div>',
          )
          .join('') || '<p>No matching activities.</p>';
      if (list.length > 100)
        html +=
          '<nav>' +
          (page ? b('earlier', 'Previous') : '') +
          ' ' +
          (page * 100 + 1) +
          '–' +
          Math.min(list.length, (page + 1) * 100) +
          ' of ' +
          list.length +
          ' ' +
          ((page + 1) * 100 < list.length ? b('later', 'Next') : '') +
          '</nav>';
    } else {
      const days = mode === 'Day' ? [focus] : Array.from({ length: 7 }, (_, i) => shift(week(focus), i));
      const line = (label, h) =>
        '<div class="hours"><small>' +
        label +
        '</small>' +
        days
          .map(
            (d) =>
              '<div class="' +
              selected(d) +
              '" data-day="' +
              d +
              '" data-hour="' +
              h +
              '">' +
              (h === 'top'
                ? b('day', fmt(d, { weekday: 'short', day: 'numeric' }), 'data-value="' + d + '"')
                : daily(d)
                    .filter((e) => (h === 'all' ? !e.time : e.time && Number(e.time.slice(0, 2)) === h))
                    .map((e) => row(e, true))
                    .join('')) +
              '</div>',
          )
          .join('') +
        '</div>';
      html =
        line('DAY', 'top') +
        line('ALL', 'all') +
        Array.from({ length: 24 }, (_, h) => line(String(h).padStart(2, '0') + ':00', h)).join('');
    }
    if (mode !== 'Month') board.innerHTML = html;
    if (['Day', 'Week'].includes(mode)) board.scrollTop = 330;
    const items = daily(focus),
      next = events.filter((e) => e.occurrence > focus && !e.done).slice(0, 4);
    side.innerHTML =
      '<div class="calHero"><small>' +
      (focus === today() ? 'TODAY' : 'YOUR DAY') +
      '</small><h2>' +
      fmt(focus, { weekday: 'long' }) +
      '</h2>' +
      fmt(focus, { month: 'long', day: 'numeric', year: 'numeric' }) +
      '</div><div class="calLabel">Schedule · ' +
      items.length +
      '</div>' +
      (items.map((e) => row(e)).join('') || '<p>Nothing scheduled yet.</p>') +
      b('new', '＋ Add activity') +
      '<div class="calLabel">Up next</div>' +
      next.map((e) => '<small>' + fmt(e.occurrence) + '</small>' + row(e)).join('');
    notify(data.alerts ? data.zone : 'Calendar notifications are disabled');
  }
  const field = (name, label, value = '', type = 'text', attrs = '') =>
    '<label>' +
    label +
    '<input type="' +
    type +
    '" name="' +
    name +
    '" value="' +
    esc(value) +
    '" ' +
    attrs +
    '></label>';
  function edit(e = {}) {
    if (e.occurrence) focus = e.occurrence;
    const side = by('calSide');
    active = structuredClone(e);
    active.files ??= [];
    active.artifacts ??= [];
    active.checklist ??= [];
    alerts = e.alerts;
    if (e.legacy) {
      side.innerHTML =
        b('back', '‹ Day') +
        '<h2>' +
        esc(e.title) +
        '</h2><p>' +
        esc(e.day + ' · ' + e.time) +
        '</p><p>Manage this reminder with your existing Jarvis reminder commands.</p>';
      return;
    }
    const pair = (a, b) => '<div class="calPair">' + a + b + '</div>';
    const links = (e.links || []).join('\n');
    side.innerHTML =
      '<div class="calActions">' +
      b('back', '‹ Day') +
      b('save', e.id ? 'Save changes' : 'Save event', '', 'accent') +
      '</div><div id="calPhoto"></div><form id="eventForm">' +
      field('title', 'Event', e.title, 'text', 'required maxlength="180" placeholder="10K marathon"') +
      pair(
        field('day', 'Date', e.day || focus, 'date', 'required'),
        field('time', 'Time · optional', e.time, 'time'),
      ) +
      pair(
        field('end', 'All-day through', e.end || e.day || focus, 'date'),
        field('duration', 'Minutes', e.duration || 60, 'number', 'min="1"'),
      ) +
      field('zone', 'Time zone', e.zone || data.zone) +
      '<label>Repeated clock time<select name="fold"><option value="">Ask if ambiguous</option>' +
      options(['earlier', 'later'], e.fold) +
      '</select></label>' +
      pair(
        '<label>Repeat<select name="repeat">' +
          options(['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly', 'lastFriday'], e.repeat) +
          '</select></label>',
        field('interval', 'Every', e.interval || 1, 'number', 'min="1"'),
      ) +
      field('until', 'Repeat until', e.until, 'date') +
      field('count', 'Or number of occurrences', e.count || '', 'number', 'min="1" max="10000"') +
      field('weekdays', 'Weekly days · Mon 1 to Sun 7', (e.weekdays || []).join(',')) +
      field('location', 'Location', e.location) +
      field('category', 'Calendar', e.category || 'Personal', 'text', 'list="calCats"') +
      '<datalist id="calCats">' +
      options(cats) +
      '</datalist>' +
      '<label>Notes<textarea name="notes">' +
      esc(e.notes) +
      '</textarea></label><label>Website links · one per line<textarea name="links">' +
      esc(links) +
      '</textarea></label><div id="calSites"></div>' +
      field(
        'alerts',
        'Alerts · minutes before',
        alerts?.join(', ') ?? 'auto',
        'text',
        'placeholder="auto or 60, 15"',
      ) +
      '<label>Priority<select name="priority">' +
      options(['High', 'Normal', 'Low'], e.priority || 'Normal') +
      '</select></label>' +
      '<label><input type="checkbox" name="task" ' +
      (e.task ? 'checked' : '') +
      '> Task</label><label><input type="checkbox" name="done" ' +
      (e.done ? 'checked' : '') +
      '> Completed</label>' +
      '<div class="calLabel">Preparation</div><div id="checks"></div>' +
      b('check', '＋ Add item') +
      '<div class="calLabel">Photos & documents</div><div id="calFiles"></div>' +
      b('attach', '＋ Photo or PDF') +
      '<div class="calLabel">Linked artifacts</div><div id="calDocs"></div><select id="linkDoc"><option value="">Choose from Studio</option>' +
      '</select>' +
      (e.id
        ? b('kit', 'Create preparation kit') + b('print', 'Save PDF') + b('snooze', 'Remind in 10 min')
        : '') +
      '<div class="calLabel">Find event details</div>' +
      field('publicQuery', 'Public search terms', e.title) +
      b('research', 'Find sources') +
      '<div id="calSources"></div>' +
      '<hr>' +
      b('save', 'Save event', '', 'accent') +
      (e.id
        ? b('duplicate', 'Duplicate') +
          (e.repeat !== 'none' ? b('skip', 'Skip ' + esc(e.occurrence)) : '') +
          b('remove', e.repeat === 'none' ? 'Delete event' : 'Delete series', '', 'danger')
        : '') +
      '</form>';
    if (e.id) {
      const n = Math.round((dt(e.occurrence || e.day) - dt(today())) / 86400000);
      const hero = document.createElement('div');
      hero.className = 'eventHero';
      hero.innerHTML =
        '<small>' +
        esc(fmt(e.occurrence || e.day)) +
        ' · ' +
        (n === 0 ? 'Today' : n > 0 ? n + ' days left' : 'Past event') +
        '</small><h2>' +
        esc(e.title) +
        '</h2><p>' +
        esc(e.time || 'All day') +
        ' · ' +
        esc(e.location || e.category) +
        '</p>' +
        (!e.single && e.repeat !== 'none'
          ? b('one', 'Edit this occurrence') + b('future', 'Edit this and future')
          : '');
      by('calPhoto').after(hero);
    }
    const f = by('eventForm');
    f.onsubmit = (ev) => {
      ev.preventDefault();
      action('save').catch(fail);
    };
    f.elements.day.onchange = () => {
      if (f.elements.end.value < f.elements.day.value || !e.id || e.end === e.day)
        f.elements.end.value = f.elements.day.value;
    };
    f.elements.time.oninput = () => {
      if (!e.id) f.elements.alerts.value = 'auto';
    };
    by('calSites').innerHTML = (e.links || [])
      .map((u, i) => b('link', esc(u), 'data-index="' + i + '"'))
      .join('');
    const selector = by('linkDoc'),
      snapshot = data;
    call('catalog', { project: data.project })
      .then((items) => {
        if (!selector.isConnected || data !== snapshot) return;
        data.items = items;
        for (const [i, x] of items.entries()) selector.add(new Option(x.title, i));
      })
      .catch(fail);
    by('linkDoc').onchange = (ev) => {
      if (ev.target.value === '') return;
      const x = data.items[+ev.target.value];
      if (!active.artifacts.some((r) => r.id === x.id))
        active.artifacts.push({ ...x, project: data.project });
      extras();
      ev.target.value = '';
    };
    side.scrollTop = 0;
    extras();
    notify(
      e.repeat && e.repeat !== 'none'
        ? 'Editing this series. Skip removes one date.'
        : 'Leave time empty for all day.',
    );
  }
  function extras() {
    const v = active;
    by('checks').innerHTML =
      v.checklist
        .map(
          (x, i) =>
            '<div class="calCheck"><input type="checkbox" data-check="' +
            i +
            '" ' +
            (x.done ? 'checked' : '') +
            '><span>' +
            esc(x.text) +
            '</span>' +
            b('dropCheck', '×', 'data-index="' + i + '"') +
            '</div>',
        )
        .join('') + '<input id="nextCheck" placeholder="Add a checklist item">';
    by('checks').onchange = (e) => {
      if (e.target.dataset.check) v.checklist[+e.target.dataset.check].done = e.target.checked;
    };
    by('calFiles').innerHTML = v.files
      .map(
        (x, i) =>
          b('download', esc(x.name), 'data-index="' + i + '"') + b('dropFile', '×', 'data-index="' + i + '"'),
      )
      .join('');
    by('calDocs').innerHTML = v.artifacts
      .map(
        (x, i) =>
          b('doc', esc(x.title) + ' · v' + x.version, 'data-index="' + i + '"') +
          b('dropDoc', '×', 'data-index="' + i + '"'),
      )
      .join('');
    const cover = v.files.find((x) => x.image);
    by('calPhoto').innerHTML = '';
    if (cover)
      call('image', { id: cover.id })
        .then((src) => {
          if (active === v && v.files.includes(cover)) {
            const img = new Image();
            img.src = src;
            by('calPhoto').replaceChildren(img);
          }
        })
        .catch(fail);
  }
  function value() {
    const f = by('eventForm'),
      v = Object.fromEntries(new FormData(f));
    if (!f.reportValidity()) throw Error('Complete the event details.');
    const extra = by('nextCheck').value.trim();
    return {
      ...active,
      ...v,
      end: v.time ? v.day : v.end || v.day,
      task: !!v.task,
      done: !!v.done,
      checklist: [...active.checklist, ...(extra ? [{ text: extra, done: false }] : [])],
      weekdays: v.weekdays?.trim() ? v.weekdays.split(',').map(Number) : [],
      alerts: v.alerts.trim() === 'auto' ? undefined : v.alerts.trim() ? v.alerts.split(',').map(Number) : [],
      links: v.links
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
    };
  }
  function tools() {
    active = null;
    by('calSide').innerHTML =
      b('back', '‹ Day') +
      '<h2>Calendar settings</h2><label>Appearance<select id="calTheme">' +
      options(['Auto', 'Dark', 'Light'], theme) +
      '</select></label><label><input type="checkbox" id="calBrief" ' +
      (data.brief ? 'checked' : '') +
      '> Morning briefing</label><label><input type="checkbox" id="calSpeech" ' +
      (data.speech ? 'checked' : '') +
      '> Speak alerts</label><p>In the morning, while Jarvis is running. Quiet hours apply.</p>' +
      b('prefs', 'Apply') +
      '<div class="calLabel">Calendar exchange</div>' +
      b('import', 'Import .ics') +
      b('export', 'Export .ics') +
      '<div id="calImport"></div><div class="calLabel">Encrypted backup</div><input id="calPassword" type="password" placeholder="12+ character passphrase">' +
      b('backup', 'Back up') +
      b('restore', 'Merge backup') +
      '<p>Includes active files and linked documents in this project.</p><label><input type="checkbox" id="wholeStudio"> Include all current Studio documents</label><div class="calLabel">Recently deleted · 30 days</div>' +
      data.trash
        .map(
          (x, i) =>
            '<p>' +
            esc(x.title) +
            ' · ' +
            esc(x.day) +
            '</p>' +
            b('recover', 'Restore', 'data-index="' + i + '"') +
            b('purge', 'Erase permanently', 'data-index="' + i + '"'),
        )
        .join('');
    by('calTheme').onchange = (e) => {
      theme = e.target.value;
      root.dataset.theme = theme;
    };
  }
  let importing = [],
    sources = [];
  async function action(op, el) {
    const i = Number(el?.dataset.index),
      v = el?.dataset.value;
    if (op === 'earlier' || op === 'later') {
      page += op === 'later' ? 1 : -1;
      draw();
      by('calBoard').scrollTop = 0;
      return;
    }
    if (op === 'recover' || op === 'purge') {
      const row = data.trash[i];
      if (op === 'purge' && !confirm('Permanently erase ' + row.title + '?')) return;
      await call(op, { id: row.id, rev: row.rev });
      await refresh();
      return tools();
    }
    if (op === 'exit') {
      root.close();
      return;
    }
    if (op === 'settings' || op === 'tools') return tools();
    if (op === 'new') return edit({ day: focus });
    if (op === 'edit') return edit(data.events[+el.dataset.event]);
    if (op === 'back') return draw();
    if (op === 'today') focus = today();
    if (op === 'month' || op === 'day') {
      focus = v;
      view = op === 'day' ? 'Day' : 'Month';
    }
    if (op === 'next' || op === 'prev') {
      const n = op === 'next' ? 1 : -1;
      focus = ['Month', 'Year'].includes(view)
        ? month(focus, n * (view === 'Year' ? 12 : 1))
        : shift(focus, n * (view === 'Day' ? 1 : 7));
    }
    if (op === 'one' || op === 'future') {
      const occ = active.occurrence;
      edit({
        ...active,
        day: occ,
        end: shift(occ, Math.round((dt(active.end) - dt(active.day)) / 86400000)),
        single: true,
        future: op === 'future',
      });
      by('eventForm').elements.repeat.disabled = op === 'one';
      notify(op === 'one' ? 'Only this date will change.' : 'Earlier occurrences will stay unchanged.');
      return;
    }
    if (op === 'save' || op === 'remove' || op === 'skip') {
      if (active.single && op !== 'save') throw Error('Return to the series to remove dates.');
      const e = op === 'remove' ? active : value();
      if (op === 'skip') e.except = [...e.except, e.occurrence];
      if (active.single && op === 'save') {
        const saved = await call('split', { id: e.id, event: e, future: e.future });
        focus = saved.day;
        last = null;
        await refresh();
        return notify(e.future ? 'Updated this and future occurrences.' : 'Updated this occurrence only.');
      }
      last = await call(op === 'remove' ? 'remove' : 'save', { event: e });
      focus = e.day;
      filter = '';
      by('calSearch').value = '';
      category = '';
      await refresh();
      const row = data.events.find((x) => x.id === last.id && x.occurrence === last.day);
      const conflict =
        row &&
        row.time &&
        data.events.some((x) => x.id !== row.id && !x.done && x.start < row.finish && row.start < x.finish);
      notify(
        op === 'remove'
          ? 'Event deleted'
          : op === 'skip'
            ? 'Occurrence skipped'
            : 'Saved · ' + last.title + (conflict ? ' · Overlapping events' : ''),
      );
      return;
    }
    if (op === 'undo') {
      await call('undo', { id: last.id, rev: last.rev });
      last = null;
    }
    if (op === 'duplicate') {
      const x = value();
      delete x.id;
      delete x.rev;
      delete x.uid;
      return edit({ ...x, title: x.title + ' copy' });
    }
    if (op === 'check') {
      const text = by('nextCheck').value.trim();
      if (text) active.checklist.push({ text, done: false });
      return extras();
    }
    if (op?.startsWith('drop')) {
      active[{ dropDoc: 'artifacts', dropFile: 'files', dropCheck: 'checklist' }[op]].splice(i, 1);
      return extras();
    }
    if (op === 'attach') {
      const f = await call('attach');
      if (f) active.files.push(f);
      return extras();
    }
    if (op === 'download') return call(op, { id: active.files[i].id });
    if (op === 'link') return call(op, { url: active.links[i] });
    if (op === 'doc') return call('open', active.artifacts[i]);
    if (op === 'kit' || op === 'print' || op === 'snooze') {
      const e = active;
      if (active.single) throw Error('Save the individual occurrence first.');
      if (op !== 'snooze') {
        last = await call('save', { event: value() });
        Object.assign(e, { rev: last.rev });
      }
      const r = await call(op, { id: e.id, rev: e.rev, day: e.occurrence, minutes: 10 });
      if (op === 'kit') {
        last = r;
        await refresh(r.id);
      }
      return notify(op === 'print' ? r : op === 'kit' ? 'Three artifacts linked' : 'Reminder scheduled');
    }
    if (op === 'research') {
      const e = active;
      notify('Checking public sources…');
      const rows = await call(op, { query: by('eventForm').elements.publicQuery.value });
      if (active !== e) return;
      sources = rows;
      by('calSources').innerHTML = rows
        .map(
          (s, i) =>
            '<p>' +
            esc(s.title) +
            ' · ' +
            esc(s.excerpt) +
            '</p>' +
            b('source', 'Add link', 'data-index="' + i + '"'),
        )
        .join('');
      return notify(rows.length + ' sources found');
    }
    if (op === 'source') {
      by('eventForm').elements.links.value += '\n' + sources[i].url;
      return;
    }
    if (op === 'prefs') {
      await call(op, { theme, brief: by('calBrief').checked, speech: by('calSpeech').checked });
    }
    if (op === 'import') {
      importing = (await call(op)) || [];
      by('calImport').innerHTML =
        importing.map((e) => '<p>' + esc(e.day + ' ' + e.title) + '</p>').join('') +
        b('importRows', 'Add ' + importing.length + ' events');
      return;
    }
    if (op === 'approveRows') {
      const rows = [...root.querySelectorAll('.proposal')]
        .filter((el) => el.querySelector('input').checked)
        .map((el) => Object.fromEntries([...el.querySelectorAll('[name]')].map((f) => [f.name, f.value])));
      if (!rows.length) throw Error('Select an event first.');
      await call('importRows', { rows });
      focus = rows[0].day;
    }
    if (op === 'importRows') {
      const n = await call(op, { rows: importing });
      await refresh();
      return notify(n + ' events added · ' + (importing.length - n) + ' already saved');
    }
    if (['backup', 'restore', 'export'].includes(op)) {
      const saved = await call(op, { password: by('calPassword').value, whole: by('wholeStudio').checked });
      if (op !== 'restore') return notify(saved ? 'Saved' : 'Cancelled');
    }
    await refresh();
  }
  root.onclick = (ev) => {
    const el = ev.target.closest('[data-act]'),
      cell = ev.target.closest('[data-day]');
    if (el) {
      el.disabled = true;
      action(el.dataset.act, el)
        .catch(fail)
        .finally(() => (el.disabled = false));
    } else if (cell) {
      focus = cell.dataset.day;
      draw();
      if (cell.dataset.hour && cell.dataset.hour !== 'top')
        edit({
          day: focus,
          time: cell.dataset.hour === 'all' ? '' : cell.dataset.hour.padStart(2, '0') + ':00',
        });
    }
  };
  root.ondragstart = (e) => {
    const el = e.target.closest('[data-event]');
    if (el) e.dataTransfer.setData('text/plain', 'jarvis-event:' + el.dataset.event);
  };
  root.ondragover = (e) => e.preventDefault();
  root.ondrop = async (ev) => {
    ev.preventDefault();
    const cell = ev.target.closest('[data-day]'),
      token = ev.dataTransfer.getData('text/plain');
    if (!cell || !/^jarvis-event:\d+$/.test(token)) return;
    const e = data.events[+token.split(':')[1]];
    if (!e || e.repeat !== 'none' || e.legacy) return;
    const d = cell.dataset.day,
      h = cell.dataset.hour;
    try {
      last = await call('save', {
        event: {
          ...e,
          day: d,
          end: shift(d, Math.round((dt(e.end) - dt(e.day)) / 86400000)),
          time: h === 'all' ? '' : h && h !== 'top' ? h.padStart(2, '0') + ':00' : e.time,
        },
      });
      focus = d;
      await refresh();
    } catch (err) {
      fail(err);
    }
  };
  root.onkeydown = (e) => {
    if (e.target.matches('input,select,textarea')) return;
    if (e.key === 'Enter' && e.target.dataset.day) {
      focus = e.target.dataset.day;
      edit({ day: focus });
    } else if (e.key === 'n') edit({ day: focus });
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      focus = shift(focus, e.key === 'ArrowLeft' ? -1 : 1);
      refresh().catch(fail);
    }
  };
  root.onclose = () => {
    request++;
    clearTimeout(searchTimer);
    data = active = null;
    root.innerHTML = '';
    importing = [];
    sources = [];
    filter = '';
  };
  async function open(args = {}) {
    focus = args.day || today();
    filter = '';
    category = '';
    if (args.id) view = 'Month';
    shell();
    if (!root.open) root.showModal();
    await refresh(args.id);
    if (args.draft) edit(args.draft);
    if (args.drafts) {
      importing = args.drafts;
      by('calSide').innerHTML =
        b('back', '‹ Day') +
        '<h2>Review extracted events</h2><p>Verify each date against the original. Clear uncertain rows.</p>' +
        importing
          .map(
            (x, i) =>
              '<div class="proposal"><input type="checkbox" aria-label="Include event">' +
              field('title', 'Event', x.title) +
              field('day', 'Date', x.day, 'date') +
              field('time', 'Time', x.time, 'time') +
              field('location', 'Location', x.location) +
              '</div>',
          )
          .join('') +
        b('approveRows', 'Save selected', '', 'accent');
    }
  }
  by('openCalendar').onclick = () => open().catch(fail);
  window.jarvis.listen((type, args) => {
    if (type === 'calendar') open(args).catch(fail);
    if (type === 'calendarChanged' && root.open) {
      if (active) by('calMessage').textContent = 'Calendar changed in Studio. Reopen before saving.';
      else refresh().catch(fail);
    }
    if (type === 'closeCalendar') root.close();
  });
})();
