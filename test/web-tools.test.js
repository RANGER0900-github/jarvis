'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Browser, parseBrowser } = require('../src/browser');
const { plan, execute } = require('../src/router');
const { build, isMulti } = require('../src/planner');
const { listen } = require('../src/tab-bridge');
const path = require('node:path');
const { chromium } = require('playwright-core');
const binary =
  process.env.JARVIS_EXTENSION_TEST === '1'
    ? chromium.executablePath()
    : process.env.JARVIS_TEST_CHROMIUM ||
      (require('node:fs').existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : null);
const fixture = `<title>Directory</title><h1>Applications</h1><label>City<input value="private old value" id="city"></label>
<label>Country<select><option>England</option><option>Canada</option></select></label>
<input type="password" aria-label="Sensitive"><input autocomplete="one-time-code" aria-label="Verify">
<input aria-label="News" type="checkbox"><button aria-expanded="false" onclick="this.setAttribute('aria-expanded','true')">Filters</button>
<button onclick="document.body.append('Updated')">Idle</button><button>Delete</button><button>Next</button><button>Next</button>
<div id="shadow"></div><iframe src="/child"></iframe><iframe src="https://other.example.org/child"></iframe>
<script>document.getElementById('shadow').attachShadow({mode:'open'}).innerHTML='<input aria-label="Colour">'</script>`;
const route = async (r) =>
  r.fulfill({
    contentType: 'text/html',
    body: r.request().url().endsWith('/child') ? '<input aria-label="Department">' : fixture,
  });
test('browser intents take precedence over desktop and preserve literal form input', () => {
  for (const q of [
    'inspect page',
    'Read selected text',
    'Open Edge',
    'Click button Filters',
    'Choose Canada from Country',
    'on shared tab, inspect page',
    'switch to the Gmail tab',
    'City field mein Delhi likho',
    'Pair browser',
  ])
    assert.equal(plan(q, 'gemini').scope, 'browser', q);
  assert.equal(plan('type hello').scope, 'desktop');
  assert.equal(plan('click here').scope, 'desktop');
  assert.equal(plan('on shared tab, click button Filters').action.shared, true);
  assert.equal(isMulti('on shared tab, click button Filters'), false);
  assert.equal(isMulti('Open Chrome'), false);
  assert.equal(build('fill field City with Austin and open Chrome').steps.length, 1);
  assert.equal(parseBrowser('fill field City with St. Louis!').value, 'St. Louis!');
  assert.equal(parseBrowser('fill field City with A\nB').op, 'help');
});
test('loopback pairing rejects normal sites, rotates the code, binds the extension and revokes on disconnect', async (t) => {
  let enabled = true;
  const bridge = await listen({ allowed: () => enabled });
  t.after(bridge.close);
  const [port, token] = bridge.code.split('-'),
    origin = 'chrome-extension://' + 'b'.repeat(32);
  const post = (op, key, from = origin, data = {}) =>
    fetch('http://127.0.0.1:' + port + '/' + op, {
      method: 'POST',
      headers: { Origin: from, Authorization: 'Bearer ' + key },
      body: JSON.stringify(data),
    });
  assert.equal((await post('pair', token, 'https://example.com')).status, 403);
  const { session } = await (await post('pair', token)).json();
  assert.ok(session);
  assert.equal((await post('next', token)).status, 403);
  assert.equal((await post('next', session, origin.replaceAll('b', 'c'))).status, 403);
  const pending = bridge.request({ mode: 'list' });
  const { id, command } = await (await post('next', session)).json();
  assert.equal(command.mode, 'list');
  assert.equal((await post('result', session, origin, { id: 'wrong', result: {} })).status, 409);
  await post('result', session, origin, { id, result: { text: 'ok' } });
  assert.equal((await pending).text, 'ok');
  enabled = false;
  assert.throws(() => bridge.request({ mode: 'list' }));
  assert.equal((await post('next', session)).status, 410);
});
test(
  'managed Chromium inspects, acts, revalidates and verifies real page controls',
  { skip: !binary, timeout: 65000 },
  async (t) => {
    const browser = new Browser({ profileDir: '.', headless: true, executablePath: binary });
    const engine = await chromium.launch({ executablePath: binary, headless: true });
    t.after(() => engine.close());
    const context = (browser.context = await engine.newContext());
    await context.route('**/*', route);
    const p = await context.newPage();
    await p.goto('https://example.org/');
    const settings = { browser: true },
      controller = new AbortController();
    const run = (q, confirm = async () => true) =>
      execute(plan(q), { browser, settings, signal: controller.signal, confirm });
    const list = await run('inspect page');
    assert.match(list.detail, /City/);
    assert.match(list.detail, /Colour/);
    assert.equal(list.detail.match(/Department/g)?.length, 1);
    assert.doesNotMatch(list.detail, /private old value|Sensitive|Verify/);
    await assert.rejects(
      run('fill field City with Denver', async () => false),
      /Cancelled/,
    );
    assert.equal(await p.locator('#city').inputValue(), 'private old value');
    assert.ok((await run('fill control 1 with Tokyo')).verified);
    assert.equal(await p.locator('#city').inputValue(), 'Tokyo');
    assert.ok((await run('choose Canada from Country')).verified);
    assert.equal(await p.locator('select').inputValue(), 'Canada');
    assert.ok((await run('check page checkbox News')).verified);
    assert.ok((await run('check page checkbox News')).verified);
    assert.ok((await run('click button Filters')).verified);
    assert.equal((await run('click button Idle')).verified, false);
    await assert.rejects(run('click button Next'), /Several/);
    await assert.rejects(run('click button Delete'), /sensitive/);
    await assert.rejects(run('fill field Sensitive with hi'), /visible/);
    assert.ok((await run('fill field Colour with blue')).verified);
    assert.ok((await run('fill field Department with Art')).verified);
    const prepared = await browser.prepare(parseBrowser('fill field City with Miami'));
    await p.locator('#city').fill('manual edit');
    await assert.rejects(browser.run(prepared), /changed/);
    await assert.rejects(browser.run(prepared), /expired/);
    await assert.rejects(
      run('fill field City with Miami', async () => {
        settings.browser = false;
        return true;
      }),
      /disabled/,
    );
    settings.browser = true;
    assert.equal(await p.locator('#city').inputValue(), 'manual edit');
    const stale = await browser.prepare(parseBrowser('fill field City with Miami'));
    await p.evaluate(() => {
      const el = document.querySelector('#city');
      el.replaceWith(el.cloneNode());
    });
    await assert.rejects(browser.run(stale), /changed/);
    assert.match((await run('read page outline')).text, /Applications/);
    assert.ok((await run('wait for Applications on this page')).verified);
    assert.ok((await run('duplicate this tab')).verified);
    assert.equal(context.pages().length, 2);
    assert.match((await run('switch to the Directory tab')).text, /Several/);
    assert.ok((await run('close this tab')).verified);
    assert.ok((await run('reopen closed tab')).verified);
    controller.abort();
    await assert.rejects(run('inspect page'), /aborted/);
  },
);
// Stock Chrome now blocks --load-extension. Exercise the unchanged MV3 package
// in Chromium against a private loopback fixture (covered by host_permissions).
test(
  'MV3 popup, worker, selected document, real controls, tab switch and disconnect',
  { skip: process.env.JARVIS_EXTENSION_TEST !== '1', timeout: 45000 },
  async (t) => {
    const folder = path.resolve(__dirname, '../src/companion');
    const ctx = await chromium.launchPersistentContext('', {
      headless: true,
      executablePath: binary,
      ignoreDefaultArgs: ['--disable-extensions'],
      args: ['--disable-extensions-except=' + folder, '--load-extension=' + folder],
    });
    t.after(() => ctx.close());
    const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker', { timeout: 9000 }));
    const app = new Browser({ profileDir: '.' });
    const bridge = (app.web.bridge = await listen({}));
    t.after(() => bridge.close());
    const page = ctx.pages()[0];
    await page.route('**/*', route);
    await page.goto('http://127.0.0.1:30003/site');
    const popup = await ctx.newPage();
    await popup.goto(new URL('popup.html', sw.url()).href);
    await popup.waitForFunction(() => !document.querySelector('button').disabled);
    await page.bringToFront();
    await popup.evaluate((code) => {
      document.querySelector('input').value = code;
      document.querySelector('form').requestSubmit();
    }, bridge.code);
    await popup.waitForFunction(
      () =>
        document.querySelector('button').textContent === 'Stop sharing' ||
        document.querySelector('p').textContent.startsWith('Use a fresh'),
      null,
      { timeout: 6000 },
    );
    assert.ok(bridge.connected, await popup.locator('p').innerText());
    const run = (q) =>
      execute(plan('On shared tab, ' + q), {
        browser: app,
        settings: { browser: true },
        signal: new AbortController().signal,
        confirm: async () => true,
      });
    assert.match((await run('inspect page')).detail, /City/);
    assert.ok((await run('fill field City with Delhi')).verified);
    assert.equal(await page.locator('#city').inputValue(), 'Delhi');
    assert.ok((await run('click button Filters')).verified);
    await popup.bringToFront();
    for (let n = 0; n < 50 && bridge.connected; n++) await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(bridge.connected, false);
    await assert.rejects(run('read page'), /No live/);
  },
);
