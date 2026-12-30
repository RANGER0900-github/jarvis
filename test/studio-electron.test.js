'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { _electron: electron } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
if (process.env.JARVIS_ELECTRON_TEST === '1')
  test(
    'Studio · calculator, exports, isolation, media, access and project continuity',
    { timeout: 120000 },
    async (t) => {
      const profile = fs.mkdtempSync(path.join(root, '.jarvis-test-'));
      const shots = process.env.JARVIS_STUDIO_SHOTS;
      const shot = async (w, file) => {
        if (shots) {
          await w.waitForTimeout(660);
          await w.screenshot({ path: path.join(shots, file + '.png') });
        }
      };
      const errors = [];
      let app, main;
      const args = ['--disable-gpu', '--user-data-dir=' + profile, root];
      if (process.platform === 'linux') args.unshift('--no-sandbox');
      async function start() {
        app = await electron.launch({ executablePath: require('electron'), args, timeout: 22000 });
        await app.evaluate(({ safeStorage }) => {
          if (process.platform !== 'win32') {
            safeStorage.isEncryptionAvailable = () => true;
            safeStorage.getSelectedStorageBackend = () => 'gnome_libsecret';
            safeStorage.encryptString = (v) => Buffer.from(v);
            safeStorage.decryptString = (v) => Buffer.from(v).toString();
          }
        });
        app.on('window', (w) => {
          w.on('pageerror', (e) => errors.push(e.message));
          w.on('console', (m) => {
            if (m.type() === 'error') console.log('renderer', m.text().slice(0, 180));
          });
        });
        // The window event may fire while its URL is still about:blank.
        await app.firstWindow();
        main = undefined;
        for (let i = 0; i < 200 && !main; i++) {
          main = app.windows().find((p) => p.url().endsWith('index.html'));
          if (!main) await new Promise((resolve) => setTimeout(resolve, 75));
        }
        assert.ok(main, 'Dashboard did not load');
        main.setDefaultTimeout(6500);
        await main.waitForFunction(() => !!snapshot);
      }
      t.after(async () => {
        await app?.close();
        fs.rmSync(profile, { recursive: true, force: true });
      });
      // An existing user who disconnected cloud services after onboarding.
      fs.writeFileSync(
        path.join(profile, 'preferences.json'),
        JSON.stringify({
          setup: true,
          setupVersion: 41,
          profiles: {},
          provider: 'offline',
          speaks: false,
          mic: false,
          browser: false,
          desktop: false,
        }),
      );
      await start();
      await main.click('#permissions');
      await main.click('[data-op=access][data-value=full]');
      await main.waitForFunction(
        () =>
          snapshot.prefs.access === 'full' &&
          snapshot.prefs.browser &&
          snapshot.prefs.desktop &&
          !snapshot.prefs.mic,
      );
      await shot(main, 'access');
      await main.click('#dismiss');
      await shot(main, 'home');
      const ask = async (q) => {
        await main.evaluate(async (q) => {
          await call('request', q);
        }, q);
        let result;
        for (let i = 0; i < 75; i++) {
          await new Promise((r) => setTimeout(r, 200));
          result = await main.evaluate(() => snapshot.history[0]);
          if (result?.query === q) break;
          if (i === 8) console.log('waiting', result, errors);
        }
        assert.equal(result?.query, q);
        console.log(q, result.text.slice(0, 100));
        assert(!result.failed, result.text);
        return result;
      };
      await ask('Build a SIP calculator');
      const w = app.windows().find((p) => p.url().endsWith('artifact.html'));
      assert(w);
      w.setDefaultTimeout(6000);
      await w.waitForSelector('#estimate');
      await shot(w, 'sip');
      assert.equal(await w.inputValue('#monthly'), '5000');
      await w.fill('#monthly', '7000');
      await w.waitForFunction(() => a.version === 2);
      await ask('Monthly investment 10000 kar do, duration 15 years rakho');
      await w.waitForFunction(() => a.params.years === 15 && a.params.monthly === 10000);
      await shot(w, 'edit');
      const exp = path.join(profile, 'Workspace/projects/Default/studio/exports');
      await w.selectOption('#versions', 'compare-2');
      await w.waitForSelector('#comparison[open]');
      assert.match(await w.innerText('#difference'), /7000/);
      await w.click('#comparison button');
      await ask('Export as Excel');
      await ask('Export as PowerPoint');
      await ask('Ab iska PDF bana do');
      await ask('Export as HTML');
      await ask('Export as CSV');
      const artifact = (ext) =>
        path.join(
          exp,
          fs.readdirSync(exp).find((x) => x.endsWith(ext)),
        );
      assert.equal(fs.readFileSync(artifact('.pdf')).subarray(0, 5).toString(), '%PDF-');
      for (const ext of ['.xlsx', '.pptx'])
        assert.equal(fs.readFileSync(artifact(ext)).subarray(0, 2).toString(), 'PK');
      assert.match(fs.readFileSync(artifact('.csv'), 'utf8'), /1800000\.00/);
      assert.match(fs.readFileSync(artifact('.html'), 'utf8'), /calculateSIP/);
      if (shots) {
        fs.copyFileSync(artifact('.pdf'), path.join(shots, 'example.pdf'));
        fs.copyFileSync(artifact('.html'), path.join(shots, 'example.html'));
      }
      await ask('Restore previous version');
      await w.waitForFunction(() => a.params.monthly === 7000);
      await w.click('#code');
      await w.waitForSelector('#source');
      await w.click('#code');
      await Promise.all([
        w.waitForEvent('close'),
        w.click('#close').catch((e) => {
          if (!w.isClosed()) throw e;
        }),
      ]);
      await main.evaluate((file) => call('studio', { op: 'attach', file }), artifact('.pdf'));
      await ask('Read this PDF');
      const w2 = app.windows().find((p) => p.url().endsWith('artifact.html'));
      await w2.waitForFunction(
        () => document.querySelector('#paper').textContent.includes('SIP calculator'),
        null,
        { timeout: 6000 },
      );
      const data = path.join(profile, 'sales.csv');
      fs.writeFileSync(
        data,
        'Month,Sales,Cost\nApr,120,50\nMay,145,80\nJun,168,68\nJul,133,55\nAug,172,78\nSep,185,82',
      );
      await main.evaluate((file) => call('studio', { op: 'attach', file }), data);
      await ask('Make a dashboard');
      await w2.waitForSelector('#dataset');
      await shot(w2, 'table');
      await w2.click('[data-cmd=design]');
      await w2.waitForSelector('#designer[open]');
      await w2.selectOption('#layoutPalette', 'Forest');
      await w2.click('[data-type=Callout]');
      await w2.fill('#blockText', 'Review the forecast');
      await w2.click('#cloneBlock');
      await w2.click('#backEdit');
      await w2.selectOption('#layoutMode', 'Slides');
      await w2.fill('[data-prop=x]', '8');
      await w2.press('[data-prop=x]', 'Tab');
      await shot(w2, 'visual-studio');
      await w2.click('#finishDesign');
      await w2.waitForSelector('#paper .Slides .Callout', { timeout: 7000 });
      assert.equal(await w2.locator('#paper .Callout').count(), 1);
      assert.equal(await w2.innerText('#paper .Callout'), 'Review the forecast');
      await w2.click('[data-cmd=design]');
      assert.equal(await w2.inputValue('#layoutPalette'), 'Forest');
      await w2.click('#finishDesign');
      await app.evaluate(({ safeStorage }) => {
        if (process.platform !== 'win32') {
          safeStorage.isEncryptionAvailable = () => true;
          safeStorage.getSelectedStorageBackend = () => 'gnome_libsecret';
          safeStorage.encryptString = (v) => Buffer.from(v);
          safeStorage.decryptString = (v) => Buffer.from(v).toString();
        }
      });
      await main.evaluate(async () => {
        await call('configure', {
          id: 'gemini',
          base: 'https://generativelanguage.googleapis.com/v1beta/openai',
          model: 'test',
          key: 'fixture',
        });
        await call('configure', { id: 'custom', base: 'http://127.0.0.1:43210/v1', model: 'test' });
      });
      await app.evaluate(() => {
        globalThis.fetch = async (url, opt) => {
          const body = JSON.parse(opt.body);
          return Response.json({
            choices: [
              {
                message: {
                  content: body.messages.at(-1).content?.includes('standalone HTML')
                    ? '<html><body><button id="b" onclick="this.textContent=2">1</button><script>window.hasBridge=!!window.jarvis||!!window.require;fetch("https://example.org").then(()=>document.title="escaped").catch(()=>document.title="contained")</script></body></html>'
                    : '## Two choices\n|Feature|A|B|\n|---|---|---|\n|Cost|1|2|',
                },
              },
            ],
          });
        };
      });
      await ask('Create a mini app for counting');
      await w2.waitForSelector('#guest');
      await w2.waitForTimeout(400);
      const guest = await app.evaluate(async ({ webContents }) => {
        const wc = webContents.getAllWebContents().find((c) => c.getURL().startsWith('data:text/html'));
        return wc.executeJavaScript(
          "document.querySelector('button').click();[document.title,window.hasBridge,document.querySelector('button').textContent]",
        );
      });
      assert.deepEqual(guest, ['contained', false, '2']);
      await ask('Compare two phones');
      await w2.waitForSelector('table');
      await Promise.all([
        w2.waitForEvent('close'),
        w2.click('#close').catch((e) => {
          if (!w2.isClosed()) throw e;
        }),
      ]);
      await main.click('#studio');
      await main.waitForSelector('#artifactList button');
      await shot(main, 'library');
      await main.click('#dismiss');
      await app.close();
      await start();
      assert.equal(await main.evaluate(() => snapshot.prefs.access), 'full');
      await ask('Open previous calculator');
      await main.evaluate(() => call('permissions', { mode: 'ask' }));
      await main.waitForFunction(
        () => snapshot.prefs.access === 'ask' && !snapshot.prefs.desktop && !snapshot.prefs.browser,
        null,
        { polling: 100 },
      );
      assert.deepEqual(errors, []);
    },
  );
