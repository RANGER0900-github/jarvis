'use strict';
(() => {
  const bar = $('contextBar');
  let data = { jobs: [], contacts: [] },
    selected,
    revision,
    sequence = 0,
    offset = 0;
  const live = (j) => ['running', 'queued'].includes(j.status);
  const ended = (j) => ['cancelled', 'completed'].includes(j.status);
  const btn = (op, label, extra = '') =>
    '<button type="button" data-action="' + op + '" ' + extra + '>' + safe(label) + '</button>';
  function revisionMode(job) {
    revision = job?.id;
    $('query').value = job?.query || '';
    $('query').placeholder = job ? 'Revise this request…' : 'Ask Jarvis anything…';
    $('query').focus();
    talkButton();
    render();
  }
  window.submitRevision = (text) => {
    if (!revision) return;
    const id = revision;
    return act('edit', { id, text }).then(async (ok) => {
      if (!ok) {
        $('query').value = text;
        talkButton();
        return;
      }
      revisionMode(null);
      await act('resume', { id });
    });
  };
  function render() {
    const pending = data.jobs.filter((j) => !ended(j) && !j.saved);
    const j = pending.find((x) => x.id === selected) || pending.find(live) || pending[0];
    const last = data.jobs.find((x) => x.status === 'completed' && x.query === view.query);
    const artifact = last?.steps.findLast((s) => s.output?.artifactId);
    let html = '';
    if (revision) html = '<span>Editing your request</span>' + btn('discard', 'Discard');
    else if (j) {
      const s =
        j.steps.find((x) => x.need && x.status === 'waiting') ||
        j.steps.find((x) => x.error && x.status !== 'completed') ||
        j.steps.find((x) => ['running', 'approval'].includes(x.status));
      const label =
        live(j) || (view.query === j.query && view.phase !== 'idle' && j.status !== 'paused')
          ? j.query
          : j.status === 'paused'
            ? 'Paused · ' + j.query
            : s?.error || j.query;
      html =
        '<div class="conversationLine">' +
        (pending.length > 1
          ? btn('next', pending.indexOf(j) + 1 + ' / ' + pending.length + ' ›', 'title="Next request"')
          : '') +
        '<span title="' +
        safe(j.query) +
        '">' +
        safe(label) +
        '</span>';
      if (live(j))
        html +=
          btn('pause', 'Pause') +
          (pending.length > 1 ? btn('priority', j.priority ? 'Normal priority' : 'Prioritize') : '');
      else if (!j.steps.some((x) => x.status === 'uncertain')) {
        if (!s?.need && s?.tool !== 'clarify')
          html += btn('resume', j.status === 'paused' ? 'Resume' : 'Retry');
        html += btn('edit', 'Revise');
      }
      html += btn('cancel', 'Cancel') + '</div>';
      if (!live(j)) {
        let answers = (s?.options || [])
          .map((label, i) => btn('answer', label, 'data-index="' + i + '" data-step="' + s.id + '"'))
          .join('');
        const draft = j.steps.find((x) => x.draft && !x.receipt);
        if (draft)
          answers +=
            btn('copy', 'Copy link', 'data-step="' + draft.id + '"') + btn('connect', 'Discord settings');
        const price = j.steps.find((x) => x.output?.rows);
        if (price && !j.steps.some((x) => x.tool === 'send' && x.committed))
          answers += btn('refresh', 'Refresh prices', 'data-step="' + price.id + '"');
        if (answers) html += '<div class="answerOptions">' + answers + '</div>';
      }
    } else if (artifact && ['done', 'speaking'].includes(view.phase)) {
      html =
        '<div class="conversationLine resultLine">' +
        icon('CircleCheck') +
        '<span>' +
        safe(artifact.output.text) +
        '</span>' +
        btn('inspect', 'Open result', 'data-step="' + artifact.id + '"') +
        '</div>';
    }
    bar.dataset.id = j?.id || last?.id || '';
    if (bar.innerHTML !== html) bar.innerHTML = html;
    bar.hidden = !html;
    if (page === 'activity') {
      $('storageNotice').textContent = data.warning || '';
      const list = data.jobs.filter((x) => !live(x));
      $('localRequests').hidden = !list.length;
      if (offset >= list.length) offset = 0;
      $('archive').innerHTML =
        list
          .slice(offset, offset + 12)
          .map((j) => {
            const art = j.steps.findLast((s) => s.output?.artifactId);
            return (
              '<div class="conversationLine" data-id="' +
              j.id +
              '"><span>' +
              safe(j.query) +
              '</span><small>' +
              safe(j.saved ? 'Saved' : j.status) +
              '</small>' +
              (art ? btn('inspect', 'Open result', 'data-step="' + art.id + '"') : '') +
              btn('load', 'Use again') +
              btn('delete', 'Forget') +
              '</div>'
            );
          })
          .join('') +
        (offset ? btn('prev', 'Previous') : '') +
        (offset + 12 < list.length ? btn('more', 'Next') : '');
    }
    if (page === 'connect') {
      $('botState').textContent = data.connected ? '· Connected' : '· Disconnected';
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
            btn('forgetContact', 'Remove', 'data-id="' + safe(c.id) + '"') +
            '</div>',
        )
        .join('');
    }
  }
  async function act(op, fields = {}) {
    const ticket = ++sequence;
    try {
      const response = await call('jobs', { op, ...fields, compact: page !== 'activity' });
      if (ticket === sequence) {
        data = response;
        render();
      }
      return true;
    } catch (e) {
      msg(e.message);
      return false;
    }
  }
  window.refreshConversation = () => act('list');
  window.jarvis.listen((name, value) => {
    if (
      name === 'jobsChanged' ||
      (name === 'sync' && snapshot?.prefs.setup && value.prefs.project !== data.project)
    ) {
      if (name === 'sync' && data.project && data.project !== value.prefs.project) {
        revision = null;
        selected = null;
        offset = 0;
      }
      window.refreshConversation();
    }
    if (name === 'view') render();
    if (name === 'jobNotice') msg(value);
  });
  async function onAction(event) {
    const b = event.target.closest('[data-action]');
    if (!b) return;
    const op = b.dataset.action,
      id = b.closest('[data-id]')?.dataset.id,
      step = Number(b.dataset.step);
    const j = data.jobs.find((x) => x.id === id);
    if (op === 'discard') return revisionMode(null);
    if (op === 'more' || op === 'prev') {
      offset += op === 'more' ? 12 : -12;
      render();
      return;
    }
    if (!j) return;
    if (op === 'next') {
      const active = data.jobs.filter((x) => !ended(x) && !x.saved);
      selected = active[(active.indexOf(j) + 1) % active.length].id;
      render();
      return;
    }
    if (op === 'load') {
      go('home');
      revisionMode(null);
      $('query').value = j.query;
      talkButton();
      return;
    }
    if (op === 'edit') return revisionMode(j);
    if (op === 'connect') {
      go('connect');
      $('discordSettings').open = true;
      return;
    }
    if (op === 'copy')
      return call('jobCopy', { id, step }).then(
        () => msg('Link copied.'),
        (e) => msg(e.message),
      );
    if (op === 'answer')
      return act(op, {
        id,
        step,
        index: Number(b.dataset.index),
        label: b.textContent,
        need: j.steps[step].need,
      });
    if (op === 'refresh') {
      if (await act('offer', { id, step, index: 0, refresh: true })) await act('resume', { id });
      return;
    }
    if (op === 'delete' && !confirm('Forget this local request? Files and artifacts are kept.')) return;
    await act(op, { id, step: Number.isInteger(step) ? step : undefined });
  }
  bar.onclick = onAction;
  $('archive').onclick = onAction;
  // A delayed details toggle can overwrite the user's first selection.
  window.loadUsageLimits = () => {
    for (const [name, key] of Object.entries({ mode: 'jobMode', calls: 'jobCalls', tokens: 'jobTokens' }))
      $('jobOptions').elements.namedItem(name).value = snapshot.prefs[key];
  };
  for (const [form, op] of [
    ['botForm', 'discord'],
    ['contactForm', 'contact'],
    ['jobOptions', 'options'],
  ]) {
    $(form).onsubmit = async (e) => {
      e.preventDefault();
      const f = e.currentTarget;
      const fields = Object.fromEntries(new FormData(f));
      if (op === 'discord') f.reset();
      if (await act(op, fields)) {
        if (op === 'contact') f.reset();
        msg('Saved.');
      }
    };
  }
  $('removeBot').onclick = () => act('discord', { remove: true });
  $('contactList').onclick = (e) => {
    if (e.target.dataset.id) act('forgetContact', { id: e.target.dataset.id });
  };
})();
