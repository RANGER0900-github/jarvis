'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { _electron: electron } = require('playwright-core');

if (process.env.JARVIS_ELECTRON_TEST === '1')
  test(
    'Task Center runs and saves workflows, exports a PDF, handles incomplete shopping and restarts',
    { timeout: 75000 },
    async (t) => {
      const root = path.resolve(__dirname, '..'),
        profile = fs.mkdtempSync(path.join(root, '.jarvis-test-'));
      const errors = [];
      let app, main;
      const shot = async (name) => {
        if (process.env.JARVIS_JOB_SHOTS) await main.waitForTimeout(470);
        if (process.env.JARVIS_JOB_SHOTS)
          await main.screenshot({ path: path.join(process.env.JARVIS_JOB_SHOTS, name + '.png') });
      };
      fs.writeFileSync(
        path.join(profile, 'preferences.json'),
        JSON.stringify({
          setup: true,
          setupVersion: 41,
          provider: 'offline',
          profiles: {},
          mic: false,
          speaks: false,
        }),
      );
      t.after(async () => {
        await app?.close();
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
      });
      async function start() {
        const args = ['--disable-gpu', '--user-data-dir=' + profile, root];
        if (process.platform === 'linux') args.unshift('--no-sandbox');
        app = await electron.launch({ executablePath: require('electron'), args, timeout: 20000 });
        await app.evaluate(({ safeStorage }) => {
          if (process.platform !== 'win32') {
            safeStorage.isEncryptionAvailable = () => true;
            safeStorage.getSelectedStorageBackend = () => 'gnome_libsecret';
            safeStorage.encryptString = (value) => Buffer.from(value);
            safeStorage.decryptString = (blob) => Buffer.from(blob).toString();
          }
          globalThis.fetch = async () => {
            throw Error('No external requests in test');
          };
        });
        for (let i = 0; i < 100; i++) {
          main = app.windows().find((p) => p.url().endsWith('index.html'));
          if (main) break;
          await new Promise((r) => setTimeout(r, 100));
        }
        main.on('pageerror', (e) => errors.push(e.message));
        main.setDefaultTimeout(7000);
        await main.waitForFunction(() => typeof snapshot !== 'undefined' && snapshot?.prefs?.setup);
        await main.click('nav [data-page=jobs]');
        await main.waitForSelector('#jobInput');
        assert.equal(await main.evaluate(async () => (await call('jobs', { op: 'list' })).warning), '');
      }
      await start();
      await main.click('#jobPreferences');
      await main.selectOption('#jobOptions [name=mode]', 'balanced');
      await main.click('#jobOptions button');
      await main.waitForFunction(() => snapshot.prefs.jobMode === 'balanced');
      await shot('config');
      await main.click('#jobDismiss');
      await main.fill('#jobInput', 'Build a SIP calculator then export as PDF');
      await main.click('#runFlow');
      await main.waitForFunction(() => document.querySelector('.jobBadge:is(.completed,.waiting,.failed)'));
      const jobs = () => main.evaluate(async () => (await call('jobs', { op: 'list' })).jobs);
      const [j] = await jobs();
      assert.equal(j.status, 'completed', JSON.stringify(j.steps));
      assert.match(fs.readFileSync(j.steps[1].output.detail).subarray(0, 5).toString(), /^%PDF-/);
      await main.fill('#jobInput', 'Set a timer for 15 minutes then play Yellow on YouTube');
      await main.click('#saveFlow');
      await main.waitForSelector('.jobBadge.paused');
      await main.click('nav [data-page=home]');
      await main.fill(
        '#query',
        'Research the best PS5 price, then send the link to Rick Johnson on Discord, then close everything',
      );
      await main.press('#query', 'Enter');
      await main.click('nav [data-page=jobs]');
      await main.waitForSelector('.jobBadge.waiting');
      assert.match(await main.innerText('#jobList'), /shopping country/);
      await shot('tasks');
      await main.evaluate(() => call('request', 'pause the PS5 task'));
      await main.waitForFunction(
        async () =>
          (await call('jobs', { op: 'list' })).jobs.find((j) => j.query.includes('PS5')).status === 'paused',
      );
      await main.evaluate(() => call('request', 'resume the PS5 task'));
      await main.waitForSelector('.jobBadge.waiting');
      assert.equal((await jobs()).length, 3);
      await app.close();
      app = null;
      await start();
      await main.waitForSelector('.jobBadge.completed');
      assert.equal((await jobs()).length, 3);
      await main.click('#stopAll');
      await main.waitForSelector('.jobBadge.cancelled');
      assert.equal((await jobs()).filter((j) => j.saved && j.status === 'paused').length, 1);
      await main.fill('#jobInput', 'create file example.txt containing a test');
      await main.click('#runFlow');
      const pill = app.windows().find((p) => p.url().endsWith('overlay.html'));
      await pill.waitForSelector('#decline', { timeout: 10000 });
      await pill.click('#decline');
      await main.waitForSelector('.jobBadge.failed');
      assert.equal((await jobs()).find((j) => j.query.includes('example.txt')).steps[0].committed, undefined);
      assert.deepEqual(errors, []);
    },
  );
