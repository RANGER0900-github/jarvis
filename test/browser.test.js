'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Browser, parseBrowser } = require('../src/browser');

test('spoken music requests distinguish search from playback', () => {
  for (const text of [
    'Jarvis, play Yellow by Coldplay on YouTube!',
    'could you please play the song Yellow by Coldplay on you tube',
    'on YouTube play Yellow by Coldplay',
    'YouTube play Yellow by Coldplay',
    'open YouTube and play Yellow by Coldplay',
    'play Yellow by Coldplay',
  ]) {
    const action = parseBrowser(text);
    assert.equal(action.kind, 'youtube', text);
    assert.equal(action.query, 'Yellow by Coldplay', text);
    assert.deepEqual(JSON.parse(JSON.stringify(action)), action);
  }
  const action = parseBrowser('Search YouTube for science videos');
  assert.equal(action.kind, 'search');
  assert.equal(action.engine, 'youtube');
  assert.equal(action.query, 'science videos');
});

test('controls support number words, tabs, captions and confirmation', () => {
  assert.equal(parseBrowser('skip ahead thirty five seconds').seconds, 35);
  assert.equal(parseBrowser('rewind two minutes').seconds, -120);
  assert.equal(parseBrowser('set video volume to twenty-five percent').percent, 25);
  assert.equal(parseBrowser('set video volume to 101%'), null);
  assert.equal(parseBrowser('turn on captions').enabled, true);
  assert.equal(parseBrowser('youtube subtitles off').enabled, false);
  assert.equal(parseBrowser('switch to tab three').index, 3);
  assert.equal(parseBrowser('switch to the Wikipedia tab').name, 'wikipedia');
  assert.equal(parseBrowser('Play the second YouTube result').index, 2);
  assert.equal(parseBrowser('Play result number three').index, 3);
  assert.equal(parseBrowser('Open link number two').index, 2);
  assert.equal(parseBrowser('Follow link called About Us').label, 'about us');
  assert.ok(parseBrowser('close the current tab').confirm);
  for (const text of ['read this page', 'read the article aloud', 'read me the webpage']) {
    assert.equal(parseBrowser(text).op, 'read');
  }
});

test('routing rejects unsafe addresses and leaves other commands to the desktop', () => {
  for (const text of [
    'open settings',
    'take a screenshot',
    'type my name',
    'set a timer',
    'open javascript:alert(1)',
    'go to file:///C:/Windows',
    'open C:\\Users',
    'open chrome://settings',
    'open data:text/html,hello',
    'open about:blank',
    'go to http://127.0.0.1',
    'open localhost',
    'open http://[::1]',
    'open https://google.com@example.org',
    'open example.com:8080',
    'open evil.com\\@second.com',
    'open 0x7f000001',
    'open example.local',
    'open https://example.com/\nscript',
    'open example.com && calc',
    '',
    null,
  ])
    assert.equal(parseBrowser(text), null, text);
  assert.equal(parseBrowser('go to Example dot com').url, 'https://example.com/');
  assert.equal(
    parseBrowser('open github.com/Owner/Project in a new tab').url,
    'https://github.com/Owner/Project',
  );
  assert.equal(parseBrowser('Open You Tube').url, 'https://www.youtube.com/');
});

test('search engine routing keeps the words and encodes map destinations', () => {
  for (const [text, engine] of [
    ['look up Saturn', 'google'],
    ['search for Saturn on Wikipedia', 'wikipedia'],
    ['search images of Saturn', 'images'],
    ['search for Saturn on Google Maps', 'maps'],
    ['Search GitHub for Saturn', 'github'],
    ['search for Saturn on Duck Duck Go', 'duckduckgo'],
  ]) {
    const action = parseBrowser(text);
    assert.equal(action.engine, engine, text);
    assert.equal(action.query, 'Saturn', text);
  }
  const route = new URL(parseBrowser('directions to A & B').url);
  assert.equal(route.searchParams.get('destination'), 'A & B');
});

// The fixture uses real video element playback with a generated silent audio
// stream. No request for a public website leaves the intercepted browser.
function silence() {
  const size = 8000 * 15;
  const wav = Buffer.alloc(size + 44, 128);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(size + 36, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(size, 40);
  return 'data:audio/wav;base64,' + wav.toString('base64');
}

const executablePath = [
  process.env.JARVIS_TEST_CHROMIUM,
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
  ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA]
    .filter(Boolean)
    .flatMap((root) =>
      ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe'].map((s) =>
        path.join(root, s),
      ),
    ),
].find((file) => file && fs.existsSync(file));

test(
  'managed browser with local fixtures',
  { skip: !executablePath && 'Set JARVIS_TEST_CHROMIUM to run the integration tests.' },
  async (t) => {
    const profileDir = fs.mkdtempSync(path.resolve(__dirname, '..', '.test-browser-'));
    const browser = new Browser({ profileDir, executablePath, headless: true });
    t.after(async () => {
      await browser.dispose();
      fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 4 });
    });
    const run = (text) => browser.run(parseBrowser(text));
    assert.match((await run('close this tab')).text, /no Jarvis browser tab/);
    const context = await browser.start();
    const requests = [];
    const abort = new AbortController();
    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (route.request().resourceType() !== 'document') return route.abort();
      requests.push(url);
      let body =
        '<title>Fixture ' +
        url.hostname +
        '</title><main style="height:5000px">Read this article: ' +
        url.hostname +
        '</main>';
      if (url.pathname === '/links') {
        body =
          '<a href="javascript:alert(1)">Unsafe</a><a href="http://localhost/">Local</a><a href="/about">About</a><a href="/help">Help</a>';
      }
      if (url.pathname === '/results') {
        const query = url.searchParams.get('search_query');
        if (query === 'cancelled request') abort.abort();
        body =
          '<ytd-ad-slot-renderer><ytd-video-renderer><a id="video-title" href="/watch?v=SPONSORED01">Ad</a></ytd-video-renderer></ytd-ad-slot-renderer>' +
          '<ytd-video-renderer><a id="video-title" title="Example Track" href="/watch?v=GOODTRACK01&amp;list=example">Track</a><a href="/watch?v=GOODTRACK01">Cover</a></ytd-video-renderer>' +
          '<ytd-video-renderer><a id="video-title" title="Other Track" href="/watch?v=GOODTRACK02">Track 2</a></ytd-video-renderer>';
        if (query === 'consent') body = '<div id="consent-bump">Choose cookies</div>' + body;
        if (query === 'unsafe')
          body =
            '<ytd-video-renderer><a id="video-title" href="https://example.org/watch?v=GOODTRACK01">Unexpected</a></ytd-video-renderer>';
      }
      if (url.pathname === '/watch') {
        body =
          '<title>Track</title><div id="movie_player"><video controls src="' +
          silence() +
          '"></video>' +
          '<button class="ytp-subtitles-button" aria-pressed="false" onclick="this.setAttribute(\'aria-pressed\',this.getAttribute(\'aria-pressed\')!==\'true\')">CC</button></div>';
      }
      return route.fulfill({ contentType: 'text/html', body });
    });

    await t.test(
      'navigation, visible tab selection, reading, scrolling, history and tab closing',
      async () => {
        await run('open example.com');
        const first = context.pages()[0];
        const reading = await run('read the page');
        assert.equal(reading.extract, 'Read this article: example.com');
        assert.match((await run('find article on this page')).text, /highlighted/);
        await run('scroll page down');
        await first.waitForFunction(() => window.scrollY > 0);
        await first.goto('https://example.org');
        assert.match((await run('go back')).text, /Moved back/);
        assert.equal(first.url(), 'https://example.com/');
        await run('go forward');
        assert.equal(first.url(), 'https://example.org/');
        await run('open Wikipedia');
        assert.equal(context.pages().length, 2);
        assert.match((await run('previous tab')).detail, /example.org/);
        assert.match((await run('read this page')).text, /example.org/);
        await context.pages()[1].bringToFront();
        assert.match((await run('read this page')).text, /wikipedia/);
        const close = await browser.prepare(parseBrowser('close this tab'));
        assert.match(close.confirm, /wikipedia/);
        await first.bringToFront();
        assert.match((await browser.run(close)).text, /changed/);
        assert.equal(context.pages().length, 2);
        await context.pages()[1].bringToFront();
        await browser.run(await browser.prepare(parseBrowser('close this tab')));
        assert.equal(context.pages().length, 1);
        assert.equal(first.isClosed(), false);
      },
    );

    await t.test('search phrases stay query parameters', async () => {
      await run('search for Red & Blue #1 on YouTube');
      assert.equal(requests.at(-1).searchParams.get('search_query'), 'Red & Blue #1');
      assert.equal(requests.at(-1).pathname, '/results');
    });

    await t.test('offers only web links and opens the exact approved address once', async () => {
      await run('open example.com/links');
      assert.equal((await run('list links')).detail, '1. About\n2. Help');
      const original = await browser.currentTab(context.pages());
      await original.evaluate(() =>
        document.body.insertAdjacentHTML(
          'afterbegin',
          '<a href="/promo">Sponsored</a><input aria-label="City" value="Delhi" required><input type="password" aria-label="Secret"><input autocomplete="one-time-code" value="123"><button aria-label="Filter"></button><table><tr><td>Price</td><td>65000</td></tr></table>',
        ),
      );
      assert.match((await run('list controls')).detail, /Filter/);
      assert.deepEqual((await run('list form fields')).rows, [['text', 'City', 'required']]);
      assert.deepEqual((await run('read tables')).rows, [['Price', '65000']]);
      const follow = await browser.prepare(parseBrowser('open the second link'));
      assert.equal(follow.preview, 'Help\nhttps://example.com/help');
      const source = await browser.currentTab(context.pages());
      await source
        .locator('a')
        .last()
        .evaluate((a) => (a.href = '/changed'));
      assert.match((await browser.run(follow)).text, /Opened/);
      assert.equal(requests.at(-1).href, 'https://example.com/help');
      assert.match((await browser.run(follow)).text, /changed/);
    });

    await t.test('playback skips ad links and controls the real media clock', async () => {
      const result = await run('Jarvis, play Example Track on YouTube');
      assert.match(result.text, /Playing Example Track/);
      assert.equal(requests.at(-1).searchParams.get('v'), 'GOODTRACK01');
      const watch = context.pages().find((p) => p.url().includes('/watch?'));
      const video = watch.locator('video');
      assert.equal(await video.evaluate((v) => v.paused), false);
      await run('pause YouTube');
      assert.equal(await video.evaluate((v) => v.paused), true);
      await run('set video volume to forty percent');
      assert.equal(await video.evaluate((v) => v.volume), 0.4);
      await run('skip ahead three seconds');
      assert.ok((await video.evaluate((v) => v.currentTime)) >= 3);
      await run('mute YouTube');
      assert.equal(await video.evaluate((v) => v.muted), true);
      assert.match((await run('turn captions on')).text, /Captions on/);
      assert.match((await run('resume YouTube')).text, /resumed/);
      const searches = requests.filter((r) => r.pathname === '/results').length;
      assert.match((await run('play the second result')).text, /Playing Other Track/);
      assert.equal(requests.filter((r) => r.pathname === '/results').length, searches);
      const scheduled = await browser.run({ kind: 'youtube', op: 'schedule', duration: 1100 });
      assert.equal(scheduled.verified, true);
      await watch.waitForFunction(() => document.querySelector('video').paused, null, { timeout: 3300 });
      await run('resume YouTube');
      await browser.run({ kind: 'youtube', op: 'schedule', duration: 1100 });
      await watch.evaluate(() => history.replaceState(null, '', '/watch?v=CHANGED0001'));
      await watch.waitForTimeout(1350);
      assert.equal(await video.evaluate((v) => v.paused), false);
      assert.match((await run('play the second result')).text, /changed/);
      assert.equal(requests.at(-1).searchParams.get('v'), 'GOODTRACK02');
    });

    await t.test('consent and unexpected result hosts stay manual', async () => {
      assert.match((await run('play consent on YouTube')).text, /consent/);
      assert.equal(requests.at(-1).pathname, '/results');
      assert.match((await run('play unsafe on YouTube')).text, /Choose a video/);
      assert.equal(requests.at(-1).pathname, '/results');
    });

    await t.test('cancellation during navigation prevents selecting a result', async () => {
      await assert.rejects(browser.run(parseBrowser('play cancelled request on YouTube'), abort.signal), {
        name: 'AbortError',
      });
      assert.equal(requests.at(-1).pathname, '/results');
    });
  },
);
