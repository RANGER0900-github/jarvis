'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { _electron: electron } = require('playwright-core');

if (process.env.JARVIS_ELECTRON_TEST === '1')
  test(
    'Main assistant plans requests, exports PDF, handles natural replies in place and recovers after restart',
    { timeout: 210000 },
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
        const observePage = (page) => page.on('pageerror', (e) => errors.push(e.message));
        app.windows().forEach(observePage);
        app.on('window', observePage);
        main.setDefaultTimeout(7000);
        await main.waitForFunction(() => typeof snapshot !== 'undefined' && snapshot?.prefs?.setup);
        await main.waitForSelector('#query');
        assert.equal(
          await main.locator('[data-page=jobs], #jobs, #jobInput, [name=edition], [name=market]').count(),
          0,
        );
        assert.equal(await main.evaluate(async () => (await call('jobs', { op: 'list' })).warning), '');
      }
      const ask = async (text) => {
        await main.fill('#query', text);
        await main.press('#query', 'Enter');
      };
      const jobs = () => main.evaluate(async () => (await call('jobs', { op: 'list' })).jobs);
      const poll = async (match) => {
        for (let i = 0; i < 160; i++) {
          if ((await jobs()).some(match)) return;
          await main.waitForTimeout(60);
        }
        assert.fail(JSON.stringify(await jobs()).slice(0, 1100));
      };
      const state = (text, status) => poll((j) => j.query.includes(text) && j.status === status);
      await start();
      await ask('Build a SIP calculator then export as PDF');
      await state('SIP', 'completed');
      const [j] = await jobs();
      assert.equal(j.status, 'completed', JSON.stringify(j.steps).slice(0, 1100));
      assert.match(fs.readFileSync(j.steps[1].output.detail).subarray(0, 5).toString(), /^%PDF-/);
      await main.waitForSelector('#contextBar [data-action=inspect]');
      await shot('assistant');
      await ask('Find the best price in India then send the link to Robin on Discord');
      await state('best price', 'waiting');
      await main.waitForSelector('#contextBar [data-action=edit]');
      await main.waitForFunction(() =>
        document.querySelector('#sub').textContent.includes('product or model'),
      );
      await shot('followup');
      await ask('wireless headphones');
      await poll((j) => j.steps[0].product === 'wireless headphones');
      await state('best price', 'waiting');
      assert.equal((await jobs()).length, 2);
      await ask('Pause the price task');
      await state('best price', 'paused');
      await ask('Resume');
      await state('best price', 'waiting');
      await main.click('nav [data-page=connect]');
      await main.click('#discordSettings summary');
      await main.waitForSelector('#botForm input');
      await main.click('nav [data-page=settings]');
      assert.equal(await main.inputValue('#jobOptions [name=calls]'), '12');
      await main.click('.integration:has(#jobOptions) summary');
      await main.selectOption('#jobOptions [name=mode]', 'balanced');
      assert.equal(await main.inputValue('#jobOptions [name=mode]'), 'balanced');
      await main.click('#jobOptions button');
      await main.waitForFunction(() => snapshot.prefs.jobMode === 'balanced');
      await app.close();
      app = null;
      await start();
      assert.equal((await jobs()).length, 2);
      await main.waitForSelector('#contextBar [data-action=cancel]');
      await main.click('#contextBar [data-action=cancel]');
      await state('best price', 'cancelled');
      const pill = app.windows().find((p) => p.url().endsWith('overlay.html'));
      assert.equal(
        await pill.evaluate(() => {
          const last = document.querySelector('#pill').dataset.phase;
          render({
            phase: 'working',
            title: 'Opening browser',
            query: 'test',
            progress: { complete: 0, total: 2, jobs: 1, states: ['running', 'queued'] },
          });
          const value = document.querySelector('#pill').dataset.activity;
          render({ phase: last || 'idle', query: '' });
          return value;
        }),
        'executing',
      );
      await ask('create file example.txt containing a test');
      await pill.waitForSelector('#decline', { timeout: 10000 });
      await pill.click('#decline');
      await main.waitForFunction(() => view.text === 'Cancelled.');
      await main.click('nav [data-page=activity]');
      await main.click('#localRequests summary');
      await main.waitForSelector('#archive [data-action=inspect]');
      await main.click('nav [data-page=home]');
      await main.evaluate(() => call('cancel'));
      await main.evaluate(() => call('checkInPreview'));
      await pill.waitForSelector('#invite button');
      await shot('invite');
      await pill.click('#invite button:nth-child(2)');
      await main.waitForFunction(() => view.text?.includes('another time'));
      await ask('set a timer');
      await state('set a timer', 'waiting');
      await main.waitForSelector('#contextBar [data-action=answer]');
      await shot('question');
      await main.click('#contextBar [data-action=answer]');
      await state('set a timer', 'completed');
      await ask('Build a SIP calculator then export it');
      await state('then export it', 'waiting');
      await main.click('#contextBar [data-action=answer]:text-is("PDF")');
      await state('then export it', 'completed');
      await ask('remind me to stretch');
      await state('stretch', 'waiting');
      await main.waitForSelector('.answerForm input[type=date]');
      const tomorrow = new Date(Date.now() + 86400000);
      await main.fill(
        'input[name=date]',
        tomorrow.getFullYear() +
          '-' +
          String(tomorrow.getMonth() + 1).padStart(2, '0') +
          '-' +
          String(tomorrow.getDate()).padStart(2, '0'),
      );
      await main.fill('.answerForm input[name=time]', '14:15');
      await shot('calendar');
      await main.click('.answerForm button');
      await state('stretch', 'completed');
      await ask('set a timer');
      await pill.waitForSelector('#invite button:text-is("15 min")');
      await pill.click('#invite button:text-is("15 min")');
      await poll((j) => j.steps[0].value === '15 minutes' && j.status === 'completed');
      await ask('Add goal test the release');
      await pill.waitForSelector('#approve');
      await pill.click('#approve');
      await main.waitForFunction(() => view.text?.includes('Goal saved'));
      await ask('Show my goals');
      await main.waitForFunction(() => view.text?.includes('test the release'));
      await ask('Check your health');
      await main.waitForFunction(() => view.title === 'System health' && view.detail?.includes('Free space'));
      await main.click('nav [data-page=settings]');
      await main.click('#diagnosticPanel summary');
      await main.waitForSelector('#healthRows .row');
      await main.click('#manners summary');
      await main.selectOption('[data-social=personality]', 'professional');
      await main.waitForFunction(() => snapshot.prefs.personality === 'professional');
      await main.click('nav [data-page=home]');
      await ask('Find me a good laptop');
      await state('good laptop', 'waiting');
      await main.click('label:has-text("Gaming") span');
      await main.fill('.answerForm input[name=budget]', 'INR 80000');
      await shot('brief');
      await main.click('#contextBar [data-action=cancel]');
      await state('good laptop', 'cancelled');
      await ask('Create a visual brief');
      await state('visual brief', 'waiting');
      await main.fill('.answerForm input[name=title]', 'Northern Lights');
      await main.setInputFiles('.answerForm input[type=file]', path.join(root, 'docs', 'preview.jpg'));
      await main.waitForSelector('.thumbnails img');
      await shot('design');
      await main.click('.answerForm button');
      await state('visual brief', 'completed');
      // Drive an independent timer and an artifact chain through the same main input.
      await main.evaluate(() => call('permissions', { mode: 'full' }));
      const multi =
        'Build a SIP calculator then export as PDF meanwhile set a timer for 10 minutes and finally close everything';
      await ask(multi);
      await state(multi, 'completed');
      const finished = (await jobs()).find((job) => job.query === multi);
      assert.deepEqual(
        finished.steps.map((step) => step.deps),
        [[], [0], [], [0, 1, 2]],
      );
      assert.equal(fs.readFileSync(finished.steps[1].output.detail).subarray(0, 5).toString(), '%PDF-');
      await shot('multitasking');
      await app.close();
      app = null;
      await start();
      const restored = (await jobs()).find((job) => job.id === finished.id);
      assert.equal(restored.status, 'completed');
      assert.deepEqual(
        restored.steps.map((s) => s.attempts),
        [1, 1, 1, 1],
      );
      assert.equal(await main.inputValue('#jobOptions [name=autonomy]'), 'on');
      const command = 'Plan a workflow: Calculate 12 + 30 then convert 5 kg to grams';
      await ask(command);
      await state('Calculate 12', 'completed');
      const planned = (await jobs()).find((x) => x.query.includes('Calculate 12'));
      assert.equal(planned.steps[1].output.text, '42');
      assert.match(planned.steps[2].output.text, /5,000 grams/);
      await shot('autonomous');
      assert.deepEqual(errors, []);
    },
  );
