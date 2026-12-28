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
  function templates(s) {
    if (!s?.need) return '';
    if (s.need === 'product') return '<small>Type or say the product name and model.</small>';
    const labels = s.options || [];
    const attrs = 'data-step="' + s.id + '" data-question="' + safe(s.questionId || '') + '"';
    if (s.form) {
      const fields = s.form.fields
        .map((f) => {
          if (f.type === 'image')
            return '<label>Image · optional<input type="file" accept="image/jpeg,image/png,image/webp" multiple data-images></label><div class="thumbnails"></div>';
          if (f.type === 'color')
            return '<label>Accent<input type="color" name="color" value="#7963ff"></label>';
          if (f.type === 'multi')
            return (
              '<fieldset><legend>' +
              safe(f.label) +
              '</legend>' +
              f.options
                .map(
                  (o) =>
                    '<label><input type="checkbox" name="' +
                    f.key +
                    '" value="' +
                    safe(o) +
                    '"><span>' +
                    safe(o) +
                    '</span></label>',
                )
                .join('') +
              '</fieldset><label>Other priorities<input type="text" maxlength="100" data-priority placeholder="Add your own"></label>'
            );
          return (
            '<label>' +
            safe(f.label) +
            '<input required maxlength="180" name="' +
            f.key +
            '" type="' +
            f.type +
            '" ' +
            (f.type === 'range' ? 'min="0" max="100" value="' + f.value + '"' : '') +
            '>' +
            (f.type === 'range' ? '<output>' + f.value + '%</output>' : '') +
            '</label>'
          );
        })
        .join('');
      return (
        '<form class="answerForm" ' +
        attrs +
        '>' +
        fields +
        '<button class="primary">Continue</button></form>'
      );
    }
    if (labels.length > 4 || ['contact', 'source', 'variant', 'offer'].includes(s.need)) {
      const hint =
        {
          contact: 'Choose a contact',
          source: 'Choose a source',
          variant: 'Choose a version',
          offer: 'Choose an offer',
        }[s.need] || 'Select an option';
      return (
        '<select id="clarifySelect" aria-label="' +
        hint +
        '"><option value="">' +
        hint +
        '…</option>' +
        labels.map((label, i) => '<option value="' + i + '">' + safe(label) + '</option>').join('') +
        '</select>' +
        btn('choose', 'Use selection', attrs)
      );
    }
    return (
      labels.map((label, i) => btn('answer', label, attrs + ' data-index="' + i + '"')).join('') +
      (s.need === 'duration' ? '<small>Or say a duration</small>' : '')
    );
  }
  let rendered;
  function render() {
    const pending = data.jobs.filter((j) => !ended(j) && !j.saved);
    const j =
      pending.find((x) => x.id === selected) ||
      pending.find((x) => x.id === view.quick?.id) ||
      pending.find(live) ||
      pending[0];
    const last = data.jobs.find((x) => x.status === 'completed' && x.query === view.query);
    const artifact = last?.steps.findLast((s) => s.output?.artifactId);
    let html = '';
    if (view.projectChoice)
      html =
        '<div class="answerOptions"><select aria-label="Continue a project" id="clarifySelect">' +
        view.projectChoice.labels.map((name) => '<option>' + safe(name) + '</option>').join('') +
        '</select>' +
        btn('projectChoice', 'Continue', 'data-question="' + view.projectChoice.id + '"') +
        '</div>';
    else if (view.invitation)
      html =
        '<div class="answerOptions checkIn">' +
        view.invitation.labels
          .map((l, i) => btn('invite', l, 'data-index="' + i + '" data-offer="' + view.invitation.id + '"'))
          .join('') +
        '</div>';
    else if (revision) html = '<span>Editing your request</span>' + btn('discard', 'Discard');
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
        safe(label + (j.amendment ? ' · ' + j.amendment : '')) +
        '</span>';
      if (live(j))
        html +=
          btn('pause', 'Pause') +
          (pending.length > 1 ? btn('priority', j.priority ? 'Normal priority' : 'Prioritize') : '');
      else if (j.steps.some((x) => x.status === 'uncertain')) {
        const pendingCheck = j.steps.find(
          (x) =>
            x.status === 'uncertain' &&
            x.intent &&
            (x.intent.target || x.intent.endpoint || x.intent.display || x.intent.family === 'discord'),
        );
        if (pendingCheck) html += btn('recheck', 'Check again', 'data-step="' + pendingCheck.id + '"');
      } else {
        if (s?.need && j.status === 'waiting')
          html += btn(
            'focusQuestion',
            'Reply',
            'data-step="' + s.id + '" data-question="' + safe(s.questionId || '') + '"',
          );
        if ((!s?.need || j.status === 'paused') && s?.tool !== 'clarify')
          html += btn('resume', j.status === 'paused' ? 'Resume' : 'Retry');
        if (
          s &&
          !s.committed &&
          s.tool !== 'clarify' &&
          ['waiting', 'failed'].includes(s.status) &&
          !j.steps.some((x) => x.deps.includes(s.id))
        )
          html += btn('skip', 'Skip', 'data-step="' + s.id + '"');
        html += btn('edit', 'Revise');
      }
      html += btn('cancel', 'Cancel') + '</div>';
      if (!live(j) && j.status !== 'paused') {
        let answers = templates(s);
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
    if (rendered !== html) {
      rendered = html;
      bar.innerHTML = html;
    }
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
    if (name === 'sync') {
      for (const el of document.querySelectorAll('[data-social]')) {
        const v = value.prefs[el.dataset.social];
        if (el.type === 'checkbox') el.checked = !!v;
        else if (el !== document.activeElement) el.value = v;
      }
      $('focusToggle').textContent =
        value.prefs.focusUntil > Date.now() ? 'End focus session' : 'Focus for an hour';
      $('proactive').checked = !!value.prefs.proactive;
      $('awareness').checked = !!value.prefs.awareness;
      if (document.activeElement !== $('excludedApps'))
        $('excludedApps').value = (value.prefs.excludedApps || []).join(', ');
      if ($('awarenessOptions').open && value.prefs.project !== data.project) void habits();
    }
    if (name === 'view') {
      if (value.quick) selected = value.quick.id;
      render();
    }
    if (name === 'jobNotice') msg(value);
  });
  async function habits(args = {}) {
    const project = snapshot.prefs.project;
    const target = $('habitRows');
    target.replaceChildren();
    try {
      const rows = await call('habits', { ...args, project });
      if (project !== snapshot.prefs.project) return;
      for (const r of rows) {
        const label = document.createElement('label');
        label.className = 'row';
        label.textContent = r.from + ' → ' + r.to + ' · ' + r.count;
        if (r.count >= 3) {
          const select = document.createElement('select');
          for (const [key, title] of Object.entries({
            suggest: 'Offer first',
            mute: 'Never suggest',
            auto: 'Open automatically',
          }))
            select.add(new Option(title, key));
          select.value = r.mode;
          select.onchange = () => habits({ op: 'mode', from: r.from, to: r.to, mode: select.value });
          label.append(select);
        }
        target.append(label);
      }
      if (!rows.length) target.textContent = 'No learned routines in this project.';
    } catch (e) {
      target.textContent = e.message;
    }
  }
  $('awarenessOptions').ontoggle = () => {
    if ($('awarenessOptions').open) habits();
  };
  $('clearHabits').onclick = () => habits({ op: 'clear' });
  $('awareness').onchange = (e) =>
    call('prefs', { awareness: e.target.checked }).catch((e) => msg(e.message));
  $('excludedApps').onchange = (e) =>
    call('prefs', { excludedApps: e.target.value }).catch((e) => msg(e.message));
  async function diagnostics(copy = false) {
    try {
      const report = await call('diagnostics');
      $('healthRows').innerHTML = report.rows
        .map(
          (row) =>
            '<div class="row"><span>' +
            safe(row.label) +
            '</span><span class="' +
            (row.issue ? 'issue' : '') +
            '">' +
            safe(row.note) +
            '</span></div>',
        )
        .join('');
      if (copy) {
        await call('copyDiagnostics');
        msg('Report copied.');
      }
    } catch (e) {
      msg(e.message);
    }
  }
  $('diagnosticPanel').ontoggle = () => {
    if ($('diagnosticPanel').open) diagnostics();
  };
  $('refreshHealth').onclick = () => diagnostics();
  $('copyHealth').onclick = () => diagnostics(true);
  $('manners').onchange = (e) => {
    const el = e.target;
    if (!el.dataset.social || !el.reportValidity()) return;
    call('prefs', {
      [el.dataset.social]:
        el.type === 'checkbox' ? el.checked : el.type === 'number' ? el.valueAsNumber : el.value,
    }).catch((err) => msg(err.message));
  };
  $('focusToggle').onclick = () =>
    call('prefs', { focusUntil: snapshot.prefs.focusUntil > Date.now() ? 0 : Date.now() + 3600000 }).catch(
      (err) => msg(err.message),
    );
  $('proactive').onchange = async (e) => {
    try {
      await call('prefs', { proactive: e.target.checked });
    } catch (err) {
      e.target.checked = !!snapshot.prefs.proactive;
      msg(err.message);
    }
  };
  $('previewInvite').onclick = async () => {
    try {
      await call('checkInPreview');
      go('home');
    } catch (err) {
      msg(err.message);
    }
  };
  async function onAction(event) {
    const b = event.target.closest('[data-action]');
    if (!b) return;
    const op = b.dataset.action,
      id = b.closest('[data-id]')?.dataset.id,
      step = Number(b.dataset.step);
    const j = data.jobs.find((x) => x.id === id);
    if (op === 'projectChoice') {
      if (!(await call('chooseProject', { id: b.dataset.question, label: $('clarifySelect').value })))
        msg('Ask to continue the project again.');
      return;
    }
    if (op === 'invite') return call('invitation', { id: b.dataset.offer, index: Number(b.dataset.index) });
    if (op === 'discard') return revisionMode(null);
    if (op === 'more' || op === 'prev') {
      offset += op === 'more' ? 12 : -12;
      render();
      return;
    }
    if (!j) return;
    if (op === 'focusQuestion') {
      if (await act(op, { id, step, questionId: b.dataset.question })) {
        $('query').focus();
        msg(j.steps[step].error);
      }
      return;
    }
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
    if (op === 'answer' || op === 'choose') {
      const value = op === 'answer' ? b.dataset.index : $('clarifySelect').value;
      if (value === '') return $('clarifySelect').focus();
      const index = Number(value),
        s = j.steps[step];
      return act('answer', {
        id,
        step,
        index,
        label: s.options[index],
        need: s.need,
        questionId: b.dataset.question,
      });
    }
    if (op === 'refresh') {
      if (await act('offer', { id, step, index: 0, refresh: true })) await act('resume', { id });
      return;
    }
    if (op === 'delete' && !confirm('Forget this local request? Files and artifacts are kept.')) return;
    await act(op, { id, step: Number.isInteger(step) ? step : undefined });
  }
  bar.oninput = (e) => {
    if (e.target.type === 'range') e.target.nextElementSibling.textContent = e.target.value + '%';
  };
  bar.onchange = async (e) => {
    if (!e.target.hasAttribute('data-images')) return;
    const form = e.target.form,
      strip = form.querySelector('.thumbnails');
    const revision = Symbol();
    form.revision = revision;
    strip.replaceChildren();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      for (const file of [...e.target.files].slice(0, 4)) {
        if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 8e6)
          throw Error('Choose photos up to 8 MB each.');
        const picture = await createImageBitmap(file);
        if (form.revision !== revision) {
          picture.close();
          return;
        }
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 640 / Math.max(picture.width, picture.height));
        canvas.width = Math.max(1, Math.round(picture.width * scale));
        canvas.height = Math.max(1, Math.round(picture.height * scale));
        canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
        picture.close();
        const label = document.createElement('label'),
          input = document.createElement('input'),
          img = document.createElement('img');
        input.type = 'radio';
        input.name = 'image';
        input.checked = !strip.children.length;
        img.alt = file.name;
        img.src = input.value = canvas.toDataURL('image/jpeg', 0.74);
        label.append(input, img);
        strip.append(label);
      }
    } catch (err) {
      msg(err.message);
    } finally {
      if (form.revision === revision) button.disabled = false;
    }
  };
  bar.onsubmit = async (e) => {
    e.preventDefault();
    const form = e.target,
      step = Number(form.dataset.step),
      id = bar.dataset.id;
    const values = Object.fromEntries(new FormData(form));
    if (form.querySelector('fieldset')) {
      values.uses = new FormData(form).getAll('uses');
      const custom = form.querySelector('[data-priority]')?.value.trim();
      if (custom) values.uses.push(custom);
    }
    await act('fields', { id, step, questionId: form.dataset.question, values });
  };
  bar.onclick = onAction;
  $('archive').onclick = onAction;
  // A delayed details toggle can overwrite the user's first selection.
  window.loadUsageLimits = () => {
    $('jobOptions').elements.namedItem('autonomy').value = snapshot.prefs.autonomy ? 'on' : 'off';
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
