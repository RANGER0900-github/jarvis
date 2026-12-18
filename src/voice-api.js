'use strict';
const { roman } = require('./language');
const voices = ['Charon', 'Kore', 'Orus', 'Puck', 'Zephyr', 'Aoede', 'Fenrir', 'Leda'];
const engines = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts'];
const styles = {
  calm: 'Calm, composed, articulate and slightly warm intelligent assistant. Measured, confident and natural.',
  bright: 'Excited and enthusiastic, upbeat energy and punchy emphasis. Smile as you speak.',
  gentle: 'Soft and reassuring, gentle low register with patient, relaxed pauses.',
  sad: 'Slow, quiet, subdued and reflective with low energy.',
  alert: 'Crisp and serious, concise urgent warning with a steady clear voice.',
};
const url = 'https://generativelanguage.googleapis.com/v1beta/interactions';
function payload(text, settings) {
  const hinglish = settings.language === 'hinglish';
  let line = roman(text)
    .replace(/<(?!(?:laugh|sigh|short pause)>)[^>]{0,100}>/gi, '')
    .trim()
    .slice(0, 1500);
  if (!line) throw new Error('No text for speech.');
  const style = [
    styles[settings.tone] || styles.calm,
    hinglish
      ? 'Speak conversational Hinglish with a natural Indian Hindi (hi-IN) accent. The Hindi is written in Latin letters. Pronounce English terms naturally.'
      : 'Speak conversational English.',
    settings.rate > 1.05
      ? 'Speak a little faster.'
      : settings.rate < 0.95
        ? 'Speak slowly.'
        : 'Steady moderate pace.',
    String(settings.direction || '')
      .trim()
      .slice(0, 200),
  ]
    .join(' ')
    .trim();
  return {
    model: engines.includes(settings.ttsModel) ? settings.ttsModel : engines[0],
    store: false,
    input: [
      {
        type: 'user_input',
        content: [{ type: 'text', text: line, annotations: [{ type: 'speech_metadata', style }] }],
      },
    ],
    response_format: { type: 'audio', mime_type: 'audio/wav', sample_rate: 24000 },
    generation_config: {
      speech_config: [{ voice: voices.includes(settings.speaker) ? settings.speaker : 'Charon' }],
    },
  };
}
function retryMs(header, now = Date.now()) {
  const n = String(header || '').trim();
  const delay = /^\d+(\.\d+)?$/.test(n) ? Number(n) * 1000 : Date.parse(n) - now;
  return Number.isFinite(delay) ? Math.max(1000, delay) : 60000;
}
async function boundedJSON(response, limit) {
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new Error('Response exceeds the size limit.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
class GeminiVoice {
  constructor({ fetcher = (...args) => globalThis.fetch(...args), now = Date.now } = {}) {
    this.fetcher = fetcher;
    this.now = now;
    this.cooldown = 0;
  }
  async generate(text, settings, key, signal) {
    signal.throwIfAborted();
    if (!key) throw new Error('Add a Gemini key in Connections.');
    if (this.cooldown > this.now()) throw new Error('Gemini speech is cooling down.');
    const result = await this.fetcher(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload(text, settings)),
    });
    if (!result.ok) {
      await result.body?.cancel();
      if (result.status === 429 || result.status === 503)
        this.cooldown = this.now() + retryMs(result.headers.get('retry-after'), this.now());
      throw new Error('Gemini speech returned ' + result.status + '.');
    }
    const data = await boundedJSON(result, 14000000);
    const item =
      data.steps
        ?.filter((s) => s.type === 'model_output')
        .flatMap((s) => s.content || [])
        .filter((c) => c.type === 'audio')
        .at(-1) || data.output_audio;
    if (typeof item?.data !== 'string') throw new Error('No audio in Gemini reply.');
    const audio = Buffer.from(item.data, 'base64');
    if (
      audio.length <= 44 ||
      audio.toString('ascii', 0, 4) !== 'RIFF' ||
      audio.toString('ascii', 8, 12) !== 'WAVE'
    )
      throw new Error('Invalid WAV from Gemini.');
    signal.throwIfAborted();
    return new Uint8Array(audio);
  }
}
module.exports = { GeminiVoice, payload, styles, engines, voices, retryMs };
