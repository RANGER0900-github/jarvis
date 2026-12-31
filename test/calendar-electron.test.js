'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { _electron: electron } = require('playwright-core');

if (process.env.JARVIS_ELECTRON_TEST === '1')
  test('Calendar and linked artifact pack survive restart', { timeout: 210000 }, async (t) => {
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
        access: 'full',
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
    await start();
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()
        .find((x) => x.webContents.getURL().endsWith('index.html'))
        .setSize(1250, 820),
    );
    if (process.env.JARVIS_CALENDAR_BENCH === '1') {
      console.log(
        await main.evaluate(async () => {
          const call = async (arg) => window.jarvis.call('calendar', arg);
          const events = [];
          for (let i = 0; i < 100; i++)
            events.push({
              day: new Date().getFullYear() - 1 + '-01-0' + ((i % 7) + 1),
              title: 'Workshop ' + i,
              zone: 'America/New_York',
              time: String(8 + (i % 10)).padStart(2, '0') + ':00',
              repeat: 'weekly',
              alerts: [],
            });
          await call({ op: 'importRows', rows: events });
          const wait = () => new Promise((r) => requestAnimationFrame(r));
          const before = performance.now();
          document.querySelector('#openCalendar').click();
          while (!document.querySelector('.calCell .calEvent')) {
            if (performance.now() - before > 12000) throw Error('Calendar did not open.');
            await wait();
          }
          const cold = performance.now() - before;
          let times = [];
          for (let i = 0; i < 20; i++) {
            const heading = document.querySelector('#calHeading').textContent;
            const start = performance.now();
            document.querySelector('[data-act=next]').click();
            while (document.querySelector('#calHeading').textContent === heading) {
              if (performance.now() - start > 6000) throw Error('Month navigation stalled.');
              await wait();
            }
            times.push(Math.round(performance.now() - start));
          }
          const ordered = times.slice().sort((a, b) => a - b);
          return { cold, times, p95: ordered[18] };
        }),
      );
      assert.deepEqual(errors, []);
      return;
    }
    await ask('3rd January ko meri 10K marathon hai');
    try {
      await main.waitForSelector('#eventForm');
    } catch (e) {
      console.log(await main.locator('body').innerText(), errors);
      throw e;
    }
    const date = await main.inputValue('#eventForm [name=day]');
    assert.match(date, /-01-03$/);
    await main.fill('#eventForm [name=time]', '06:00');
    await main.fill('#eventForm [name=category]', 'Fitness');
    await main.fill('#eventForm [name=location]', 'Riverfront Park');
    await main.fill('#eventForm [name=links]', 'https://example.org/race');
    await main.fill('#nextCheck', 'Collect race bib');
    await main.click('[data-act=check]');
    await main.click('.calActions [data-act=save]');
    await main.waitForSelector('#eventForm', { state: 'hidden' });
    await main.evaluate(async (date) => {
      for (const [n, title, time, category] of [
        [1, 'New Year brunch', '11:00', 'Personal'],
        [5, 'Design review', '14:30', 'Work'],
        [6, 'Recovery run', '07:00', 'Fitness'],
        [9, 'Goa weekend', '', 'Travel'],
        [12, 'Study group', '17:00', 'Study'],
        [16, 'Team sync', '10:00', 'Work'],
        [20, 'Trail run', '06:30', 'Fitness'],
        [22, 'Dinner', '19:30', 'Personal'],
        [28, 'Book club', '18:00', 'Study'],
      ]) {
        await window.jarvis.call('calendar', {
          op: 'save',
          event: { day: date.slice(0, 8) + String(n).padStart(2, '0'), title, time, category },
        });
      }
    }, date);
    await main.click('[data-act=next]');
    await main.waitForTimeout(200);
    await main.click('[data-act=prev]');
    await main.waitForSelector('.calCell .calEvent:text("Design review")');
    await main.click('.calCell .calEvent:text("marathon")');
    await shot('calendar-event');
    await main.click('[data-act=back]');
    await shot('calendar-month');
    await main.click('.calCell .calEvent:text("marathon")');
    await main.click('[data-act=kit]');
    await main.waitForSelector('#calDocs [data-act=doc]');
    const studio = app.windows().find((w) => w.url().endsWith('artifact.html'));
    await studio.waitForSelector('#splitDoc');
    await studio.click('#linked');
    await studio.fill('[data-field=location]', 'Finish line');
    await studio.check('[data-select=location]');
    await studio.click('#applyLink');
    await studio.waitForSelector('#eventChanges', { state: 'hidden', timeout: 5000 });
    await studio.click('#linked');
    assert.equal(await studio.inputValue('[data-field=location]'), 'Finish line');
    await studio.click('#undoLink');
    await studio.waitForSelector('#eventChanges', { state: 'hidden', timeout: 5000 });
    assert.equal(await studio.locator('[data-doc]').count(), 3);
    await studio.selectOption('#splitDoc', { index: 1 });
    await studio.waitForSelector('#otherDoc h2');
    if (process.env.JARVIS_JOB_SHOTS)
      await studio.screenshot({ path: path.join(process.env.JARVIS_JOB_SHOTS, 'collection.png') });
    await studio.fill('#otherDoc textarea', 'Keep my preparation notes');
    await studio.click('#otherDoc [data-save]');
    await studio.waitForSelector('#otherDoc small:text("Saved")', { timeout: 6000 });
    await studio.click('[data-cmd=compose]');
    await studio.fill('#paper .composer input:first-of-type >> nth=2', 'Custom milestone');
    await studio.click('#paper [data-save]');
    await studio.waitForSelector('#paper small:text("Saved")', { timeout: 6000 });
    await studio.click('[data-doc]:first-child');
    await app.close();
    await start();
    await main.click('#openCalendar');
    await main.fill('#calSearch', 'marathon');
    await main.waitForSelector('.calLine .calEvent:has-text("marathon")');
    await main.click('.calLine .calEvent:has-text("marathon")');
    await main.waitForSelector('#calDocs [data-act=doc]');
    assert.equal(await main.locator('#calDocs [data-act=doc]').count(), 3);
    assert.deepEqual(errors, []);
  });
