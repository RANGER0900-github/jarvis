'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const root = join(__dirname, '..');
const script = readFileSync(join(root, 'ui/voice.js'), 'utf8');

function harness(t, getUserMedia) {
  const states = [],
    commands = [],
    captions = [],
    wake = [];
  let time = 0;
  const timers = new Map();
  const track = {
    stopped: false,
    stop() {
      this.stopped = true;
    },
  };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  class Recognizer {
    constructor(rate, grammar) {
      assert.equal(rate, 16000);
      this.grammar = grammar;
      this.samples = 0;
      this.events = {};
    }
    setWords(enabled) {
      this.words = enabled;
    }
    on(event, handler) {
      this.events[event] = handler;
    }
    emit(result) {
      this.events['partial' in result ? 'partialresult' : 'result']({ result });
    }
    acceptWaveformFloat(buffer) {
      this.samples += buffer.length;
    }
    retrieveFinalResult() {
      this.finalizing = true;
    }
    remove() {
      this.removed = true;
    }
  }
  class Model {
    KaldiRecognizer = Recognizer;
    on(event, fn) {
      if (event === 'load') queueMicrotask(() => fn({ result: true }));
    }
    terminate() {
      this.closed = true;
    }
  }
  const context = {
    window: {},
    document: { currentScript: { src: 'https://jarvis.test/ui/voice.js' } },
    URL,
    performance: { now: () => time },
    Vosk: { Model },
    setTimeout(fn, ms) {
      timers.set(fn, time + ms);
      return fn;
    },
    clearTimeout(key) {
      timers.delete(key);
    },
    navigator: { mediaDevices: { getUserMedia: getUserMedia || (async () => stream) } },
    AudioContext: class {
      audioWorklet = {
        addModule(url) {
          assert.equal(url, 'https://jarvis.test/ui/pcm.js');
        },
      };
      resume() {}
      async close() {}
      createMediaStreamSource() {
        return { connect: (node) => node, disconnect() {} };
      }
    },
    AudioWorkletNode: class {
      port = { close() {} };
      connect() {}
      disconnect() {}
    },
  };
  vm.runInNewContext(script, context);
  const voice = new context.window.Voice({
    modelUrl: '/assets/voice.tar.gz',
    onWake: () => wake.push(time),
    onState: (state) => states.push(state),
    onLevel() {},
    onCommand: (text) => commands.push(text),
    onPartial: (text) => captions.push(text),
  });
  t.after(() => voice.stop());
  function tick(ms) {
    time += ms;
    for (const [fn, deadline] of timers) {
      if (deadline <= time) {
        timers.delete(fn);
        fn();
      }
    }
  }
  function mic(frames, level = 0.1) {
    for (let i = 0; i < frames; i++) voice.node.port.onmessage({ data: new Float32Array(1280).fill(level) });
  }
  return { voice, states, commands, captions, wake, track, mic, tick };
}

const name = { word: 'jarvis', start: 0.32, end: 0.8, conf: 1 };

test('wake confirmation replays just the command, including speech after the boundary request', async (t) => {
  const { voice, mic, wake, captions, commands, states } = harness(t);
  await voice.start();
  const idle = voice.rec;
  assert.equal(idle.words, true);
  mic(10);
  idle.emit({ partial: 'hey jarvis' });
  for (let i = 0; i < 6; i++) {
    mic(1);
    idle.emit({ partial: 'hey jarvis play' });
  }
  assert.equal(idle.finalizing, true);
  assert.equal(wake.length, 0);
  mic(2);
  idle.emit({ result: [{ word: 'hey', start: 0.1, end: 0.32 }, name], text: 'hey jarvis' });
  const dictation = voice.rec;
  assert.equal(dictation.grammar, undefined);
  assert.equal(dictation.samples, 3200 + 8 * 1280);
  assert.equal(wake.length, 1);
  dictation.emit({ partial: 'play' });
  dictation.emit({ partial: 'play' });
  dictation.emit({ text: 'play music' });
  dictation.emit({ text: 'late message' });
  assert.deepEqual(captions, ['play', 'play music']);
  assert.deepEqual(commands, ['play music']);
  assert.deepEqual(states, ['loading', 'ready', 'listening', 'ready']);
});

test('idle silence, low confidence, mentions and partial guesses do not wake Jarvis', async (t) => {
  const { voice, mic, wake } = harness(t);
  await voice.start();
  mic(100, 0);
  assert.equal(voice.rec.samples, 0);
  mic(18);
  voice.rec.emit({ partial: 'jarvis' });
  voice.rec.emit({ result: [{ ...name, word: 'travis' }] });
  voice.rec.emit({ result: [{ ...name, conf: 0.1 }] });
  voice.rec.emit({ result: [{ word: '[unk]', end: 0.31 }, name] });
  assert.equal(wake.length, 0);
  voice.rec.emit({ result: [name] });
  assert.equal(wake.length, 1);
});

test('manual activation, silence timeout, cancellation, suspension and device disconnect', async (t) => {
  const { voice, mic, tick, commands, track } = harness(t);
  assert.equal(voice.arm(), false);
  await voice.start();
  assert.equal(voice.arm(), true);
  tick(9000);
  assert.equal(voice.state, 'ready');
  voice.arm();
  voice.rec.emit({ text: 'never mind' });
  assert.equal(voice.state, 'ready');
  voice.arm();
  const old = voice.rec;
  voice.suspend(true);
  old.emit({ text: 'background echo' });
  assert.equal(voice.arm(), false);
  mic(30);
  assert.equal(voice.rec, null);
  voice.suspend(false);
  mic(3);
  assert.equal(voice.rec.samples, 0);
  tick(300);
  mic(1);
  assert.equal(voice.rec.samples, 1280);
  const model = voice.model;
  track.onended();
  assert.equal(voice.state, 'error');
  assert.ok(model.closed && track.stopped);
  assert.deepEqual(commands, []);
});

test('permission denial and a microphone grant after stop both leave the mic off', async (t) => {
  const deny = harness(t, async () => {
    throw Object.assign(new Error(), { name: 'NotAllowedError' });
  });
  assert.equal(await deny.voice.start(), false);
  assert.equal(deny.voice.state, 'error');
  let grant;
  const { voice, track } = harness(
    t,
    () =>
      new Promise((resolve) => {
        grant = resolve;
      }),
  );
  const opening = voice.start();
  voice.stop();
  grant({ getTracks: () => [track] });
  assert.equal(await opening, false);
  assert.ok(track.stopped);
  assert.equal(voice.state, 'off');
});

// Optional full integration. Requires Chromium and FFmpeg built with libflite.
// JARVIS_VOICE_TEST=1 CHROMIUM_PATH=/usr/bin/chromium node --test test/voice.test.js
if (process.env.JARVIS_VOICE_TEST === '1') {
  for (const hindi of process.env.JARVIS_TEST_HINDI_WAV ? [false, true] : [false])
    test(
      (hindi ? 'Hinglish ' : 'English ') +
        'real offline engine, worklet and wake grammar recognize a spoken YouTube request',
      { timeout: 90000 },
      async (t) => {
        const { execFileSync } = require('node:child_process');
        const { chromium } = require('playwright-core');
        const wav = hindi
          ? readFileSync(process.env.JARVIS_TEST_HINDI_WAV)
          : execFileSync('ffmpeg', [
              '-loglevel',
              'error',
              '-f',
              'lavfi',
              '-i',
              'flite=voice=rms:text=Jarvis play Yellow by Coldplay on YouTube',
              '-af',
              'adelay=650,apad=pad_dur=2',
              '-ar',
              '16000',
              '-f',
              'wav',
              'pipe:1',
            ]);
        const browser = await chromium.launch({
          executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
          args: ['--autoplay-policy=no-user-gesture-required'],
        });
        t.after(() => browser.close());
        const page = await browser.newPage();
        const files = [
          'ui/voice.js',
          'ui/pcm.js',
          'ui/hinglish.js',
          'assets/hindi.tar.gz',
          'node_modules/vosk-browser/dist/vosk.js',
          'assets/voice.tar.gz',
        ];
        const server = require('node:http').createServer((req, res) => {
          const path = req.url.slice(1);
          if (files.includes(path)) {
            res.setHeader(
              'Content-Type',
              path.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream',
            );
            return require('node:fs').createReadStream(join(root, path)).pipe(res);
          }
          if (path === 'input') return res.end(wav);
          if (path) return res.writeHead(404).end();
          res.setHeader('Content-Type', 'text/html');
          res.setHeader(
            'Content-Security-Policy',
            "default-src 'self'; script-src 'self' 'unsafe-eval'; worker-src 'self' blob:",
          );
          res.end(
            '<script src="/node_modules/vosk-browser/dist/vosk.js"></script><script src="/ui/hinglish.js"></script><script src="/ui/voice.js"></script>',
          );
        });
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        t.after(() => server.close());
        await page.goto('http://127.0.0.1:' + server.address().port);
        await page.evaluate(async (hindi) => {
          const source = new AudioContext({ sampleRate: 16000 });
          const file = source.createBufferSource();
          file.buffer = await source.decodeAudioData(await (await fetch('/input')).arrayBuffer());
          const mic = source.createMediaStreamDestination();
          file.connect(mic);
          navigator.mediaDevices.getUserMedia = async () => mic.stream;
          const events = (window.events = { wakes: 0, commands: [], partials: [] });
          const voice = (window.voice = new Voice({
            hindiUrl: location.origin + '/assets/hindi.tar.gz',
            modelUrl: location.origin + '/assets/voice.tar.gz',
            onState(state, message) {
              if (state === 'error') events.error = message;
            },
            onWake() {
              events.wakes++;
            },
            onLevel() {},
            onPartial(t) {
              events.partials.push(t);
            },
            onCommand(t) {
              events.commands.push(t);
            },
          }));
          if (hindi) {
            voice.language = 'hinglish';
          }
          if (await voice.start()) file.start();
        }, hindi);
        await page
          .waitForFunction(() => events.error || events.commands.length, null, { timeout: 25000 })
          .catch(async (e) => {
            console.log(await page.evaluate(() => ({ events, state: voice.state })));
            throw e;
          });
        const result = await page.evaluate(() => {
          const stream = voice.stream;
          voice.stop();
          return { ...events, active: stream?.active };
        });
        assert.ifError(result.error);
        assert.equal(result.active, false);
        assert.equal(result.wakes, 1, JSON.stringify(result));
        assert.ok(result.partials.length > 1);
        assert.equal(result.commands.length, 1);
        if (hindi) {
          assert.doesNotMatch(result.partials.join(' '), /[\u0900-\u097F]/);
          assert.match(result.commands[0], /youtube (?:par|pe) (?:.*?)gaana bajao/i);
        } else assert.match(result.commands[0], /^play yellow by coldplay on you ?tube$/);
      },
    );
}

test('interruption accepts only a confident two-word stop and never submits dictation', async (t) => {
  const { voice, commands, mic } = harness(t);
  let stops = 0;
  voice.onInterrupt = () => stops++;
  await voice.start();
  voice.suspend(true, true);
  const rec = voice.interruptRec;
  mic(3);
  assert.ok(rec.samples > 0);
  rec.emit({ result: [name, { word: 'stop', conf: 0.5 }] });
  rec.emit({ result: [name, { word: 'play', conf: 1 }] });
  assert.equal(stops, 0);
  rec.emit({ result: [name, { word: 'stop', conf: 0.98 }] });
  assert.equal(stops, 1);
  assert.equal(voice.interruptRec, null);
  rec.emit({ result: [name, { word: 'stop', conf: 0.98 }] });
  assert.equal(stops, 1);
  assert.deepEqual(commands, []);
  voice.suspend(false);
  assert.equal(voice.arm(true), true);
  assert.equal(voice.follow, true);
  voice.cancel();
  assert.equal(voice.arm(), true);
  assert.equal(voice.follow, false);
});
test('continuous wake during speech stops playback before replaying only the correction', async (t) => {
  const { voice, mic, commands, wake } = harness(t);
  let stops = 0;
  voice.onInterrupt = (mode) => {
    assert.equal(mode, 'listen');
    assert.equal(wake.length, 0);
    stops++;
  };
  await voice.start();
  voice.suspend(true, true, true);
  const listener = voice.rec;
  mic(17);
  listener.emit({ result: [name] });
  assert.equal(stops, 1);
  assert.equal(voice.rec.samples, 3200 + 7 * 1280);
  listener.emit({ result: [name] });
  voice.rec.emit({ text: 'set volume to ten percent' });
  assert.equal(stops, 1);
  assert.deepEqual(commands, ['set volume to ten percent']);
});
test('adaptive endpoint waits for final and joins resumed speech without a premature scroll', async (t) => {
  const { voice, mic, commands } = harness(t);
  await voice.start();
  voice.arm();
  const rec = voice.rec;
  rec.emit({ partial: 'scroll down' });
  mic(6, 0);
  assert.equal(rec.finalizing, true);
  assert.deepEqual(commands, []);
  mic(2);
  rec.emit({ text: 'scroll down' });
  assert.deepEqual(commands, []);
  rec.emit({ text: 'then pause' });
  assert.deepEqual(commands, ['scroll down then pause']);
});
test('unfinished dictation cannot trigger the short command endpoint', async (t) => {
  const { voice, mic, commands } = harness(t);
  await voice.start();
  voice.arm();
  const rec = voice.rec;
  rec.emit({ partial: 'type scroll down' });
  mic(10, 0);
  assert.ok(!rec.finalizing);
  voice.cancel();
  rec.emit({ text: 'type scroll down' });
  assert.deepEqual(commands, []);
});
