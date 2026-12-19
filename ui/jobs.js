'use strict';
(() => {
  const api = (op, data = {}) => call('jobs', { op, ...data });
  let data = { jobs: [], contacts: [] },
    tab = 'All',
    editing,
    expanded = new Set(),
    seq = 0;
  const attention = (j) =>
    !j.saved &&
    !['completed', 'cancelled'].includes(j.status) &&
    (['failed', 'waiting', 'paused'].includes(j.status) ||
      j.steps.some((s) => ['approval', 'waiting', 'uncertain', 'failed'].includes(s.status)));
  const tabs = {
    All: () => true,
    Active: (j) => ['running', 'queued'].includes(j.status),
    'Needs you': attention,
    Finished: (j) => ['completed', 'cancelled'].includes(j.status),
    Saved: (j) => j.saved,
  };
  function button(op, label, attrs = '') {
    return (
      '<button type="button" class="link" data-do="' + op + '" ' + attrs + '>' + safe(label) + '</button>'
    );
  }
  function draw() {
    const active = data.jobs.filter(tabs.Active).length;
    $('jobCount').hidden = !active;
    $('jobCount').textContent = active;
    if (page !== 'jobs') return;
    $('jobWarning').textContent = data.warning || '';
    $('stopAll').disabled = !data.jobs.some((j) => !j.saved && !tabs.Finished(j));
    $('jobTabs').innerHTML = Object.keys(tabs)
      .map(
        (t) =>
          '<button type="button" aria-pressed="' +
          (tab === t) +
          '" data-filter="' +
          t +
          '">' +
          t +
          '</button>',
      )
      .join('');
    const rows = data.jobs.filter(
      (j) => tabs[tab](j) && j.query.toLowerCase().includes($('jobSearch').value.toLowerCase()),
    );
    $('jobList').innerHTML =
      rows
        .map((j) => {
          const n = j.steps.filter((s) => s.status === 'completed').length;
          const problem = j.steps.find((s) => ['uncertain', 'failed', 'waiting'].includes(s.status));
          const running = j.steps.find((s) => s.status === 'running');
          const live = tabs.Active(j),
            end = tabs.Finished(j),
            open = expanded.has(j.id) || (!expanded.has('-' + j.id) && (!!problem || live));
          const text = j.saved
            ? 'Saved'
            : j.steps.some((s) => s.status === 'approval')
              ? 'Approval'
              : j.status;
          const detail = open
            ? j.steps
                .map((s) => {
                  const attr = 'data-step="' + s.id + '"';
                  const o = s.output;
                  const stamp =
                    {
                      completed: 'Check',
                      approval: 'ShieldCheck',
                      failed: 'TriangleAlert',
                      uncertain: 'TriangleAlert',
                      waiting: 'CircleHelp',
                      running: 'Loader',
                    }[s.status] || 'Dot';
                  return (
                    '<div class="jobStep ' +
                    s.status +
                    '">' +
                    icon(stamp) +
                    '<div><b>' +
                    safe(s.stage || s.title) +
                    '</b><small>' +
                    safe(s.status) +
                    (s.attempts > 1 ? ' · ' + s.attempts + ' attempts' : '') +
                    '</small>' +
                    (o ? '<p>' + safe(o.text) + '</p>' : '') +
                    (s.error ? '<p class="jobError">' + safe(s.error) + '</p>' : '') +
                    (o?.detail
                      ? '<details><summary>Details</summary><pre>' + safe(o.detail) + '</pre></details>'
                      : '') +
                    (o?.artifactId ? button('inspect', 'Open artifact', attr) : '') +
                    (s.draft && !s.receipt
                      ? '<div class="draft"><small>Draft · sending unconfirmed</small><p>' +
                        safe(s.draft) +
                        '</p>' +
                        button('copyDraft', 'Copy link', attr) +
                        '</div>'
                      : '') +
                    (o?.sources &&
                    !live &&
                    !end &&
                    j.steps.some((x) => x.tool === 'send' && x.data.source === s.id)
                      ? '<div class="jobActions">' +
                        o.sources
                          .map((url, i) =>
                            button(
                              'source',
                              (url === o.url ? 'Selected ' : 'Use ') +
                                (i + 1) +
                                ' · ' +
                                new URL(url).hostname,
                              attr + ' data-index="' + i + '"',
                            ),
                          )
                          .join('') +
                        '</div>'
                      : '') +
                    (o?.rows && !live && !end
                      ? '<div class="jobActions">' +
                        o.rows
                          .map((r, i) => button('offer', 'Use ' + r.store, attr + ' data-index="' + i + '"'))
                          .join('') +
                        button('refresh', 'Refresh prices', attr) +
                        '</div>'
                      : '') +
                    '</div></div>'
                  );
                })
                .join('')
            : '';
          return (
            '<article class="jobCard" data-job="' +
            j.id +
            '"><button class="jobHeader" data-do="toggle" aria-expanded="' +
            open +
            '"><span class="jobBadge ' +
            j.status +
            '">' +
            safe(text) +
            '</span><b>' +
            safe(j.query) +
            '</b><small>' +
            n +
            ' / ' +
            j.steps.length +
            '</small>' +
            icon(open ? 'ChevronDown' : 'ChevronRight') +
            '</button>' +
            '<progress max="' +
            j.steps.length +
            '" value="' +
            n +
            '"></progress>' +
            (!open
              ? '<small>' +
                safe(
                  problem?.error || running?.stage || running?.title || j.steps.at(-1)?.output?.text || '',
                ) +
                '</small>'
              : detail) +
            '<div class="jobActions"><small>' +
            safe(new Date(j.created).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) +
            ' · ' +
            (j.calls || 0) +
            ' model calls' +
            (j.temporary ? ' · Session only' : '') +
            '</small>' +
            (end || j.saved
              ? button('repeat', 'Run again')
              : live
                ? button('pause', 'Pause') + button('priority', j.priority ? 'Normal priority' : 'Prioritize')
                : button('resume', 'Resume')) +
            (!live && !end ? button('edit', 'Edit') : '') +
            (!end && !j.saved ? button('cancel', 'Cancel') : '') +
            (!live ? button('delete', 'Delete') : '') +
            '</div></article>'
          );
        })
        .join('') ||
      '<div class="jobEmpty">' +
        icon('ListChecks') +
        '<h3>No tasks here yet</h3><p>Start with a calculator and export it to PDF, or run several tasks at once.</p><button class="secondary" data-do="example">Try an example</button></div>';
  }
  function note(text) {
    $($('jobConfig').open ? 'configNotice' : 'jobNotice').textContent = text;
  }
  async function act(op, fields = {}) {
    try {
      const ticket = ++seq;
      const response = await api(op, fields);
      if (ticket === seq) {
        data = response;
        draw();
      }
      return true;
    } catch (e) {
      note(e.message);
      return false;
    }
  }
  window.refreshJobs = () => act('list');
  window.jarvis.listen((name, value) => {
    if (name === 'jobsChanged' || (name === 'sync' && snapshot?.prefs.setup && page === 'jobs'))
      window.refreshJobs();
    if (name === 'jobNotice') note(value);
  });
  $('jobSearch').oninput = draw;
  function reset() {
    editing = null;
    $('jobInput').value = '';
    $('saveFlow').textContent = 'Save workflow';
    $('runFlow').innerHTML = icon('Play') + 'Run task';
    tab = 'All';
    $('jobSearch').value = '';
    draw();
  }
  $('jobForm').onsubmit = async (e) => {
    e.preventDefault();
    note('');
    const text = $('jobInput').value.trim();
    if (await act(editing ? 'edit' : 'start', { text, id: editing })) {
      if (editing) note('Changes saved. Resume when ready.');
      reset();
    }
  };
  $('saveFlow').onclick = async () => {
    if (editing || (await act('save', { text: $('jobInput').value }))) reset();
  };
  $('stopAll').onclick = () => act('stopAll');
  $('jobs').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.filter) {
      tab = b.dataset.filter;
      draw();
      return;
    }
    const op = b.dataset.do;
    if (!op) return;
    const id = b.closest('[data-job]')?.dataset.job;
    const j = data.jobs.find((x) => x.id === id),
      step = Number(b.dataset.step);
    if (op === 'toggle') {
      const was = b.getAttribute('aria-expanded') === 'true';
      expanded.delete(was ? id : '-' + id);
      expanded.add(was ? '-' + id : id);
      draw();
      return;
    }
    if (op === 'example') {
      $('jobInput').value = 'Build a SIP calculator then export as PDF';
      $('jobInput').focus();
      return;
    }
    if (op === 'edit') {
      editing = id;
      $('jobInput').value = j.query;
      $('jobInput').focus();
      $('runFlow').textContent = 'Save changes';
      $('saveFlow').textContent = 'Discard';
      return;
    }
    if (op === 'copyDraft') {
      await call('jobCopy', { id, step }).then(
        () => note('Draft copied.'),
        (e) => note(e.message),
      );
      return;
    }
    if (
      op === 'repeat' &&
      j.steps.some((s) => s.receipt) &&
      !confirm('This workflow already sent a message. Start a new run that may send it again?')
    )
      return;
    if (op === 'delete' && !confirm('Delete this task record? Saved artifacts will remain.')) return;
    note('');
    if (op === 'source' || op === 'offer' || op === 'refresh') {
      if (
        await act(op === 'source' ? 'source' : 'offer', {
          id,
          step,
          index: Number(b.dataset.index || 0),
          refresh: op === 'refresh',
        })
      )
        note('Selection updated. Resume to continue.');
      return;
    }
    await act(op, { id });
  };
  function contacts() {
    $('botState').textContent = data.connected ? '· Token saved' : '· Disconnected';
    $('removeBot').hidden = !data.connected;
    $('contactForm').hidden = !data.connected;
    $('contactList').innerHTML = data.contacts
      .map(
        (c) =>
          '<div class="row"><span>' +
          safe(c.alias) +
          ' · @' +
          safe(c.name) +
          ' · ' +
          safe(c.id) +
          '</span>' +
          button('forgetContact', 'Remove', 'data-id="' + safe(c.id) + '"') +
          '</div>',
      )
      .join('');
  }
  $('jobPreferences').onclick = async () => {
    if (!(await act('list'))) return;
    const p = snapshot.prefs,
      form = $('jobOptions').elements;
    for (const [name, key] of Object.entries({
      mode: 'jobMode',
      market: 'market',
      edition: 'edition',
      calls: 'jobCalls',
      tokens: 'jobTokens',
    }))
      form.namedItem(name).value = p[key];
    contacts();
    $('jobConfig').showModal();
    note('');
  };
  $('jobDismiss').onclick = () => $('jobConfig').close();
  $('jobConfig').onclose = () => $('botForm').reset();
  for (const [el, op] of [
    ['botForm', 'discord'],
    ['contactForm', 'contact'],
    ['jobOptions', 'options'],
  ]) {
    $(el).onsubmit = async (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      const fields = Object.fromEntries(new FormData(form));
      if (op === 'discord') form.reset();
      if (await act(op, fields)) {
        if (op === 'contact') form.reset();
        contacts();
        note('Saved. Resume any waiting jobs when ready.');
      }
    };
  }
  $('removeBot').onclick = async () => {
    if (await act('discord', { remove: true })) contacts();
  };
  $('contactList').onclick = async (e) => {
    if (e.target.dataset.id && (await act('forgetContact', { id: e.target.dataset.id }))) contacts();
  };
})();
