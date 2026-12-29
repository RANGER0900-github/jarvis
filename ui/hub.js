'use strict';
(() => {
  const hub = $('hub'),
    body = $('hubContent');
  let active = 'library',
    data;
  const api = (op, extra = {}) => call('studio', { op, ...extra });
  const tabs = {
    library: 'Artifacts',
    skills: 'Skills',
    memory: 'Context',
    tools: 'Tools',
    permissions: 'Permissions',
    log: 'Activity',
  };
  const labels = {
    browser: 'Browser control',
    desktop: 'Windows control & screen',
    calendar: 'Calendar access',
    calendarAlerts: 'Calendar notifications',
    projectTools: 'Projects, files & artifacts',
    research: 'Public web research',
    media: 'Media analysis & downloads',
    cloud: 'Configured cloud services',
    agentTools: 'External agents',
    mcp: 'MCP integrations',
    background: 'Parallel background jobs',
    messaging: 'Discord messaging',
    files: 'File writes & exports',
    downloads: 'Public file downloads',
    recovery: 'Automatic task recovery',
  };
  const row = (title, desc, control) =>
    '<div class="hubRow"><div><b>' +
    safe(title) +
    '</b><small>' +
    safe(desc) +
    '</small></div>' +
    control +
    '</div>';
  const button = (title, op, id = '', cls = '') =>
    '<button class="' +
    cls +
    '" data-op="' +
    op +
    '" data-value="' +
    safe(id) +
    '">' +
    safe(title) +
    '</button>';
  const field = (key, label, note) =>
    row(
      label,
      note,
      '<input type="checkbox" aria-label="' +
        safe(label) +
        '" data-pref="' +
        key +
        '" ' +
        (snapshot.prefs[key] ? 'checked' : '') +
        '>',
    );
  const select = (key, label, items) =>
    row(
      label,
      '',
      '<select data-pref="' +
        key +
        '" aria-label="' +
        safe(label) +
        '">' +
        Object.entries(items)
          .map(
            ([v, label]) =>
              '<option value="' +
              v +
              '" ' +
              (snapshot.prefs[key] === v ? 'selected' : '') +
              '>' +
              label +
              '</option>',
          )
          .join('') +
        '</select>',
    );
  const notice = (t) => ($('hubMessage').textContent = t);
  const fail = (e) => (hub.open ? notice(e.message) : msg(e.message));
  function attached() {
    const file = data?.attachment;
    $('attached').hidden = !file;
    $('attached').textContent = file ? '×  ' + file : '';
    $('attached').title = 'Remove ' + (file || 'file');
  }
  function files() {
    const filter = $('searchArtifacts').value.toLowerCase();
    $('artifactList').innerHTML =
      data.items
        .filter((a) => a.title.toLowerCase().includes(filter))
        .map((a) =>
          row(
            a.title,
            a.kind + ' · v' + a.version + ' · ' + new Date(a.at).toLocaleString(),
            button('Open', 'open', a.id) + button('Delete', 'remove', a.id),
          ),
        )
        .join('') || '<p>No matching artifacts. Try a starter above or attach a file.</p>';
  }
  function draw() {
    const p = snapshot.prefs;
    $('hubProject').textContent = p.project;
    $('hubTabs').innerHTML = Object.entries(tabs)
      .map(
        ([k, v]) =>
          '<button data-tab="' + k + '" class="' + (k === active ? 'chosen' : '') + '">' + v + '</button>',
      )
      .join('');
    if (active === 'library') {
      body.innerHTML =
        '<h2>Create something</h2><div class="collection">' +
        [
          ['Sparkles', 'SIP calculator', 'Live investment chart', 'Build a SIP calculator'],
          [
            'Globe',
            'Research report',
            'Public sources & citations',
            'Research the current state of renewable energy in India',
          ],
          [
            'Layers',
            'Interactive app',
            'Sandboxed HTML preview',
            'Build a mini app for a focus timer with a beautiful dial',
          ],
        ]
          .map(
            ([i, t, d, q]) =>
              '<button class="sample" data-op="example" data-value="' +
              q +
              '">' +
              icon(i) +
              '<div>' +
              t +
              '<small>' +
              d +
              '</small></div></button>',
          )
          .join('') +
        '</div><h3>Project library</h3><div class="hubTools"><input id="searchArtifacts" placeholder="Search saved artifacts…" type="search">' +
        button('Open exports', 'folder') +
        '</div><div id="artifactList"></div>';
      $('searchArtifacts').oninput = files;
      files();
    }
    if (active === 'permissions') {
      body.innerHTML =
        '<h2>Access on this PC</h2><p>Choose how Jarvis handles commands. Microphone and startup settings stay unchanged.</p><div class="modes">' +
        [
          ['ask', 'Ask first', 'Review sensitive actions'],
          ['custom', 'Custom', 'Choose available tools'],
          ['full', 'Full access', 'Skip task approvals'],
        ]
          .map(
            ([mode, title, d]) =>
              '<button data-op="access" data-value="' +
              mode +
              '" class="' +
              (mode === p.access ? 'chosen' : '') +
              '"><b>' +
              (mode === p.access ? '✓ ' : '') +
              title +
              '</b><small>' +
              d +
              '</small></button>',
          )
          .join('') +
        '</div><p class="warn">Full access persists across restarts. Nearby voices can trigger clicks, file changes and sharing with configured services. Cloud usage may incur charges. Turn off any tool to switch to Custom and resume approvals.</p>' +
        Object.keys(labels)
          .map((k) => field(k, labels[k], ''))
          .join('');
    }
    if (active === 'tools') {
      const models = {
        auto: 'Follow routing',
        omni: 'NVIDIA · Nano Omni',
        super: 'NVIDIA · Super VL',
        gemini: 'Gemini',
        selected: 'Selected connection',
      };
      body.innerHTML =
        '<h2>Research and media</h2>' +
        select('researchMode', 'Research depth', {
          quick: 'Quick · up to 5 sources',
          deep: 'Deep · up to 20 sources',
        }) +
        select('imageModel', 'Images and PDFs', models) +
        select('videoModel', 'Video', models) +
        field(
          'updates',
          'Spoken progress',
          'Short updates after 8 seconds, then every 25 seconds. Uses the local voice.',
        ) +
        '<h3>Optional Tavily search</h3><p>Public sources and browser search work without a search key. Tavily receives the search query and may charge per search. Keys use Windows protection.</p><div class="hubTools"><input id="tvKey" type="password" autocomplete="off" placeholder="' +
        (p.hasTavily ? 'Saved · paste to replace' : 'Tavily API key') +
        '">' +
        button('Save key', 'tvSave') +
        (p.hasTavily ? button('Remove', 'tvClear') : '') +
        '</div>' +
        (p.hasTavily ? field('tavilyEnabled', 'Use Tavily', 'Used for search when available.') : '') +
        '<p>Attach PNG, JPEG, WebP, PDF, CSV, MP4 or WebM from the Assistant. Public YouTube links use Gemini when available.</p>';
    }
    if (active === 'skills') {
      body.innerHTML =
        '<h2>Skills manager</h2><p>Built-in skills run when relevant. Imported instructions can be invoked by name. External scripts and supporting folders never run.</p><div class="hubTools"><input id="repoSkill" placeholder="GitHub folder or SKILL.md URL">' +
        button('Review link', 'github') +
        button('Local folder', 'local') +
        '</div><div id="reviewSkill"></div>' +
        data.skills
          .map((s) =>
            row(
              s.name,
              s.description +
                ' · ' +
                (s.successes || 0) +
                ' completions' +
                (s.failures >= 3 ? ' · paused, reinstall to reset' : ''),
              (s.versions?.length ? button('Restore previous', 'skillRestore', s.name) : '') +
                button('Use', 'example', 'Use skill ' + s.name + ' to ') +
                button('Remove', 'skillRemove', s.name),
            ),
          )
          .join('') +
        '<h3>Included with Jarvis</h3>' +
        Object.values(data.builtins)
          .map(([name, desc]) => row(name, desc, ''))
          .join('');
    }
    if (active === 'memory') {
      body.innerHTML =
        '<h2>Project context</h2>' +
        field(
          'summaries',
          'Remember compact summaries',
          'Resume on this PC with the same connection. Saved summaries may be included in later requests. Turn off to stop saving and reuse.',
        ) +
        '<p>Explicit memories are managed in Workspace. Forgetting context leaves saved artifacts intact.</p>' +
        Object.entries(data.notes)
          .map(
            ([k, v]) =>
              '<h3>' +
              safe(k.split('-')[0]) +
              '</h3><textarea id="summary-' +
              safe(k) +
              '">' +
              safe(v) +
              '</textarea><div class="hubTools">' +
              button('Save', 'memo', k) +
              button('Forget', 'forgetMemo', k) +
              '</div>',
          )
          .join('') +
        button('Forget project context', 'forget');
    }
    if (active === 'log')
      body.innerHTML =
        '<h2>Local action history</h2><p>Last 100 tasks in this project. Prompts and credentials are excluded.</p>' +
        data.actions
          .map((a) =>
            row(
              a.scope + ' · ' + a.action,
              new Date(a.at).toLocaleString() + ' · ' + a.access,
              safe(a.outcome),
            ),
          )
          .join('');
  }
  async function show(tab) {
    active = tab || active;
    notice('');
    data = await api('list');
    attached();
    draw();
    body.scrollTop = 0;
    if (!hub.open) hub.showModal();
  }
  async function refresh() {
    data = await api('list');
    attached();
  }
  $('dismiss').onclick = () => hub.close();
  $('permissions').onclick = () => show('permissions').catch(fail);
  $('studio').onclick = () => show('library').catch(fail);
  async function attach(file) {
    await api('attach', { file });
    await refresh();
    $('query').focus();
  }
  $('attach').onclick = () => attach().catch(fail);
  $('attached').onclick = () => api('detach').then(refresh).catch(fail);
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file && page === 'home' && !hub.open) attach(window.jarvis.dropped(file)).catch(fail);
  });
  window.jarvis.listen((key, v) => {
    if (key === 'studioPanel') show(v).catch(fail);
    if (key === 'view' && ['done', 'error', 'speaking'].includes(v.phase) && !$('attached').hidden)
      refresh().catch(fail);
    if (key === 'sync' && data?.project && data.project !== v.prefs.project) refresh().catch(fail);
  });
  hub.onchange = async (e) => {
    const k = e.target.dataset.pref;
    if (!k) return;
    try {
      const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      if (labels[k]) await call('permissions', { mode: 'custom', [k]: value });
      else await call('prefs', { [k]: value });
      await show();
      notice('Settings saved.');
    } catch (e) {
      fail(e);
    }
  };
  hub.onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const { tab, op, value } = b.dataset;
    try {
      if (tab) return await show(tab);
      if (!op) return;
      notice('');
      if (op === 'example') {
        hub.close();
        requestText(value);
        return;
      }
      if (op === 'open') {
        await api('open', { id: value });
        hub.close();
        return;
      }
      if (op === 'folder') return await api(op);
      if (op === 'access') await call('permissions', { mode: value });
      if (op === 'remove') {
        if (!confirm('Delete this artifact and all its saved versions?')) return;
        await api(op, { id: value });
      }
      if (op === 'tvSave' || op === 'tvClear') {
        if (op === 'tvSave' && !$('tvKey').value.trim()) throw Error('Enter your key.');
        await call('tavily', op === 'tvSave' ? $('tvKey').value.trim() : '');
      }
      if (op === 'github' || op === 'local') {
        const link = $('repoSkill').value.trim();
        if (op === 'github' && !link) throw Error('Paste a GitHub link.');
        const s = await api('skillPreview', { link: op === 'github' ? link : '' });
        if (!s) return;
        $('reviewSkill').innerHTML =
          '<h3>' +
          safe(s.name) +
          '</h3><p>' +
          safe(s.description) +
          '<br>' +
          safe(s.source) +
          '<br>' +
          safe(s.license) +
          ' · SHA-256 ' +
          safe(s.hash) +
          '</p><pre>' +
          safe(s.instructions) +
          '</pre>' +
          button('Install reviewed instructions', 'skillAdd', s.hash, 'primary');
        return;
      }
      if (op === 'skillAdd') await api(op, { hash: value });
      if (op === 'skillRestore') await api(op, { name: value });
      if (op === 'skillRemove') await api(op, { name: value });
      if (op === 'memo' || op === 'forgetMemo')
        await api('summary', { key: value, value: op === 'memo' ? $('summary-' + value).value : '' });
      if (op === 'forget') {
        if (!confirm('Forget compact summaries and end active chat sessions for this project?')) return;
        await api(op);
      }
      await show();
    } catch (e) {
      fail(e);
    }
  };
})();
