'use strict';
const memoryCall = (op, extra = {}) => call('memory7', { op, project: snapshot.prefs.project, ...extra });
let memOffset = 0,
  memSerial = 0,
  memNotice,
  memDelay;
async function refreshMemory(offset = 0) {
  const serial = ++memSerial;
  try {
    const data = await work('snapshot', { query: $('memoryFind').value, offset });
    if (serial === memSerial && data.active === snapshot.prefs.project) paintWorkspace(data);
  } catch (e) {
    msg(e.message);
  }
}
function paintMemory(data, prev) {
  const m = data.memoryInfo;
  if (!m) return;
  if (prev?.active !== data.active || !m.search) $('memoryFind').value = m.search || '';
  memOffset = m.offset;
  $('memoryTools').hidden = m.private || m.offline;
  $('memoryCount').textContent = m.offline
    ? 'Secure storage unavailable. Unlock Windows to try again.'
    : m.private
      ? 'Learning, recall, summaries and task history paused.'
      : m.warning || m.total + ' memories · ' + m.semantic;
  $('privateMode').textContent = m.private ? 'End private session' : 'Private session';
  $('learning').innerHTML = ['autoRemember', 'shareMemory', 'summaries']
    .map((k) => option(k, snapshot.prefs[k]))
    .join('');
  $('semantic').textContent = snapshot.prefs.semanticMemory
    ? 'Use lightweight search'
    : 'Get multilingual search';
  $('semanticStatus').textContent =
    'Local search · ' +
    m.semantic +
    ' · Optional E5 Small download, 136 MB. Chat retention applies to saved summaries. Completed task summaries expire after 90 days.';
  $('memoryDays').value = m.retention;
  $('memoryPrev').disabled = !m.offset;
  $('memoryNext').disabled = m.offset + 60 >= m.total;
  $('bulkForget').disabled = !data.memories.length;
}
const memButton = (k, label, i = '') =>
  '<button type="button" class="link" data-mem="' +
  k +
  '" data-index="' +
  i +
  '">' +
  safe(label) +
  '</button>';
function memoryMeta(e, i, m) {
  const reason = m.why.find((v) => v.id === e.id)?.reason;
  return (
    '<small class="memMeta">' +
    safe(
      (e.pending ? 'Review · ' : e.pinned ? 'Pinned · ' : '') +
        e.source +
        ' · ' +
        new Date(e.at).toLocaleDateString() +
        (reason ? ' · Used for ' + reason.toLowerCase() : ''),
    ) +
    '</small><span class="memActions">' +
    (e.pending ? memButton('review', 'Choose scope', i) : memButton('pin', e.pinned ? 'Unpin' : 'Pin', i)) +
    memButton('details', 'History', i) +
    '</span>'
  );
}
function showNotice(e) {
  memNotice = e;
  const n = $('memoryNotice');
  n.hidden = !e;
  n.replaceChildren();
  if (!e) return;
  n.innerHTML =
    icon('BrainCircuit') +
    '<div><b>' +
    (e.review || e.pending ? 'Remember this?' : 'Memory saved') +
    '</b><small>' +
    safe(e.review ? 'Review this detail before saving it locally.' : e.text) +
    '</small></div>' +
    (e.review || e.pending ? memButton('review', 'Review') : memButton('undo', 'Undo')) +
    memButton('view', 'Workspace') +
    memButton('dismiss', 'Dismiss');
}
let historyRecord;
const dialog = $('memoryDialog');
function memoryPopup(title, html, label, run) {
  $('memoryTitle').textContent = title;
  $('memoryDetail').innerHTML = html;
  const btn = $('memoryConfirm');
  btn.hidden = !run;
  btn.textContent = label || '';
  btn.onclick = async () => {
    btn.disabled = true;
    try {
      await run();
      dialog.close();
      await refreshMemory();
    } catch (e) {
      msg(e.message);
      dialog.close();
    } finally {
      btn.disabled = false;
    }
  };
  if (!dialog.open) dialog.showModal();
}
$('memoryDismiss').onclick = () => dialog.close();
dialog.onclose = () => {
  historyRecord = undefined;
  $('memoryDetail').replaceChildren();
  $('memoryConfirm').onclick = null;
};
function reviewMemory(e) {
  memoryPopup(
    'Choose who can use this memory',
    '<p>' +
      safe(e.text) +
      '</p><select id="reviewScope">' +
      Object.keys(scopes)
        .map(
          (k) =>
            '<option value="' +
            k +
            '" ' +
            (k === (e.suggestedScope || e.scope) ? 'selected' : '') +
            '>' +
            scopes[k] +
            '</option>',
        )
        .join('') +
      '</select><p>' +
      (e.review
        ? 'This detail stays on this PC.'
        : 'Saving replaces a matching preference in the selected scope. You can restore earlier versions in History.') +
      '</p>',
    'Remember',
    async () => {
      await memoryCall(e.review ? 'manual' : 'accept', { ...e, scope: $('reviewScope').value });
      showNotice(null);
    },
  );
}
document.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('[data-mem]');
  if (!btn) return;
  const op = btn.dataset.mem;
  const e = btn.dataset.index === '' ? memNotice : projectState.memories[Number(btn.dataset.index)];
  try {
    if (op === 'dismiss') return showNotice(null);
    if (op === 'view') {
      showNotice(null);
      go('workspace');
      chooseTab(false);
      return;
    }
    if (op === 'review') return reviewMemory(e);
    if (op === 'details') {
      historyRecord = e;
      memoryPopup(
        'Memory history',
        '<p>' +
          safe(e.text) +
          '</p><small>' +
          safe(
            e.source +
              ' · Revision ' +
              e.revision +
              ' · ' +
              (e.localOnly ? 'Local only' : 'Eligible for recall') +
              (e.expires ? ' · Expires ' + new Date(e.expires).toLocaleDateString() : ''),
          ) +
          '</small>' +
          (e.versions || [])
            .map(
              (v, i) =>
                '<p>' +
                safe(v.text) +
                ' ' +
                memButton('restore', 'Restore', btn.dataset.index + ':' + i) +
                '</p>',
            )
            .join(''),
      );
      return;
    }
    const [idx, v] = btn.dataset.index.split(':');
    const row = op === 'restore' ? historyRecord : e;
    await memoryCall(op, {
      id: row.id,
      revision: row.revision,
      index: Number(v),
      project: row.project || snapshot.prefs.project,
    });
    dialog.close();
    showNotice(null);
    await refreshMemory(memOffset);
  } catch (err) {
    msg(err.message);
  }
});
$('learning').onchange = inWorkspace('change', async (e) => {
  await call('prefs', { [e.target.dataset.setting]: e.target.checked });
  await refreshMemory();
});
$('memoryDays').onchange = inWorkspace('change', async (e) => {
  await memoryCall('retention', { days: Number(e.target.value) });
  await refreshMemory();
});
$('memoryFind').oninput = () => {
  clearTimeout(memDelay);
  memDelay = setTimeout(() => refreshMemory(), 200);
};
$('memoryNext').onclick = () => refreshMemory(memOffset + 60);
$('memoryPrev').onclick = () => refreshMemory(Math.max(0, memOffset - 60));
$('privateMode').onclick = inWorkspace('click', async () => {
  const value = !projectState.memoryInfo.private;
  if (
    value &&
    !confirm(
      'Pause learning, chat recall and task history? Explicit saves, timers, external services and their records still work.',
    )
  )
    return;
  await memoryCall('private', { value });
  clearMemory();
  await refreshMemory();
});
$('bulkForget').onclick = inWorkspace('click', async () => {
  const rows = projectState.memories.map(({ id, revision }) => ({ id, revision }));
  if (
    confirm(
      'Permanently forget these ' +
        rows.length +
        ' memories and invalidate affected chat summaries? Backups and task receipts remain.',
    )
  ) {
    await memoryCall('bulk', { rows });
    clearMemory();
    await refreshMemory();
  }
});
$('semantic').onclick = inWorkspace('click', async () => {
  const value = !snapshot.prefs.semanticMemory;
  if (value && !confirm('Download 136 MB from Hugging Face? Search runs locally.')) return;
  $('semantic').disabled = true;
  $('semanticStatus').textContent = 'Preparing search…';
  try {
    await memoryCall('semantic', { value });
    await refreshMemory();
    setTimeout(() => refreshMemory(), 3500);
  } finally {
    $('semantic').disabled = false;
  }
});
for (const k of ['backup', 'importMem'])
  $(k).onclick = () => {
    const save = k === 'backup';
    memoryPopup(
      save ? 'Encrypted backup' : 'Restore memories',
      '<p>' +
        (save
          ? 'Export saved memories from all projects, including local-only records. Keep this password safe. Choose a new filename.'
          : 'Only new memories for existing projects will be merged. Existing entries and deletions take precedence.') +
        '</p><input id="memoryPassword" type="password" autocomplete="off" placeholder="Password · 12 characters minimum">',
      save ? 'Choose location' : 'Choose backup',
      async () => {
        const text = await memoryCall(save ? 'backup' : 'import', { password: $('memoryPassword').value });
        if (text) msg(text);
      },
    );
  };
window.jarvis.listen((key, d) => {
  if (key === 'memoryNotice') {
    showNotice(d);
    if (!d) dialog.close();
  }
  if (key === 'memorySearch') {
    chooseTab(false);
    $('memoryFind').value = d;
    refreshMemory();
  }
  if (key === 'sync') $('privateIndicator').hidden = !d.prefs.privateSession;
  if (key === 'sync') $('memTab').classList.toggle('privateMark', !!d.prefs.privateSession);
});

$('privateIndicator').onclick = () => {
  go('workspace');
  chooseTab(false);
};
