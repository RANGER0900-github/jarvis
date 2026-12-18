'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { _electron: electron } = require('playwright-core');

if (process.env.JARVIS_ELECTRON_TEST === '1')
  test(
    '4.1 interrupted setup, audio samples, permissions and compact panel',
    { timeout: 85000 },
    async (t) => {
      const root = path.resolve(__dirname, '..');
      const profile = fs.mkdtempSync(path.join(root, '.jarvis-test-'));
      const file = path.join(profile, 'preferences.json');
      const errors = [];
      let app, main, pill;
      const shot = async (name, page = main) => {
        if (!process.env.JARVIS_SETUP_SHOTS) return;
        await page.waitForTimeout(610);
        await page.screenshot({ path: path.join(process.env.JARVIS_SETUP_SHOTS, name + '.png') });
      };
      async function launch(background = false) {
        const args = ['--disable-gpu', '--user-data-dir=' + profile, root];
        if (background) args.push('--background');
        if (process.platform === 'linux') args.unshift('--no-sandbox');
        app = await electron.launch({ executablePath: require('electron'), args, timeout: 20000 });
        await app.evaluate(({ app, safeStorage, shell }) => {
          app.setLoginItemSettings = () => {};
          if (process.platform !== 'win32') {
            safeStorage.isEncryptionAvailable = () => true;
            safeStorage.getSelectedStorageBackend = () => 'gnome_libsecret';
            safeStorage.encryptString = (value) => Buffer.from(value);
            safeStorage.decryptString = (blob) => Buffer.from(blob).toString();
          }
          shell.openExternal = async (url) => {
            globalThis.lastLink = url;
          };
          globalThis.fetch = async (url, init) => {
            if (init.headers.Authorization === 'Bearer bad-key') return new Response('', { status: 401 });
            if (url === 'https://generativelanguage.googleapis.com/v1beta/openai/models')
              return Response.json({ data: [{ id: 'models/gemini-3.1-flash-lite' }] });
            if (url === 'https://integrate.api.nvidia.com/v1/models')
              return Response.json({ data: [{ id: 'nvidia/nemotron-3-ultra-550b-a55b' }] });
            if (url === 'http://127.0.0.1:11434/v1/models')
              return Response.json({ data: [{ id: 'gemma3:4b' }] });
            throw Error('No external requests during setup tests.');
          };
        });
        for (let i = 0; i < 100; i++) {
          main = app.windows().find((p) => p.url().endsWith('index.html'));
          pill = app.windows().find((p) => p.url().endsWith('overlay.html'));
          if (main && pill) break;
          await new Promise((r) => setTimeout(r, 100));
        }
        for (const w of app.windows()) {
          w.on('pageerror', (e) => errors.push(e.message));
          w.setDefaultTimeout(9000);
        }
        await main.waitForFunction(() => typeof snapshot !== 'undefined' && !!snapshot);
      }
      t.after(async () => {
        await app?.close();
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 4 });
      });
      await launch();
      await main.waitForSelector('#setupKey');
      await shot('connect');
      await assert.rejects(
        main.evaluate(() => call('prefs', { setup: true })),
        /setup steps/,
      );
      await assert.rejects(
        main.evaluate(() => call('providerLink', 'https://example.com')),
        /No setup link/,
      );
      await main.click('#keyLink');
      assert.equal(await app.evaluate(() => globalThis.lastLink), 'https://aistudio.google.com/apikey');
      await main.fill('#setupKey', 'bad-key');
      await main.click('#advance');
      await main.waitForSelector('#setupStatus.problem');
      assert.match(await main.innerText('#setupStatus'), /401/);
      await main.fill('#setupKey', 'test-gemini-123');
      await main.click('#advance');
      await main.waitForSelector('#setupProvider');
      assert.equal(await main.inputValue('#setupProvider'), 'nvidia');
      await shot('provider');
      await main.fill('#setupKey', 'unconfirmed');
      await app.close();
      app = null;
      const draft = fs.readFileSync(file, 'utf8');
      assert.doesNotMatch(draft, /test-gemini-123|unconfirmed/);
      assert.equal(JSON.parse(draft).setup, false);
      await launch();
      await main.waitForSelector('#setupProvider');
      assert.equal(await main.inputValue('#setupKey'), '');
      assert.equal(await main.evaluate(() => snapshot.microphone), 'off');
      assert.equal(await main.evaluate(() => snapshot.prefs.wizard), undefined);
      await main.selectOption('#setupProvider', 'ollama');
      assert.equal(await main.locator('#setupKey').count(), 0);
      await main.click('#browseModels');
      await main.waitForSelector('select#setupModel');
      assert.equal(await main.inputValue('#setupModel'), 'gemma3:4b');
      await main.click('#advance');
      await main.waitForSelector('#englishSpeaker');
      assert.equal(await main.inputValue('#englishSpeaker'), 'Charon');
      assert.equal(await main.inputValue('#hinglishSpeaker'), 'Charon');
      await shot('voices');
      const decoded = await main.evaluate(async () => {
        const ctx = new OfflineAudioContext(1, 48000, 48000);
        const durations = [];
        for (const [lang, samples] of Object.entries(snapshot.voiceOptions.samples)) {
          for (const name of samples) {
            const bytes = await (await fetch('/assets/' + name + '-' + lang + '.ogg')).arrayBuffer();
            durations.push((await ctx.decodeAudioData(bytes)).duration);
          }
        }
        return durations;
      });
      assert.ok(decoded.length >= 10 && decoded.every((d) => d > 1 && d < 8));
      await main.evaluate(() => {
        window.heard = [];

        const Actual = Audio;
        window.Audio = class extends Actual {
          constructor(url) {
            super(url);
            this.onplaying = () => window.heard.push(url);
          }
        };
      });
      for (const [i, lang] of ['english', 'hinglish'].entries()) {
        await main.selectOption('#' + lang + 'Speaker', i ? 'Puck' : 'Kore');
        await main.click('[data-sample=' + lang + ']');
        await main.waitForFunction((n) => window.heard.length === n, i + 1);
        await main.click('[data-sample=' + lang + ']');
      }
      await main.selectOption('#introLang', 'hinglish');
      await main.click('#advance');
      await main.waitForSelector('#choices');
      await main.uncheck('#choices [data-setting=mic]');
      await main.waitForFunction(async () => !(await call('setup', { op: 'read' })).mic);
      await shot('permissions');
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .find((w) => w.webContents.getURL().endsWith('index.html'))
          .setSize(730, 540),
      );
      await shot('small');
      assert.ok(await main.evaluate(() => $('setup').scrollWidth <= $('setup').clientWidth));
      assert.ok(
        await main.evaluate(() => {
          const body = $('setupBody'),
            submit = $('advance').getBoundingClientRect();
          return (
            body.getBoundingClientRect().bottom <= submit.top &&
            submit.bottom <= innerHeight &&
            (body.scrollHeight <= body.clientHeight || getComputedStyle(body).overflowY === 'auto')
          );
        }),
      );
      await main.locator('#choices [data-setting=miniPanel]').scrollIntoViewIfNeeded();
      await app.close();
      app = null;
      await launch();
      await main.waitForSelector('#choices');
      assert.equal(await main.isChecked('#choices [data-setting=mic]'), false);
      await main.click('#advance');
      await main.waitForSelector('#home:not([hidden])');
      assert.deepEqual(
        await main.evaluate(() => [
          snapshot.prefs.speaker,
          snapshot.prefs.provider,
          snapshot.geminiReady,
          snapshot.prefs.mic,
        ]),
        ['Puck', 'ollama', true, false],
      );
      await main.click('#lang');
      await main.waitForFunction(() => snapshot.prefs.speaker === 'Kore');
      // A hidden Electron renderer can stop producing frames immediately after the click.
      await main.click('#close', { noWaitAfter: true });
      await pill.waitForSelector('[data-phase=compact]');
      await shot('compact', pill);
      const geom = () =>
        app.evaluate(({ BrowserWindow, screen }) => {
          const all = BrowserWindow.getAllWindows();
          const get = (page) => all.find((w) => w.webContents.getURL().endsWith(page + '.html'));
          return {
            main: get('index').isVisible(),
            pill: get('overlay').isVisible(),
            box: get('overlay').getBounds(),
            area: screen.getDisplayMatching(get('index').getBounds()).workArea,
          };
        });
      const { box, area } = await geom();
      assert.equal((await geom()).main, false);
      assert.equal((await geom()).pill, true);
      assert.ok(Math.abs(box.x + box.width / 2 - area.x - area.width / 2) <= 1 && box.y - area.y < 10);
      await app.evaluate(({ powerMonitor }) => powerMonitor.emit('lock-screen'));
      assert.equal((await geom()).pill, false);
      await app.evaluate(({ powerMonitor }) => powerMonitor.emit('unlock-screen'));
      await pill.waitForSelector('[data-phase=compact]');
      await pill.click('#expand', { noWaitAfter: true });
      await main.waitForFunction(() => !document.hidden);
      assert.equal((await geom()).main, true);
      assert.equal((await geom()).pill, false);
      await app.close();
      app = null;
      await launch(true);
      await pill.waitForSelector('[data-phase=compact]');
      assert.equal((await geom()).main, false);
      await pill.click('#stop', { noWaitAfter: true });
      await main.waitForFunction(() => !snapshot.prefs.miniPanel, null, { polling: 100 });
      assert.equal((await geom()).pill, false);
      assert.equal(JSON.parse(fs.readFileSync(file)).wizard, undefined);
      assert.deepEqual(errors, []);
    },
  );
