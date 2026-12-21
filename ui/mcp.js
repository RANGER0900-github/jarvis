'use strict';
(() => {
  const hub = $('mcpHub'),
    body = $('mcpBody'),
    nav = $('mcpNav'),
    status = $('mcpMsg');
  const api = (op, extra = {}) => call('mcp', { ...extra, op });
  let replacement = null,
    data,
    entries = [],
    selected,
    tab,
    imports = [],
    busy = false,
    term = '',
    next = '',
    filter = '',
    sort = 'Recommended',
    source = 'Featured';
  const b = (action, label, value = '', style = '') =>
    '<button type="button" data-mc="' +
    action +
    '" data-idx="' +
    safe(value) +
    '" class="' +
    style +
    '">' +
    safe(label) +
    '</button>';
  const box = (id, label, yes) =>
    '<label><input type="checkbox" id="mc' +
    id +
    '" ' +
    (yes ? 'checked' : '') +
    '>' +
    safe(label) +
    '</label>';
  const options = (values, current) =>
    values.map((v) => '<option ' + (current === v ? 'selected' : '') + '>' + safe(v) + '</option>').join('');
  const row = (html) => '<div class="mcRow">' + html + '</div>';
  const el = (id) => $('mc' + id);
  const error = (e) => {
    status.textContent = e.message || 'Could not complete this action.';
  };
  const date = (n) => (n ? new Date(n).toLocaleString() : 'Never');
  const key = (x) => x.publisher || x.url || x.recipe;
  function render(name, html) {
    tab = name;
    nav.innerHTML =
      ['Explore', 'Connected', 'Add server', 'Import', 'Runtimes']
        .map((t) => b('tab', t, t, t === name ? 'active' : ''))
        .join('') + b('stop', 'Disconnect all', '', 'warn');
    body.innerHTML = html;
    body.scrollTop = 0;
    status.textContent = data.unreadable
      ? 'Unlock the original Windows account to restore MCP settings.'
      : 'Project · ' + data.project + '   /   Only enabled tools are available to Jarvis.';
  }
  function cards() {
    const query = el('Search').value.trim().toLowerCase();
    const items = entries
      .map((x, i) => ({ x, i }))
      .filter(
        ({ x }) =>
          (!filter || filter === x.category || (filter === 'Favourites' && data.stars.includes(key(x)))) &&
          (source === 'Registry' ||
            [x.name, x.description, x.category].join(' ').toLowerCase().includes(query)),
      );
    if (sort === 'Name') items.sort((a, b) => a.x.name.localeCompare(b.x.name));
    if (sort === 'Recently used') items.sort((a, b) => last(b.x) - last(a.x));
    function last(x) {
      return Math.max(
        0,
        ...data.accounts.filter((a) => x.url && a.address === origin(x.url)).map((a) => a.last || 0),
      );
    }
    el('Cards').innerHTML =
      items
        .map(
          ({ x, i }) =>
            '<article class="mcCard">' +
            row(
              '<span class="mcIcon">' +
                safe(x.name.slice(0, 2).toUpperCase()) +
                '</span><strong>' +
                safe(x.name) +
                '</strong>' +
                b('star', data.stars.includes(key(x)) ? '★' : '☆', i, 'mcStar'),
            ) +
            '<small>' +
            safe(x.category + ' · ' + x.source + (x.version ? ' · ' + x.version : '')) +
            '</small><p>' +
            safe(x.description) +
            '</p>' +
            row(
              '<span class="mcBadge">' +
                safe(
                  x.url && data.accounts.some((a) => a.address === origin(x.url)) ? 'Configured' : x.auth,
                ) +
                '</span>' +
                b('details', 'View', i),
            ) +
            '</article>',
        )
        .join('') || '<p>No matching integrations. Check the Registry or add a personal server.</p>';
  }
  function origin(url) {
    try {
      return new URL(url).origin;
    } catch {
      return '';
    }
  }
  function explore() {
    if (source === 'Featured') entries = data.items;
    const filters = ['', ...new Set(entries.map((x) => x.category)), 'Favourites'];
    if (!filters.includes(filter)) filter = '';
    render(
      'Explore',
      '<h2>Find your next tool</h2><p>Browse featured integrations or search the official MCP Registry. Community listings are supplied by publishers. Service fees may apply.</p>' +
        row(
          ['Featured', 'Registry'].map((t) => b('source', t, t, t === source ? 'active' : '')).join('') +
            '<input id="mcSearch" aria-label="Search servers" placeholder="Search tools and publishers" value="' +
            safe(term) +
            '">' +
            b('search', 'Search') +
            '<select aria-label="Category" id="mcFilter">' +
            options(filters, filter)
              .replace('<option ></option>', '<option value="">All categories</option>')
              .replace('<option selected></option>', '<option value="">All categories</option>') +
            '</select><select id="mcSort" aria-label="Sort">' +
            options(['Recommended', 'Name', 'Recently used'], sort) +
            '</select>',
        ) +
        '<div id="mcCards" class="mcCards"></div>' +
        (source === 'Registry' ? row(b('refresh', 'Refresh') + (next ? b('more', 'Load more') : '')) : ''),
    );
    el('Search').oninput = () => {
      if (source === 'Featured') {
        term = el('Search').value;
        cards();
      }
    };
    el('Search').onkeydown = (e) => {
      if (e.key === 'Enter') navAction('search');
    };
    el('Filter').onchange = (e) => {
      filter = e.target.value;
      cards();
    };
    el('Sort').onchange = (e) => {
      sort = e.target.value;
      cards();
    };
    cards();
  }
  async function search(more = false, refresh = false) {
    term = el('Search')?.value.trim() || term;
    status.textContent = 'Searching the MCP Registry…';
    const page = await api('registry', { term, cursor: more ? next : '', refresh });
    entries = more ? [...entries, ...page.items] : page.items;
    next = page.next;
    source = 'Registry';
    explore();
    if (page.stale) status.textContent = 'Offline · showing cached results.';
  }
  function connected() {
    render(
      'Connected',
      '<h2>Your connections</h2><p>Choose an account to review capabilities. Changes require a new grant when a server alters a tool.</p>' +
        (data.accounts
          .map(
            (a, i) =>
              '<div class="mcBlock">' +
              row(
                '<strong>' +
                  safe(a.name) +
                  '</strong><span class="mcBadge">' +
                  safe(
                    !a.enabled
                      ? 'Disabled'
                      : a.changed
                        ? 'Review changes'
                        : a.error || (a.connected ? 'Connected' : 'On demand'),
                  ) +
                  '</span>' +
                  b('account', 'Manage', i),
              ) +
              '<small>' +
              safe(
                a.address +
                  ' · ' +
                  (a.all ? 'All projects' : a.project) +
                  ' · ' +
                  Object.keys(a.grants).length +
                  ' enabled · ' +
                  (a.ms || 0) +
                  ' ms',
              ) +
              '</small><small>Last successful call · ' +
              safe(date(a.last)) +
              '</small></div>',
          )
          .join('') ||
          '<p>No accounts yet. Add a URL, import a configuration or browse featured servers.</p>') +
        b('tab', 'Add connection', 'Add server', 'primary'),
    );
  }
  function account(a) {
    selected = a;
    render(
      'Connected',
      '<h2>' +
        safe(a.name) +
        '</h2><p>' +
        safe(a.address + ' · ' + a.type + ' · Checked ' + date(a.at)) +
        '</p>' +
        row(
          b('test', 'Reconnect & refresh') +
            b('edit', 'Edit connection') +
            b('remove', 'Remove account', '', 'warn'),
        ) +
        '<div class="mcBlock">' +
        row(
          box('Enabled', 'Enabled', a.enabled) +
            box('All', 'All projects', a.all) +
            box('Parallel', 'Allow two concurrent reads', a.background) +
            box('Share', 'Allow model help preparing arguments', a.share),
        ) +
        '<p>Model help sends your request and argument schema to the selected chat provider. Enable only trusted tools. Classify each action by what it actually does. Full access skips task approval.</p>' +
        b('grants', 'Save access', '', 'primary') +
        '</div><input id="mcTools" placeholder="Filter tools, resources and prompts" aria-label="Filter capabilities">' +
        a.items
          .map(
            (t, i) =>
              '<div class="mcBlock mcTool">' +
              row(
                '<strong>' +
                  safe(t.title) +
                  '</strong><select aria-label="Tool access" id="mcGrant' +
                  i +
                  '">' +
                  options(
                    t.kind === 'tool'
                      ? ['off', 'read', 'create', 'edit', 'delete', 'send', 'files']
                      : ['off', 'read'],
                    a.grants[t.id] || 'off',
                  ) +
                  '</select>' +
                  (a.grants[t.id] ? b('use', 'Run', i) : ''),
              ) +
              '<small>' +
              safe(t.kind + ' · ' + t.name + (t.readOnly ? ' · Publisher suggests read-only' : '')) +
              '</small><p>' +
              safe(t.description) +
              '</p><details><summary>Arguments</summary><code>' +
              safe(JSON.stringify(t.schema, null, 2)) +
              '</code></details></div>',
          )
          .join('') +
        b('grants', 'Save access', '', 'primary'),
    );
    el('Tools').oninput = (e) =>
      body
        .querySelectorAll('.mcTool')
        .forEach((x) => (x.hidden = !x.textContent.toLowerCase().includes(e.target.value.toLowerCase())));
  }
  function setup(x = {}, id = null) {
    replacement = id;

    render(
      'Add server',
      '<h2>Connect a server</h2><p>Credentials are encrypted on this device. Drafts omit credentials. Re-enter secrets when editing. New or replaced connections start with every tool disabled.</p>' +
        '<label>Account name<input id="mcName" maxlength="48" value="' +
        safe(x.name || '') +
        '" placeholder="Work GitHub"></label>' +
        '<label>Transport<select id="mcType">' +
        options(['http', 'sse', 'stdio'], x.type || 'http') +
        '</select></label>' +
        '<div id="mcWeb"><label>Streamable HTTP or legacy SSE endpoint<input id="mcUrl" value="' +
        safe(x.url || '') +
        '" placeholder="https://example.com/mcp"></label>' +
        '<label>Authentication<select id="mcAuth">' +
        options(
          ['None', 'Bearer', 'Headers', 'OAuth'],
          x.oauth || x.auth === 'OAuth'
            ? 'OAuth'
            : x.token || x.auth === 'Bearer token'
              ? 'Bearer'
              : Object.keys(x.headers || {}).length
                ? 'Headers'
                : 'None',
        ) +
        '</select></label>' +
        '<label id="mcBearer">Bearer token<input type="password" id="mcToken" autocomplete="off" value="' +
        safe(x.token || '') +
        '"></label>' +
        '<label id="mcHeaders">Headers as JSON<input type="password" autocomplete="off" id="mcHeader" value="' +
        safe(JSON.stringify(x.headers || {})) +
        '"></label>' +
        '<label id="mcOauth">OAuth client ID · optional with dynamic registration<input id="mcClient" value="' +
        safe(x.clientId || '') +
        '"></label>' +
        box('Local', 'Allow private network or loopback server', x.local) +
        '</div>' +
        '<div id="mcProgram"><p class="warn">Local servers run with your Windows account privileges. Review the executable and every argument before starting.</p><label>Absolute path to executable<input id="mcCmd" value="' +
        safe(x.command || '') +
        '" placeholder="C:\\Program Files\\nodejs\\node.exe"></label><label>Argument list as JSON<textarea id="mcArgs">' +
        safe(JSON.stringify(x.args || [])) +
        '</textarea></label><label>Environment variables as JSON<input id="mcEnv" type="password" autocomplete="off" value="' +
        safe(JSON.stringify(x.env || {})) +
        '"></label></div>' +
        row(
          b('connect', 'Test & connect', '', 'primary') +
            b('draft', 'Save draft') +
            (data.draft ? b('resume', 'Restore draft') + b('discard', 'Discard draft') : ''),
        ),
    );
    const change = () => {
      el('Web').hidden = el('Type').value === 'stdio';
      el('Program').hidden = !el('Web').hidden;
      for (const [id, mode] of [
        ['Bearer', 'Bearer'],
        ['Headers', 'Headers'],
        ['Oauth', 'OAuth'],
      ])
        el(id).hidden = el('Auth').value !== mode;
    };
    el('Type').onchange = el('Auth').onchange = change;
    change();
  }
  function value() {
    const v = (id) => el(id).value.trim(),
      type = v('Type'),
      auth = v('Auth');
    return {
      name: v('Name'),
      type,
      ...(type === 'stdio'
        ? { command: v('Cmd'), args: JSON.parse(v('Args')), env: JSON.parse(v('Env')) }
        : {
            url: v('Url'),
            token: auth === 'Bearer' ? v('Token') : '',
            headers: auth === 'Headers' ? JSON.parse(v('Header')) : {},
            oauth: auth === 'OAuth',
            clientId: v('Client'),
            local: el('Local').checked,
          }),
    };
  }
  function runtimes() {
    render(
      'Runtimes',
      '<h2>Local runtimes</h2><p>Managed versions install side by side. To roll back, connect the earlier version and disable the newer account.</p>' +
        Object.entries(data.runtimes)
          .map(
            ([name, file]) =>
              '<div class="mcBlock">' +
              safe(name) +
              '<small>' +
              safe(file || 'Not detected') +
              '</small></div>',
          )
          .join('') +
        data.managed
          .map(
            (m, i) =>
              '<div class="mcBlock">' +
              row(
                '<strong>' +
                  safe(m.recipe + ' ' + m.version) +
                  '</strong>' +
                  b('managed', 'Configure', i) +
                  b('uninstall', 'Uninstall', i),
              ) +
              '<small>' +
              safe(m.folder) +
              '</small></div>',
          )
          .join(''),
    );
  }
  async function action(op, i) {
    const x = entries[i],
      a = selected;
    if (op === 'tab') {
      if (i === 'Explore') {
        source = 'Featured';
        term = '';
        explore();
      }
      if (i === 'Connected') connected();
      if (i === 'Add server') setup();
      if (i === 'Runtimes') runtimes();
      if (i === 'Import')
        render(
          i,
          '<h2>Import an MCP config</h2><p>Choose a Claude Desktop, Cursor or VS Code JSON file. Each connection must be reviewed separately. No servers start during import.</p><input type="file" id="mcFile" accept=".json">' +
            b('parse', 'Review file') +
            '<div id="mcImports"></div>',
        );
    } else if (op === 'parse') {
      const file = el('File').files[0];
      if (!file || file.size > 250000) throw Error('Choose a JSON file under 250 KB.');
      imports = await api('import', { text: await file.text() });
      el('Imports').innerHTML = imports
        .map(
          (s, k) =>
            '<div class="mcBlock">' +
            row('<strong>' + safe(s.name) + '</strong>' + b('import', 'Review', k)) +
            '</div>',
        )
        .join('');
    } else if (op === 'import') setup(imports[i]);
    else if (op === 'source') {
      source = i;
      term = '';
      el('Search').value = '';
      filter = '';
      if (i === 'Registry') await search();
      else explore();
    } else if (['search', 'refresh', 'more'].includes(op)) {
      if (source === 'Featured') cards();
      else await search(op === 'more', op === 'refresh');
    } else if (op === 'star') {
      data = await api('star', { id: key(x) });
      cards();
    } else if (op === 'details') {
      render(
        'Explore',
        '<h2>' +
          safe(x.name) +
          '</h2><p>' +
          safe(x.description) +
          '</p><div class="mcBlock"><b>' +
          safe(x.publisher || x.source) +
          '</b><p>' +
          safe(x.auth + ' · ' + (x.type || x.runtime) + ' · ' + (x.version || 'Remote service')) +
          '</p><code>' +
          safe(x.url || x.pkg || 'Review the publisher documentation') +
          '</code></div><p>Check the publisher, requested access and service costs. Discovery does not enable any tools.</p>' +
          row(
            b('back', 'Back') +
              (x.recipe
                ? b('install', 'Install ' + x.pkg + ' ' + x.version, i, 'primary')
                : b('configure', 'Configure', i, 'primary')),
          ),
      );
    } else if (op === 'back') explore();
    else if (op === 'configure') setup({ ...x, name: x.name.replace(/[^\w .-]/g, ' ').slice(0, 48) });
    else if (op === 'draft' || op === 'discard') {
      await api('draft', { value: op === 'draft' ? value() : null });
      data = await api('state');
      setup(op === 'draft' ? value() : {});
    } else if (op === 'resume') setup((await api('resume')) || {});
    else if (op === 'connect') {
      const spec = value();
      if (
        spec.type === 'stdio' &&
        !confirm('Run this local program?\n' + spec.command + '\n' + JSON.stringify(spec.args))
      )
        return;
      status.textContent = 'Checking connection and discovering capabilities…';
      data = await api(replacement ? 'replace' : 'connect', { ...spec, id: replacement });
      account(replacement ? data.accounts.find((a) => a.id === replacement) : data.accounts[0]);
    } else if (op === 'account') account(data.accounts[i]);
    else if (op === 'edit') setup(await api('edit', { id: a.id }), a.id);
    else if (op === 'grants') {
      const grants = {};
      a.items.forEach((t, k) => (grants[t.id] = el('Grant' + k).value));
      data = await api('update', {
        id: a.id,
        grants,
        enabled: el('Enabled').checked,
        share: el('Share').checked,
        background: el('Parallel').checked,
        all: el('All').checked,
      });
      account(data.accounts.find((x) => x.id === a.id));
      status.textContent = 'Access saved. Return to the assistant or use Run.';
    } else if (op === 'test') {
      data = await api('test', { id: a.id });
      account(data.accounts.find((x) => x.id === a.id));
    } else if (op === 'use') {
      const t = a.items[i];
      render(
        'Connected',
        '<h2>' +
          safe(t.title) +
          '</h2><p>' +
          safe(t.description) +
          '</p><code>' +
          safe(JSON.stringify(t.schema, null, 2)) +
          '</code><label>Arguments as JSON<textarea id="mcInput">' +
          safe(
            JSON.stringify(
              Object.fromEntries(Object.keys(t.schema.properties || {}).map((k) => [k, ''])),
              null,
              2,
            ),
          ) +
          '</textarea></label>' +
          row(b('return', 'Back') + b('run', 'Run in Jarvis', i, 'primary')),
      );
    } else if (op === 'return') account(a);
    else if (op === 'run') {
      await api('run', { id: a.id, item: a.items[i].id, args: JSON.parse(el('Input').value) });
      hub.close();
      go('home');
    } else if (op === 'stop' || op === 'remove') {
      if (
        confirm(
          op === 'stop'
            ? 'Disable all MCP accounts and cancel MCP calls?'
            : 'Remove this account and its stored credentials?',
        )
      ) {
        data = await api(op, { id: a?.id });
        connected();
      }
    } else if (op === 'install') {
      if (
        !confirm(
          'Install ' + x.pkg + ' ' + x.version + ' using ' + x.runtime + '? Dependencies will be downloaded.',
        )
      )
        return;
      status.textContent = 'Installing managed package…';
      data = await api(op, { id: x.recipe });
      runtimes();
    } else if (op === 'uninstall') {
      if (confirm('Remove this managed installation?')) {
        data = await api(op, { id: data.managed[i].folder });
        runtimes();
      }
    } else if (op === 'managed') {
      const m = data.managed[i];
      setup({
        ...m,
        type: 'stdio',
        name: m.recipe,
        args: m.recipe === 'files' ? [...m.args, 'Choose an absolute folder path'] : m.args,
      });
    }
  }
  async function navAction(op, i) {
    if (busy && op !== 'stop') return;
    busy = true;
    try {
      await action(op, i);
    } catch (e) {
      error(e instanceof SyntaxError ? Error('Check the JSON format.') : e);
    } finally {
      busy = false;
    }
  }
  hub.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mc]');
    if (btn) void navAction(btn.dataset.mc, btn.dataset.idx);
  });
  $('mcpClose').onclick = () => hub.close();
  hub.addEventListener('close', () => {
    body.replaceChildren();
    imports = [];
    selected = null;
  });
  async function show() {
    if (!hub.open) hub.showModal();
    try {
      data = await api('state');
      term = '';
      source = 'Featured';
      filter = '';
      explore();
    } catch (e) {
      error(e);
    }
  }
  $('exploreMcp').onclick = show;
  window.jarvis.listen((k) => {
    if (k === 'exploreMcp') void show();
  });
})();
