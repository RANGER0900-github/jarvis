'use strict';
let projectState, fileState, editingMemory;
const scopes = { project: 'Project', preference: 'Preference', global: 'Global' };
const work = (op, params = {}) => call('workspace', { op, ...params });
function clearFile() {
  fileState = undefined;
  $('filename').readOnly = false;
  $('filename').value = '';
  $('source').value = '';
  $('saveFile').textContent = 'Save file';
}
const dirty = () =>
  fileState ? fileState.text !== $('source').value : !!($('source').value || $('filename').value);
const discard = () => !dirty() || confirm('Discard the unsaved file draft?');
function chooseTab(files, routines = false) {
  $('routinePane').hidden = !routines;
  $('routineTab').setAttribute('aria-pressed', String(routines));
  $('filesPane').hidden = !files;
  $('memPane').hidden = files || routines;
  $('filesTab').setAttribute('aria-pressed', String(files));
  $('memTab').setAttribute('aria-pressed', String(!files && !routines));
}
function clearMemory() {
  editingMemory = undefined;
  $('localMemory').checked = false;
  $('memoryText').value = '';
  $('scope').disabled = false;
  $('storeMemory').textContent = 'Remember';
}
function paintWorkspace(data) {
  if (projectState?.active !== data.active) {
    $('revisions').close();
    $('makeRoutine').reset();
    clearFile();
    clearMemory();
  }
  paintMemory(data, projectState);
  projectState = data;
  $('routineList').innerHTML = (data.routines || [])
    .map(
      (r, i) =>
        '<div class="card savedRoutine"><div class="row"><strong>' +
        safe(r.name) +
        '</strong><button class="link" data-toggle-routine="' +
        i +
        '">' +
        (r.enabled === false ? 'Enable' : 'Disable') +
        '</button>' +
        (r.versions?.length
          ? '<button class="link" data-rollback="' + i + '">Previous version</button>'
          : '') +
        '<button class="link" data-start="' +
        i +
        '">Run</button><button class="link" data-revise="' +
        i +
        '">Edit</button><button class="link" data-erase="' +
        i +
        '">Remove</button></div><small>Say “Jarvis, run routine ' +
        safe(r.name) +
        '”</small><p>' +
        r.lines.map(safe).join(' → ') +
        '</p></div>',
    )
    .join('');
  $('project').innerHTML = data.projects
    .map((name) => '<option ' + (name === data.active ? 'selected' : '') + '>' + safe(name) + '</option>')
    .join('');
  $('useMemory').innerHTML = option('useMemory', snapshot.prefs.useMemory);
  $('memories').innerHTML = data.memories.length
    ? data.memories
        .map(
          (e, i) =>
            '<div class="memRow"><span class="scope ' +
            e.scope +
            '">' +
            scopes[e.scope] +
            (e.localOnly ? ' · Local' : '') +
            '</span><span>' +
            safe(e.text) +
            memoryMeta(e, i, data.memoryInfo) +
            '</span>' +
            (e.pending ? '<span></span>' : '<button class="link" data-edit="' + i + '">Edit</button>') +
            '<button data-remove="' +
            i +
            '" title="Remove memory">' +
            icon('Trash2') +
            '</button></div>',
        )
        .join('')
    : '<div class="empty">' +
      icon('BrainCircuit') +
      '<h3>What should I remember?</h3><p>Try a preference like “Keep answers short.” Project details stay with this project.</p></div>';
  $('files').innerHTML =
    data.files
      .map(
        (name) =>
          '<button class="' +
          (name === fileState?.name ? 'active' : '') +
          '" data-filename="' +
          safe(name) +
          '">' +
          icon('NotebookPen') +
          '<span>' +
          safe(name) +
          '</span></button>',
      )
      .join('') || '<small>Files you save in this project will appear here.</small>';
}
async function loadWorkspace() {
  try {
    const refresh = fileState && !dirty() ? fileState.name : null;
    paintWorkspace(await work('snapshot'));
    if (refresh && fileState) {
      const latest = await work('read', { name: refresh });
      if (latest.text === null) clearFile();
      else {
        fileState = latest;
        $('source').value = latest.text;
      }
    }
  } catch (e) {
    msg(e.message);
  }
}
function inWorkspace(event, fn) {
  return async (e) => {
    e.preventDefault();
    try {
      await fn(e);
    } catch (err) {
      msg(err.message);
      if (projectState) $('project').value = projectState.active;
    }
  };
}
$('addProject').onsubmit = inWorkspace('submit', async () => {
  if (!discard()) return;
  paintWorkspace(await work('select', { name: $('projectName').value.trim(), create: true }));
  $('projectName').value = '';
  $('addProject').hidden = true;
});
$('project').onchange = inWorkspace('change', async () => {
  if (!discard()) {
    $('project').value = projectState.active;
    return;
  }
  paintWorkspace(await work('select', { name: $('project').value }));
});
$('useMemory').onchange = inWorkspace('change', async (e) => {
  await call('prefs', { useMemory: e.target.checked });
  await loadWorkspace();
});
$('addMemory').onsubmit = inWorkspace('submit', async () => {
  paintWorkspace(
    await work('memory', {
      project: projectState.active,
      scope: $('scope').value,
      text: $('memoryText').value,
      id: editingMemory?.id,
      localOnly: $('localMemory').checked,
      revision: editingMemory?.revision,
    }),
  );
  clearMemory();
  msg('Memory saved on this PC.');
});
$('workspace').addEventListener('click', async (event) => {
  const b = event.target.closest('button');
  if (!b || b.closest('form')) return;
  const { id, dataset: d } = b;
  try {
    if (id === 'routineTab') return chooseTab(false, true);
    if (d.toggleRoutine !== undefined) {
      paintWorkspace(
        await work('toggleRoutine', {
          name: projectState.routines[d.toggleRoutine].name,
          project: projectState.active,
        }),
      );
      return;
    }
    if (d.rollback !== undefined) {
      const r = projectState.routines[d.rollback];
      $('routineName').value = r.name;
      $('instructions').value = r.versions[0].join('\n');
      $('instructions').focus();
      msg('Review the earlier version and save to restore it.');
      return;
    }
    const saved = projectState?.routines?.[d.start ?? d.revise ?? d.erase];
    if (saved) {
      if (d.start !== undefined) return await call('request', 'run routine ' + saved.name);
      if (d.revise !== undefined) {
        $('routineName').value = saved.name;
        $('instructions').value = saved.lines.join('\n');
        $('instructions').focus();
      }
      if (d.erase !== undefined && confirm('Remove ' + saved.name + '?'))
        paintWorkspace(
          await work('routine', {
            project: projectState.active,
            name: saved.name,
            remove: true,
            previous: saved.lines,
          }),
        );
      return;
    }
    if (id === 'historyFile') {
      if (!fileState) return msg('Open a saved file to see its history.');
      if (dirty()) return msg('Save your draft before comparing versions.');
      const items = await work('versions', { name: fileState.name });
      if (!items.length) return msg('No previous saves for this file yet.');
      $('previousSave').replaceChildren(
        ...items.map(
          (id, i) => new Option(i + 1 + ' · ' + new Date(Number(id.slice(0, 13))).toLocaleString(), id),
        ),
      );
      $('revisions').showModal();
      await compareSave();
      return;
    }
    if (id === 'memTab' || id === 'filesTab') return chooseTab(id === 'filesTab');
    if (id === 'createProject') {
      $('addProject').hidden = !$('addProject').hidden;
      $('projectName').focus();
    }
    if (id === 'folder') await work('folder');
    if (d.remove !== undefined || d.edit !== undefined) {
      const e = projectState.memories[d.remove ?? d.edit];
      if (d.edit !== undefined) {
        editingMemory = { id: e.id, revision: e.revision };
        $('localMemory').checked = !!e.localOnly;
        $('scope').value = e.scope;
        $('scope').disabled = true;
        $('memoryText').value = e.text;
        $('memoryText').focus();
        $('storeMemory').textContent = 'Save edit';
      } else if (confirm('Remove this ' + scopes[e.scope].toLowerCase() + ' memory?')) {
        paintWorkspace(
          await work('memory', {
            project: projectState.active,
            id: e.id,
            scope: e.scope,
            revision: e.revision,
            remove: true,
          }),
        );
        clearMemory();
      }
    }
    if (id === 'newFile' && discard()) {
      clearFile();
      $('filename').focus();
      paintWorkspace(projectState);
    }
    if (d.filename && discard()) {
      fileState = await work('read', { name: d.filename });
      $('filename').value = fileState.name;
      $('filename').readOnly = true;
      $('source').value = fileState.text ?? '';
      $('saveFile').textContent = 'Save changes';
      paintWorkspace(projectState);
    }
    if (id === 'saveFile') {
      const name = $('filename').value.trim();
      if (!name) return msg('Enter a file name, such as hello.py');
      if (fileState && !confirm('Save changes to ' + name + '?')) return;
      fileState = await work('save', {
        name,
        text: $('source').value,
        version: fileState?.version ?? null,
        project: projectState.active,
      });
      $('filename').readOnly = true;
      $('saveFile').textContent = 'Save changes';
      await loadWorkspace();
      msg('Saved ' + name + '.');
    }
    if (id === 'generate') {
      if ((fileState && dirty()) || (!fileState && $('source').value))
        return msg('Save your changes before asking Jarvis to edit the file.');
      const name = $('filename').value.trim() || 'hello.py';
      const start = (fileState ? 'Edit ' : 'Write code in ') + name + ' to ';
      requestText(start);
      $('query').setSelectionRange(start.length, start.length);
    }
  } catch (e) {
    msg(e.message);
  }
});

let restoring;
async function compareSave() {
  const chosen = fileState,
    id = $('previousSave').value;
  restoring = null;
  $('restoreDraft').disabled = true;
  try {
    const old = await work('previous', { name: chosen.name, project: chosen.project, id });
    if (chosen !== fileState || id !== $('previousSave').value) return;
    const renderDiff = (node, text, other) => {
      const rows = text.split('\n'),
        peer = other.split('\n');
      if (rows.length > 2500) {
        node.textContent = text;
        return;
      }
      node.replaceChildren(
        ...rows.map((line, i) => {
          const span = document.createElement('span');
          if (line !== peer[i]) span.className = 'changed';
          span.textContent = line + '\n';
          return span;
        }),
      );
    };
    renderDiff($('older'), old, chosen.text);
    renderDiff($('newer'), chosen.text, old);
    restoring = { old, chosen };
    $('restoreDraft').disabled = false;
  } catch (e) {
    $('revisions').close();
    msg(e.message);
  }
}
$('previousSave').onchange = compareSave;
$('closeHistory').onclick = () => $('revisions').close();
$('revisions').onclose = () => {
  restoring = null;
  $('older').replaceChildren();
  $('newer').replaceChildren();
};
$('restoreDraft').onclick = () => {
  if (!restoring || fileState !== restoring.chosen || dirty()) return $('revisions').close();
  $('source').value = restoring.old;
  $('revisions').close();
  msg('Draft loaded. Review it before saving.');
};
$('purgeVersions').onclick = async () => {
  if (!fileState || !confirm('Permanently clear earlier versions of this file? The current file stays.'))
    return;
  try {
    await work('purge', { name: fileState.name, project: fileState.project });
    $('revisions').close();
    msg('Version history cleared.');
  } catch (e) {
    $('revisions').close();
    msg(e.message);
  }
};

$('focusExample').onclick = () => {
  $('routineName').value = 'Focus';
  $('instructions').value =
    'Open Notepad\nPlay study music on YouTube\nSet YouTube volume to 25 percent\nSet a timer for 25 minutes';
};
$('makeRoutine').onsubmit = inWorkspace('submit', async () => {
  const name = $('routineName').value.trim(),
    lines = $('instructions')
      .value.split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  const old = projectState.routines.find((r) => r.name.toLowerCase() === name.toLowerCase());
  if (old && !confirm('Replace the saved steps for ' + old.name + '?')) return;
  paintWorkspace(await work('routine', { name, lines, previous: old?.lines, project: projectState.active }));
  $('makeRoutine').reset();
  msg('Saved. Say “Run routine ' + name + '”.');
});
