/* global Vosk */
(() => {
  'use strict';

  const RATE = 16000;
  const WORKLET = new URL('pcm.js', document.currentScript.src).href;
  // Keep phonetic neighbours and [unk] as alternatives. Restricting the
  // grammar to just "Jarvis" makes ordinary conversation wake the assistant.
  const GRAMMAR = JSON.stringify([
    'jarvis',
    'hey jarvis',
    'hello jarvis',
    '[unk]',
    'travis',
    'nervous',
    'service',
    'java',
    'garbage',
    'drivers',
    'jerry',
    'jars',
    'davis',
    'charles',
    'charges',
    'just',
    'which',
    'what',
    'play',
    'please',
    'are',
    'those',
    'jar',
    'john',
    'weather',
    'open',
    'go',
    'do',
    'this',
    'you',
  ]);

  const HINDI_GRAMMAR = JSON.stringify([
    'जार्विस',
    'नमस्ते जार्विस',
    'हे जार्विस',
    '[unk]',
    'यूट्यूब',
    'आप',
    'क्या',
    'है',
    'जारी',
    'अभी',
    'से',
    'मेरा',
    'गाना',
    'जाओ',
    'जाने',
    'हो',
    'एक',
    'कर',
    'दो',
    'कौन',
    'मैं',
    'चलाओ',
    'ये',
    'खोलो',
    'टाइम',
    'आज',
    'चार',
    'जरा',
    'चल',
    'जावेद',
  ]);
  const wakeToken = (t) => ({ जार्विस: 'jarvis', हे: 'hey', नमस्ते: 'hello' })[t] || t;
  // Vosk returns absolute word times in seconds for the lifetime of the
  // recognizer. Confirm a stable result before handing audio to dictation.
  function wakeTime(words = []) {
    const i = words.findLastIndex((w) => w.word === 'jarvis');
    if (i < 0) return null;
    const word = words[i];
    if (word.conf < 0.8 || word.end - word.start < 0.27) return null;
    const greeting = ['hey', 'hello'].includes(words[i - 1]?.word);
    const first = i - Number(greeting);
    if (first > 0 && words[first].start - words[first - 1].end < 0.3) return null;
    return word.end;
  }

  class Voice {
    constructor({ hindiUrl, modelUrl, onState, onWake, onCommand, onLevel, onPartial, onInterrupt }) {
      this.onInterrupt = onInterrupt;
      Object.assign(this, { hindiUrl, modelUrl, onState, onWake, onCommand, onLevel, onPartial });
      this.state = 'off';
      this.generation = 0;
      this.suspended = false;
      this.quietUntil = 0;
    }

    setState(state, message) {
      if (state !== this.state) {
        this.state = state;
        this.onState(state, message);
      }
    }

    async start() {
      if (!['off', 'error'].includes(this.state)) return this.state === 'ready';
      const generation = ++this.generation;
      this.setState('loading');
      const current = () => generation === this.generation;
      const fail = (message) => {
        if (current()) this.stop(message);
      };
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        });
        if (!current()) {
          stream.getTracks().forEach((track) => track.stop());
          return false;
        }
        this.stream = stream;
        this.disconnected = false;
        stream.getAudioTracks()[0].onended = () => {
          if (current()) {
            this.disconnected = true;
            fail('Microphone disconnected. Reconnect it and try again.');
          }
        };
        const ctx = (this.context = new AudioContext({ sampleRate: RATE }));
        const load = (model) =>
          new Promise((resolve, reject) => {
            this.rejectLoad.push(reject);
            model.on('load', (e) => (e.result ? resolve() : reject(new Error('Model unavailable'))));
            const error = () =>
              fail('Could not load the offline voice engine. Toggle the microphone to retry.');
            model.on('error', error);
            model.worker?.addEventListener('error', error);
          });
        this.rejectLoad = [];
        this.timeout = setTimeout(() => fail('Speech model startup timed out. Try again.'), 100000);
        this.hindi = this.language === 'hinglish' && !!this.hindiUrl;
        this.model = new Vosk.Model(this.hindi ? this.hindiUrl : this.modelUrl, -2);
        await Promise.all([load(this.model), ctx.audioWorklet.addModule(WORKLET), ctx.resume()]);
        if (!current()) return false;
        clearTimeout(this.timeout);
        this.rejectLoad = null;
        this.node = new AudioWorkletNode(ctx, 'jarvis-pcm', {
          channelCount: 1,
          channelCountMode: 'explicit',
        });
        this.node.onprocessorerror = () => fail('Audio stopped. Turn the microphone on again.');
        this.node.port.onmessage = ({ data }) => {
          if (!current()) return;
          if (this.suspended) this.interruptRec?.acceptWaveformFloat(data, RATE);
          else if (performance.now() >= this.quietUntil) this.audio(data);
        };
        this.source = ctx.createMediaStreamSource(stream);
        this.source.connect(this.node).connect(ctx.destination);
        this.setState('ready');
        this.reset();
        return true;
      } catch (error) {
        const reason = {
          NotAllowedError: 'Allow microphone access for desktop apps in Windows Privacy settings.',
          NotFoundError: 'No microphone found. Connect a microphone and try again.',
          NotReadableError: 'Windows could not open the microphone. Check your default input device.',
        };
        fail(
          reason[error.name] ||
            'Could not start offline voice recognition. Check your microphone and try again.',
        );
        return false;
      }
    }

    stop(message) {
      this.barge = false;
      this.stopInterrupt();
      this.generation++;
      clearTimeout(this.timeout);
      this.rejectLoad?.forEach((reject) => reject(new Error('Voice stopped')));
      this.rejectLoad = null;
      this.clearRecognizer();
      this.stream?.getTracks().forEach((track) => track.stop());
      this.source?.disconnect();
      this.node?.port.close();
      this.node?.disconnect();
      this.context?.close().catch(() => {});
      // The public terminate() queues a message which can fail mid-load.
      if (this.model?.worker) this.model.worker.terminate();
      else this.model?.terminate();
      this.hindi = null;
      this.source = this.node = this.context = this.stream = this.model = null;
      this.setState(message ? 'error' : 'off', message);
    }

    stopInterrupt() {
      this.interruptRec?.remove();
      this.interruptRec = null;
    }
    suspend(flag, interrupt = false, barge = false) {
      // During speech keep only the offline wake recognizer active. Reuse the
      // same bounded post-wake buffer used when the assistant is idle.
      if (flag && interrupt && barge && this.model && this.state === 'ready' && this.onInterrupt) {
        this.stopInterrupt();
        this.suspended = false;
        this.barge = true;
        this.reset();
        return;
      }
      this.barge = false;
      this.stopInterrupt();
      if (this.suspended !== flag) {
        this.suspended = flag;
        if (!flag) this.quietUntil = performance.now() + 240;
        this.cancel();
      }
      // Only the local stop grammar is active while speaking. Never forward
      // microphone samples or transcripts from this recognizer to chat.
      if (flag && interrupt && this.model && this.state === 'ready' && this.onInterrupt) {
        const grammar = this.hindi
          ? ['जार्विस बस', 'जार्विस रुको', 'जार्विस बंद करो', '[unk]', 'सुनो', 'क्या', 'है']
          : ['jarvis stop', 'jarvis cancel', '[unk]', 'just', 'the', 'please'];
        const rec = (this.interruptRec = new this.model.KaldiRecognizer(RATE, JSON.stringify(grammar)));
        rec.setWords(true);
        rec.on('result', ({ result }) => {
          if (rec !== this.interruptRec || !this.suspended) return;
          const words = result?.result || [];
          const line = words.map((w) => w.word).join(' ');
          if (
            /^(?:jarvis (?:stop|cancel)|जार्विस (?:बस|रुको|बंद करो))$/.test(line) &&
            words.every((w) => w.conf >= 0.76) &&
            words[0].end - words[0].start >= 0.25
          ) {
            this.stopInterrupt();
            this.onInterrupt();
          }
        });
        rec.on('error', () => {
          if (rec === this.interruptRec) this.stopInterrupt();
        });
      }
    }

    cancel() {
      if (this.state === 'listening' || this.state === 'ready') {
        this.setState('ready');
        this.reset();
      }
    }

    arm(follow = false) {
      if (this.suspended || !['listening', 'ready'].includes(this.state)) return false;
      this.reset(true);
      this.setState('listening');
      this.follow = follow === true;
      this.onWake(this.follow);
      this.idleTimer();
      return true;
    }

    idleTimer() {
      clearTimeout(this.timeout);
      this.timeout = setTimeout(() => this.cancel(), 8500);
    }

    clearRecognizer() {
      this.rec?.remove();
      this.rec = null;
      this.recent = [];
      this.preRoll = [];
      this.quietSamples = 0;
      this.fastCandidate = '';
      this.continued = false;
      this.prefix = '';
      this.partial = '';
      this.sent = this.countdown = this.trailing = 0;
      this.finalizing = false;
      clearTimeout(this.timeout);
      clearTimeout(this.limit);
      this.onLevel(0);
    }

    reset(dictation = false) {
      this.clearRecognizer();
      if (this.suspended) return;
      const source = this.model;
      const rec = (this.rec = new source.KaldiRecognizer(
        RATE,
        dictation ? undefined : this.hindi ? HINDI_GRAMMAR : GRAMMAR,
      ));
      if (dictation) this.limit = setTimeout(() => this.cancel(), 45000);
      else rec.setWords(true);
      // Late messages after stop, cancel or suspension cannot submit a task.
      const receive = ({ result }) => {
        if (rec !== this.rec) return;
        if (dictation) this.transcript(result);
        else this.detect(result);
      };
      rec.on('partialresult', receive);
      rec.on('result', receive);
      rec.on('error', () => {
        if (rec === this.rec) this.stop('Voice recognition stopped. Turn the microphone on again.');
      });
    }

    audio(data) {
      let energy = 0;
      for (const sample of data) energy += sample * sample;
      const rms = Math.sqrt(energy / data.length);
      if (this.state === 'listening') {
        // Only prepare short, closed local commands. A recognizer final is mandatory.
        if (rms > Math.max(0.003, (this.floor || 0.001) * 3)) {
          this.quietSamples = 0;
          if (this.fastCandidate) this.continued = true;
        } else {
          this.floor = 0.95 * (this.floor || 0.001) + 0.05 * rms;
          this.quietSamples += data.length;
        }
        this.onLevel(Math.min(1, Math.sqrt(rms * 8)));
        this.rec.acceptWaveformFloat(data, RATE);
        if (
          !this.fastCandidate &&
          !this.prefix &&
          this.quietSamples >= RATE * ((this.floor || 0) > 0.0015 ? 0.48 : 0.32) &&
          /^(?:scroll (?:down|up)|mute volume|unmute volume|pause music|resume music|stop speaking)$/i.test(
            this.partial,
          )
        ) {
          this.fastCandidate = this.partial;
          this.rec.retrieveFinalResult();
        }
        return;
      }

      // Skip prolonged silence in the background, keeping the onset of words
      // and enough trailing silence for the decoder's endpoint detector.
      if (rms > 0.0015) this.trailing = 24;
      if (!this.trailing) {
        this.preRoll.push(data);
        if (this.preRoll.length > 4) this.preRoll.shift();
        return;
      }
      this.trailing--;
      for (const block of this.preRoll) this.background(block);
      this.preRoll.length = 0;
      this.background(data);
    }

    background(block) {
      this.sent += block.length;
      this.recent.push(block);
      if (this.recent.length > 40) this.recent.shift();
      if (!this.finalizing) this.rec.acceptWaveformFloat(block, RATE);
    }

    detect({ partial, result }) {
      if (this.hindi) {
        if (partial != null) partial = partial.split(' ').map(wakeToken).join(' ');
        if (result) result = result.map((w) => ({ ...w, word: wakeToken(w.word) }));
      }
      if (partial != null) {
        if (this.finalizing) return;
        if (!/\bjarvis\b/.test(partial)) this.countdown = 0;
        else if (!this.countdown) this.countdown = 6;
        else if (!--this.countdown) {
          // A continuous "Jarvis play…" needs a word boundary now, before
          // Vosk would normally finalize at the end of the whole sentence.
          this.finalizing = true;
          this.rec.retrieveFinalResult();
        }
        return;
      }
      const end = wakeTime(result);
      const tail = this.sent - Math.round(end * RATE);
      if (end === null || tail < 0 || tail > 3 * RATE) {
        this.countdown = 0;
        if (this.finalizing || this.sent > RATE * 20) this.reset();
        return;
      }

      // Replay only the audio following the name, including words spoken
      // while the wake detector was deciding. The short buffer stays in RAM.
      const recent = this.recent;
      if (this.barge) {
        this.barge = false;
        this.onInterrupt('listen');
      }
      if (!this.arm()) return;
      this.rec.acceptWaveformFloat(new Float32Array(3200), RATE);
      let skip = recent.length * recent[0].length - tail;
      for (const block of recent) {
        if (skip < block.length) this.rec.acceptWaveformFloat(block.subarray(Math.max(0, skip)), RATE);
        skip -= block.length;
      }
    }

    transcript({ partial, text }) {
      const raw = partial ?? text ?? '';
      let line = (this.hindi ? window.Hinglish.spoken(raw) : raw)
        .trim()
        .replace(/^(?:hey )?jarvis\b\s*/i, '');
      if (text != null && this.fastCandidate) {
        this.fastCandidate = '';
        if (this.continued) {
          this.prefix = line;
          this.continued = false;
          this.quietSamples = 0;
          return;
        }
      }
      if (this.prefix && line) line = this.prefix + ' ' + line;
      if (line && line !== this.partial) {
        this.partial = line;
        this.onPartial(line);
        this.idleTimer();
      }
      if (text == null || !line) return;
      this.cancel();
      if (!/^(?:cancel|never ?mind|go back to sleep)$/i.test(line)) this.onCommand(line, this.follow);
    }
  }

  window.Voice = Voice;
})();
