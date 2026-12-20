'use strict';
const send = (type, data) => window.jarvis.call(type, data).catch(() => {});
let player, clipTicker;
let options = {},
  reading = 0,
  watchdog,
  utterance;
const mic = new Voice({
  hindiUrl: new URL('/assets/hindi.tar.gz', location.href).href,
  modelUrl: new URL('/assets/voice.tar.gz', location.href).href,
  onWake: (follow) => send('wake', { follow }),
  onInterrupt: (mode) => {
    stop();
    send('interrupt', mode);
  },
  onState: (state, message) => send('state', { state, message }),
  onPartial: (text) => send('partial', text),
  onCommand: (text, follow) => {
    mic.suspend(true);
    send('request', { text, follow });
  },
  onLevel: (level) => {
    if (level) send('level', level);
  },
});
function voices() {
  return (globalThis.speechSynthesis?.getVoices() || []).filter(
    (v) => v.localService && /^en[-_]/i.test(v.lang),
  );
}
function listVoices() {
  send(
    'voices',
    voices().map((v) => v.name),
  );
}
function stop() {
  reading++;
  clearInterval(clipTicker);
  if (player) {
    player.close().catch(() => {});
    player = null;
  }
  clearTimeout(watchdog);
  if (utterance) utterance.onend = utterance.onerror = null;
  utterance = null;
  globalThis.speechSynthesis?.cancel();
}
async function playWav({ wav, sentences, token, effect }) {
  stop();
  const generation = reading;
  const end = (error = false) => {
    if (reading !== generation) return;
    stop();
    send('finished', { token, error, cloud: true });
  };
  try {
    const context = (player = new AudioContext({ sampleRate: 48000 }));
    watchdog = setTimeout(() => end(true), 9000);
    const buffer = await context.decodeAudioData(new Uint8Array(wav).buffer);
    if (reading !== generation) return;
    await context.resume();
    if (reading !== generation) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    voiceGraph(context, source, effect);
    const { start, duration, times } = measureClip(buffer, sentences);
    const begin = context.currentTime;
    const samples = buffer.getChannelData(0);
    let current = -1;
    const tick = () => {
      const t = context.currentTime - begin;
      const index = times.findLastIndex((offset) => offset <= t);
      if (index >= 0 && index !== current) {
        current = index;
        send('caption', { token, text: sentences[index] });
      }
      let peak = 0;
      const i = Math.floor((start + t) * buffer.sampleRate);
      for (let j = i; j < Math.min(samples.length, i + 1920); j += 4)
        peak = Math.max(peak, Math.abs(samples[j]));
      send('outputLevel', { token, energy: Math.min(1, peak * 3) });
    };
    source.onended = () => end();
    clearTimeout(watchdog);
    watchdog = setTimeout(() => end(true), duration * 1000 + 6000);
    clipTicker = setInterval(tick, 50);
    source.start(0, start, duration);
    tick();
  } catch {
    end(true);
  }
}
function speak({ sentences, token }) {
  stop();
  const id = reading;
  const voice =
    voices().find((v) => v.name === options.voice) ||
    (options.language === 'hinglish' ? voices().find((v) => /^en[-_]IN/i.test(v.lang)) : null) ||
    voices()[0];
  let index = 0;
  const end = (error) => {
    if (id !== reading) return;
    stop();
    send('finished', { token, error, index: Math.max(0, index - 1) });
  };
  const step = () => {
    clearTimeout(watchdog);
    if (id !== reading) return;
    const sentence = sentences[index++]?.trim();
    if (!sentence) return end();
    send('caption', { token, text: sentence });
    utterance = new SpeechSynthesisUtterance(sentence);
    utterance.voice = voice;
    utterance.onboundary = (event) => {
      if (id === reading && event.name === 'word')
        send('caption', {
          token,
          text: sentence,
          at: event.charIndex,
          length: event.charLength || sentence.slice(event.charIndex).match(/^\S+/)?.[0] || 0,
        });
    };
    utterance.rate = options.rate || 1;
    utterance.onend = step;
    utterance.onerror = () => end(true);
    watchdog = setTimeout(() => end(true), 24000);
    speechSynthesis.speak(utterance);
  };
  if (!voice) return end(true);
  step();
}
navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  if (options.mic && mic.state === 'error' && mic.disconnected) {
    mic.disconnected = false;
    void mic.start();
  }
});
if (globalThis.speechSynthesis) speechSynthesis.onvoiceschanged = listVoices;
window.jarvis.listen((what, data) => {
  switch (what) {
    case 'options':
      if (mic.language !== data.language && mic.state !== 'off') mic.stop();
      mic.language = data.language;
      options = data;
      if (data.mic) mic.start();
      else if (mic.state !== 'off') mic.stop();
      listVoices();
      break;
    case 'stopSpeech':
      stop();
      break;
    case 'arm':
      stop();
      mic.suspend(false);
      mic.arm(data?.follow);
      break;
    case 'suspend':
      mic.suspend(true, data?.interrupt, data?.barge);
      break;
    case 'reset':
      stop();
      mic.suspend(false);
      mic.cancel();
      break;
    case 'wav':
      void playWav(data);
      break;
    case 'speak':
      speak(data);
      break;
  }
});
send('loaded');
