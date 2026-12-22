'use strict';
// Optional application-level run using the real Electron renderers, an offline
// synthetic microphone and a loopback-only test model. No user profile is used.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { _electron: electron } = require('playwright-core');

if (process.env.JARVIS_ELECTRON_TEST === '1')
  test(
    'first run, wake, captions, approval, local model, tray and restart',
    { timeout: 155000 },
    async (t) => {
      const root = path.resolve(__dirname, '..');
      const profile = fs.mkdtempSync(path.join(root, '.jarvis-test-'));

      const audio = path.join(profile, 'sample.wav');
      execFileSync('ffmpeg', [
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'flite=voice=rms:text=Hey Jarvis what time is it',
        '-af',
        'adelay=9500,apad=pad_dur=85',
        '-ar',
        '16000',
        audio,
      ]);
      const calls = [];
      const server = http.createServer(async (req, res) => {
        let text = '';
        for await (const chunk of req) text += chunk;
        calls.push({ url: req.url, body: text ? JSON.parse(text) : {} });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify(
            req.url === '/v1/models'
              ? { data: [{ id: 'demo-local' }] }
              : { choices: [{ message: { content: 'A short first sentence. A second line is here.' } }] },
          ),
        );
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      t.after(() => server.close());
      let instance;
      const errors = [];
      async function launch() {
        const args = [
          '--disable-gpu',
          '--user-data-dir=' + profile,
          '--use-fake-device-for-media-stream',
          '--use-file-for-fake-audio-capture=' + audio,
          root,
        ];
        if (process.platform === 'linux') args.unshift('--no-sandbox');
        instance = await electron.launch({
          executablePath: process.env.JARVIS_ELECTRON_PATH || require('electron'),
          args,
          timeout: 20000,
        });
        // Stub key protection and the two fixed public destinations in the
        // isolated test process. Nothing leaves the machine.
        await instance.evaluate(
          ({ app, safeStorage }, sample) => {
            app.setLoginItemSettings = () => {};
            if (process.platform !== 'win32') {
              safeStorage.isEncryptionAvailable = () => true;
              safeStorage.getSelectedStorageBackend = () => 'gnome_libsecret';
              safeStorage.encryptString = (value) => Buffer.from(value);
              safeStorage.decryptString = (blob) => Buffer.from(blob).toString();
            }
            const original = globalThis.fetch;
            globalThis.voiceCalls = [];
            globalThis.fetch = async (url, init) => {
              const endpoint = new URL(url);
              if (endpoint.hostname === '127.0.0.1') return original(url, init);
              if (
                endpoint.hostname === 'generativelanguage.googleapis.com' &&
                endpoint.pathname.endsWith('/models')
              )
                return Response.json({ data: [{ id: 'gemini-3.1-flash-lite' }] });
              if (endpoint.host === 'integrate.api.nvidia.com' && endpoint.pathname === '/v1/models')
                return Response.json({
                  data: [{ id: 'nvidia/nemotron-3-ultra-550b-a55b' }, { id: 'nvidia/test' }],
                });
              if (
                endpoint.host === 'generativelanguage.googleapis.com' &&
                endpoint.pathname === '/v1beta/interactions'
              ) {
                globalThis.voiceCalls.push(JSON.parse(init.body));
                return Response.json({
                  steps: [{ type: 'model_output', content: [{ type: 'audio', data: sample }] }],
                });
              }
              throw new Error('External test network access disabled.');
            };
          },
          execFileSync('ffmpeg', [
            '-loglevel',
            'error',
            '-f',
            'lavfi',
            '-i',
            'sine=frequency=380:duration=1.8',
            '-ar',
            '24000',
            '-f',
            'wav',
            'pipe:1',
          ]).toString('base64'),
        );
        const byURL = (part) => instance.windows().find((p) => p.url().endsWith(part + '.html'));
        for (let i = 0; i < 120 && !(byURL('index') && byURL('audio') && byURL('overlay')); i++)
          await new Promise((r) => setTimeout(r, 100));
        for (const w of instance.windows()) {
          w.setDefaultTimeout(7000);
          w.on('pageerror', (e) => errors.push(e.message));
        }
        return [byURL('index'), byURL('overlay'), byURL('audio')];
      }
      t.after(async () => {
        if (instance) await instance.close();
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
      });
      const [panel, pill, voice] = await launch();
      await panel.waitForSelector('#setup:not([hidden])');
      assert.equal(await voice.evaluate(() => mic.state), 'off');
      const observations = [];
      await pill.exposeFunction('observe', (v) => observations.push(v));
      await pill.evaluate(() =>
        window.jarvis.listen((name, data) => {
          if (name === 'view') window.observe(data);
        }),
      );
      // Synthesize callbacks only, since the CI machine has no system voice.
      await voice.evaluate(() => {
        window.voices = () => [{ name: 'Test English' }];
        window.SpeechSynthesisUtterance = class {
          constructor(text) {
            this.text = text;
          }
        };
        speechSynthesis.speak = (u) => setTimeout(() => u.onend?.(), 350);
      });
      await panel.fill('#setupKey', 'synthetic-gemini-key');
      await panel.click('#advance');
      await panel.waitForSelector('#setupProvider');
      await panel.fill('#setupKey', 'synthetic-nvidia-key');
      await panel.click('#advance');
      await panel.waitForSelector('#englishSpeaker');
      await panel.uncheck('#setup [data-setting=cloudVoice]');
      await panel.click('#advance');
      await panel.waitForSelector('#choices');
      await panel.click('#advance');
      await panel.waitForFunction(() => snapshot.microphone === 'ready', null, { timeout: 30000 });
      await panel
        .waitForFunction(() => snapshot.history[0]?.title === 'Time', null, { timeout: 28000 })
        .catch(async (e) => {
          console.log(
            'Voice test event trace',
            observations,
            await panel.evaluate(() => snapshot.microphone),
          );
          throw e;
        });
      await panel.waitForFunction(() => view.phase === 'idle', null, { timeout: 12000 });
      assert.ok(observations.some((v) => v.phase === 'listening' && v.query.includes('time')));
      assert.ok(observations.some((v) => v.phase === 'speaking' && v.caption));
      assert.equal(await panel.evaluate(() => snapshot.history.length), 1);
      await panel.waitForTimeout(460);
      const visible = () =>
        instance.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((w) => w.webContents.getURL().endsWith('overlay.html'))
            .isVisible(),
        );
      assert.equal(await visible(), false);
      await panel.click('#sound');
      async function send(value) {
        await panel.fill('#query', value);
        await panel.press('#query', 'Enter');
      }
      await send('Take a note oatmeal');
      await panel.waitForFunction(() => snapshot.tasks.length === 1);
      await send('Delete last note');
      await pill.waitForSelector('#decline');
      assert.equal(await visible(), true);
      await pill.click('#decline');
      await panel.waitForFunction(() => view.text === 'Cancelled.');
      assert.equal(await panel.evaluate(() => snapshot.tasks.length), 1);
      await panel.click('[data-page=connect]');
      await panel.evaluate(() => call('forget', 'gemini'));
      await panel.waitForFunction(() => !snapshot.geminiReady);
      await panel.click('[data-profile=custom]');
      await panel.waitForSelector('#editor [data-profile=gemini]');
      assert.equal(await panel.locator('#base').count(), 0);
      await panel.click('#editor [data-profile=gemini]');
      await panel.fill('#key', 'synthetic-gemini-key');
      await panel.click('#save');
      await panel.waitForFunction(() => snapshot.geminiReady && snapshot.prefs.cloudVoice);
      await panel.click('nav [data-page=settings]');
      await panel.click('#preview');
      await panel.waitForFunction(() => snapshot.cloudStatus.includes('24 kHz'));
      await panel.waitForFunction(() => view.phase === 'done');
      assert.match(await panel.evaluate(() => snapshot.cloudStatus), /24 kHz/);
      const cloudCalls = await instance.evaluate(() => globalThis.voiceCalls);
      assert.equal(cloudCalls[0].generation_config.speech_config[0].voice, 'Charon');
      await panel.selectOption('[data-setting=cloudVoice]', 'false');
      await panel.waitForFunction(() => !snapshot.prefs.cloudVoice);
      await panel.click('nav [data-page=connect]');
      await panel.click('[data-profile=nvidia]');
      await panel.fill('#key', 'test-nim-a');
      await panel.click('#addKey');
      await panel.fill('#otherKeys input', 'test-nim-b');
      await panel.click('#models');
      await panel.waitForSelector('#modelOptions select');
      await panel.click('#save');
      await panel.waitForFunction(
        () =>
          snapshot.prefs.provider === 'nvidia' &&
          snapshot.connections.find((c) => c.id === 'nvidia').keyCount === 2,
      );
      assert.ok(!(await panel.evaluate(() => JSON.stringify(snapshot).includes('test-nim-'))));
      await panel.click('[data-profile=custom]');
      await panel.fill('#base', 'http://127.0.0.1:' + server.address().port + '/v1');
      await panel.click('#models');
      await panel.selectOption('#modelOptions select', 'demo-local');
      await panel.click('#save');
      await panel.waitForFunction(() => snapshot.prefs.provider === 'custom');
      await panel.click('nav [data-page=home]');
      await panel.click('#sound');
      await send('Why is the sky blue?');
      await panel.waitForFunction(() => view.phase === 'done');
      assert.deepEqual(
        observations.filter((v) => v.query === 'Why is the sky blue?' && v.caption).map((v) => v.caption),
        ['A short first sentence.', 'A second line is here.'],
      );
      assert.equal(calls.at(-1).body.messages.at(-1).content, 'Why is the sky blue?');
      if (process.env.JARVIS_TEST_VIRTUAL_DISPLAY === '1') {
        // Run only on an isolated, empty virtual test display. Nothing is sent.
        const prior = calls.length;
        await send('Look at my screen');
        await pill.waitForFunction(() => !$('shot').hidden && $('shot').naturalWidth > 0, null, {
          timeout: 14000,
        });
        assert.ok(await pill.evaluate(() => $('approve').getBoundingClientRect().bottom < innerHeight));
        assert.match(await pill.innerText('#caption'), /127.0.0.1/);
        await pill.click('#decline');
        await pill.waitForFunction(() => $('shot').hidden && !$('shot').hasAttribute('src'));
        assert.equal(calls.length, prior);
        await instance.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((w) => w.webContents.getURL().endsWith('index.html'))
            .show(),
        );
      }
      await panel.click('nav [data-page=workspace]');
      await panel.click('#createProject');
      await panel.fill('#projectName', 'Test Atlas');
      await panel.click('#addProject button');
      await panel.waitForFunction(() => projectState?.active === 'Test Atlas');
      await panel.fill('#memoryText', 'Write in TypeScript.');
      await panel.click('#storeMemory');
      await panel.waitForSelector('.memRow');
      await panel.click('#filesTab');
      await panel.fill('#filename', 'src/main.ts');
      await panel.fill('#source', 'console.log(42)');
      await panel.click('#saveFile');
      await panel.waitForSelector('#files button');
      await panel.click('#newFile');
      await panel.click('#files button');
      await panel.waitForFunction(() => $('source').value === 'console.log(42)');
      panel.on('dialog', (d) => d.accept());
      await panel.fill('#source', 'console.log(84)');
      await panel.click('#saveFile');
      await panel.waitForFunction(() => fileState?.text === 'console.log(84)');
      await panel.click('#historyFile');
      await panel.waitForSelector('#older .changed');
      await panel.click('#restoreDraft');
      await panel.waitForFunction(() => $('source').value === 'console.log(42)');
      await panel.click('#saveFile');
      await panel.waitForFunction(() => fileState?.text === 'console.log(42)');
      await panel.click('#routineTab');
      await panel.click('#focusExample');
      await panel.click('#makeRoutine button.primary');
      await panel.waitForSelector('[data-start]');
      await panel.click('[data-start]');
      await pill.waitForSelector('#approve');
      assert.match(await pill.innerText('#excerpt'), /Notepad/);
      await pill.click('#decline');
      await panel.waitForFunction(() => view.phase === 'done' || view.phase === 'error');
      await panel.click('nav [data-page=settings]');
      await panel.selectOption('[data-setting=routingMode]', 'fast');
      await panel.waitForFunction(() => snapshot.prefs.routingMode === 'fast');
      await panel.click('[data-setting=conversation]');
      await panel.waitForFunction(() => snapshot.prefs.conversation);
      await voice.evaluate(() => mic.onCommand('what time is it', false));
      await pill.waitForFunction(() => document.querySelector('#pill').classList.contains('follow'), null, {
        timeout: 8000,
      });
      await panel.evaluate(() => call('cancel'));
      await panel.click('[data-setting=conversation]');
      await panel.waitForFunction(() => !snapshot.prefs.conversation);
      await panel.click('nav [data-page=home]');
      await panel.click('#lang');
      await panel.waitForFunction(
        () => snapshot.prefs.language === 'hinglish' && snapshot.microphone === 'ready',
        null,
        { timeout: 30000 },
      );
      await voice.waitForFunction(
        () => mic.hindi && mic.state === 'ready' && mic.model.modelUrl.endsWith('/hindi.tar.gz'),
        null,
        { timeout: 30000 },
      );
      if (process.env.JARVIS_TEST_HINDI_WAV) {
        // Capture the recognized browser intent without navigating to a website.
        await voice.evaluate(async (encoded) => {
          const samples = Uint8Array.from(atob(encoded), (a) => a.charCodeAt(0));
          const source = mic.context.createBufferSource();
          source.buffer = await mic.context.decodeAudioData(samples.buffer);
          mic.onCommand = (command) => {
            window.testRequest = command;
            mic.suspend(true);
          };
          mic.source.disconnect();
          source.connect(mic.node);
          source.start();
        }, fs.readFileSync(process.env.JARVIS_TEST_HINDI_WAV).toString('base64'));
        await voice.waitForFunction(() => window.testRequest != null, null, { timeout: 17500 });
        const input = await voice.evaluate(() => window.testRequest);
        assert.match(input, /YouTube par gaana bajao/i);
        assert.equal(require('../src/router').plan(input, 'gemini', 'hinglish').action.query, 'Hindi songs');
        assert.ok(observations.some((v) => v.phase === 'listening' && v.query?.includes('YouTube')));
      }
      await panel.click('nav [data-page=settings]');
      await panel.click('#preferences [data-setting=mic]');
      await panel.waitForFunction(() => snapshot.microphone === 'off');
      assert.equal(await voice.evaluate(() => !!mic.stream), false);
      // The hidden dashboard can stop rendering immediately. Check the visible
      // compact panel and the native window instead of waiting for another frame.
      await panel.click('#close', { noWaitAfter: true });
      await pill.waitForSelector('[data-phase=compact]');
      assert.equal(
        await instance.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()
            .find((w) => w.webContents.getURL().endsWith('index.html'))
            .isVisible(),
        ),
        false,
      );
      await instance.close();
      instance = null;
      const [again] = await launch();
      await again.waitForSelector('#home:not([hidden])');
      assert.deepEqual(
        await again.evaluate(() => [
          snapshot.prefs.provider,
          snapshot.tasks[0].text,
          snapshot.history.length,
          snapshot.microphone,
        ]),
        ['custom', 'oatmeal', 0, 'off'],
      );
      await again.click('nav [data-page=workspace]');
      await again.waitForFunction(
        () =>
          projectState?.active === 'Test Atlas' &&
          projectState.files.includes('src/main.ts') &&
          projectState.memories[0].text === 'Write in TypeScript.',
      );
      assert.deepEqual(errors, []);
    },
  );
