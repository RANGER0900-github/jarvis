'use strict';
// Keep the voice dry in the center. The early reflections are parallel and
// deliberately quiet to avoid smearing consonants or changing pitch.
function voiceGraph(context, source, mix) {
  const level = Math.min(1, Math.max(0, Number(mix) || 0));
  if (!level) {
    source.connect(context.destination);
    return;
  }
  const high = context.createBiquadFilter();
  high.type = 'highpass';
  high.frequency.value = 115 + level * 45;
  high.Q.value = 0.56;
  const clarity = context.createBiquadFilter();
  clarity.type = 'peaking';
  clarity.frequency.value = 3100;
  clarity.gain.value = level * 2;
  clarity.Q.value = 1;
  const compress = context.createDynamicsCompressor();
  compress.threshold.value = -13;
  compress.knee.value = 8;
  compress.ratio.value = 2.5;
  compress.attack.value = 0.006;
  compress.release.value = 0.14;
  source.connect(high).connect(clarity).connect(compress).connect(context.destination);
  const room = context.createConvolver(),
    rate = context.sampleRate;
  const impulse = context.createBuffer(1, Math.round(0.19 * rate), rate);
  const data = impulse.getChannelData(0);
  let noise = 13;
  for (let i = Math.round(0.013 * rate); i < data.length; i++) {
    noise = (Math.imul(1664525, noise) + 1013904223) >>> 0;
    data[i] = (noise / 2147483648 - 1) * Math.exp((-25 * i) / rate);
  }
  room.buffer = impulse;
  const wet = context.createGain();
  wet.gain.value = 0.14 * level;
  clarity.connect(room).connect(wet).connect(compress);
}
// Gemini supplies a full WAV without word timestamps. Estimate the split by
// phrase length, then snap to nearby low-energy intervals in the recording.
function measureClip(buffer, lines) {
  const pcm = buffer.getChannelData(0),
    rate = buffer.sampleRate,
    step = Math.round(rate * 0.02);
  const energy = [];
  for (let i = 0; i < pcm.length; i += step) {
    let sum = 0;
    for (let j = i; j < Math.min(i + step, pcm.length); j++) sum += pcm[j] * pcm[j];
    energy.push(Math.sqrt(sum / step));
  }
  const first = energy.findIndex((e) => e > 0.0025),
    last = energy.findLastIndex((e) => e > 0.0025);
  if (first < 0) throw new Error('Silent recording.');
  const start = Math.max(0, first - 3),
    end = Math.min(energy.length, last + 7);
  const weights = lines.map((t) => Math.max(1, t.length + 4)),
    total = weights.reduce((a, b) => a + b, 0);
  let sum = 0,
    previous = start;
  const times = weights.map((weight, index) => {
    const ideal = start + ((end - start) * sum) / total;
    sum += weight;
    if (!index) return 0;
    const radius = Math.min(24, (((end - start) * Math.min(weight, weights[index - 1])) / total) * 0.42);
    let best = Infinity,
      position = Math.round(ideal);
    for (let i = Math.max(previous + 1, Math.ceil(ideal - radius)); i < Math.min(end, ideal + radius); i++) {
      const score = energy[i] + (0.005 * Math.abs(i - ideal)) / Math.max(1, radius);
      if (score < best) {
        best = score;
        position = i;
      }
    }
    previous = position;
    return ((position - start) * step) / rate;
  });
  return { start: (start * step) / rate, duration: ((end - start) * step) / rate, times };
}
if (typeof module !== 'undefined') module.exports = { measureClip, voiceGraph };
