'use strict';
function frame(el, label) {
  const w = el.videoWidth || el.width,
    h = el.videoHeight || el.height;
  if (!w || !h || w * h > 60000000) throw Error('Unsupported dimensions.');
  const scale = Math.min(1, 1360 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = w * scale;
  c.height = h * scale;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(el, 0, 0, c.width, c.height);
  return { label, url: c.toDataURL('image/jpeg', 0.84) };
}
async function decode({ bytes, type, question }) {
  const data = new Uint8Array(bytes);
  if (type === 'application/pdf') {
    const pdf = await import('/node_modules/pdfjs-dist/build/pdf.min.mjs');
    pdf.GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs';
    const doc = await pdf.getDocument({
      data,
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: true,
      stopAtErrors: true,
    }).promise;
    let text = '';
    const frames = [];
    for (let i = 1; i <= Math.min(doc.numPages, 60) && text.length < 65000; i++) {
      const page = await doc.getPage(i);
      const line = (await page.getTextContent()).items
        .map((x) => x.str)
        .join(' ')
        .trim();
      if (line) text += '\n\nPage ' + i + '\n' + line.slice(0, 8000);
      else if (frames.length < 4) {
        const canvas = document.createElement('canvas'),
          base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 1250 / Math.max(base.width, base.height) });
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        await page.render({ canvas, viewport }).promise;
        frames.push(frame(canvas, 'Page ' + i));
      }
      page.cleanup();
    }
    if ((doc.numPages > 60 || text.length >= 65000) && text)
      text += '\n[Preview limited to the first 60 pages or 65,000 characters.]';
    return { text, frames };
  }
  const blob = new Blob([data], { type });
  if (type.startsWith('image')) return { frames: [frame(await createImageBitmap(blob), 'Attached image')] };
  const v = document.createElement('video');
  v.muted = true;
  const wait = (name) =>
    new Promise((resolve, reject) => {
      v['on' + name] = resolve;
      v.onerror = () => reject(Error('Unsupported media codec.'));
    });
  const ready = wait('loadeddata');
  v.src = URL.createObjectURL(blob);
  await ready;
  if (!Number.isFinite(v.duration)) throw Error('Select a finite video.');
  const time = question?.match(/\b(\d{1,3}):([0-5]\d)\b/);
  const t = time ? +time[1] * 60 + Number(time[2]) : 0;
  if (t >= v.duration) throw Error('Timestamp outside video.');
  const frames = [],
    n = time ? 3 : Math.min(12, Math.ceil(v.duration));
  for (let i = 0; i < n; i++) {
    const s = Math.max(0, Math.min(v.duration - 0.01, time ? t + i - 1 : (v.duration * (i + 0.5)) / n));
    const seek = wait('seeked');
    v.currentTime = s;
    await seek;
    frames.push(frame(v, 'Timestamp ' + s.toFixed(2) + ' seconds'));
  }
  return { frames };
}
window.jarvis.listen(async (name, arg) => {
  if (name !== 'decode') return;
  try {
    await window.jarvis.call('decoded', await decode(arg));
  } catch (e) {
    await window.jarvis.call('decoded', { error: e.message });
  }
});
