'use strict';
const { Worker, parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs'),
  path = require('node:path'),
  { createHash } = require('node:crypto');
const files = {
  'tokenizer.json': '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
  'tokenizer_config.json': 'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
  'model_quantized.onnx': 'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193',
};
function verify(name, b) {
  if (createHash('sha256').update(b).digest('hex') !== files[name]) throw Error('Invalid model digest');
  return b;
}
async function download(dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (fs.lstatSync(dir).isSymbolicLink()) throw Error('Unsafe model directory');
  for (const name of Object.keys(files)) {
    const f = path.join(dir, name);
    if (fs.existsSync(f) && fs.lstatSync(f).isFile() && fs.statSync(f).size < 120e6)
      try {
        verify(name, await fs.promises.readFile(f));
        continue;
      } catch {}
    const url =
      'https://huggingface.co/Xenova/multilingual-e5-small/resolve/761b726dd34fb83930e26aab4e9ac3899aa1fa78/' +
      (name.endsWith('onnx') ? 'onnx/' : '') +
      name;
    const res = await fetch(url, { signal: AbortSignal.timeout(240000) });
    if (!res.ok) throw Error('Model download failed.');
    const chunks = [];
    let length = 0;
    for await (const b of res.body) {
      length += b.length;
      if (length > 120e6) throw Error('Model too large');
      chunks.push(b);
    }
    const tmp = f + '.' + require('node:crypto').randomUUID();
    await fs.promises.writeFile(tmp, verify(name, Buffer.concat(chunks)), { flag: 'wx' });
    await fs.promises.rename(tmp, f);
  }
}
async function run() {
  const ort = require('onnxruntime-web/wasm'),
    { Tokenizer } = require('@huggingface/tokenizers');
  ort.env.wasm.numThreads = 1;
  const read = (n) => verify(n, fs.readFileSync(path.join(workerData.dir, n)));
  const tokenizer = new Tokenizer(
    JSON.parse(read('tokenizer.json')),
    JSON.parse(read('tokenizer_config.json')),
  );
  const model = await ort.InferenceSession.create(new Uint8Array(read('model_quantized.onnx')), {
    executionProviders: ['wasm'],
  });
  async function embed(text) {
    const ids = tokenizer.encode(text.slice(0, 600)).ids.slice(0, 128);
    const feed = {};
    for (const k of model.inputNames)
      feed[k] = new ort.Tensor(
        'int64',
        BigInt64Array.from(ids, (v) => BigInt(k === 'input_ids' ? v : k === 'attention_mask' ? 1 : 0)),
        [1, ids.length],
      );
    const o = (await model.run(feed))[model.outputNames[0]],
      v = new Float32Array(o.dims.at(-1));
    for (let i = 0; i < o.data.length; i++) v[i % v.length] += o.data[i];
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  }
  const vectors = new Map();
  let version = 0;
  parentPort.on('message', async ({ rows, id, q }) => {
    try {
      if (rows) {
        const current = ++version;
        vectors.clear();
        for (const [k, text] of rows) {
          const v = await embed('passage: ' + text);
          if (version !== current) return;
          vectors.set(k, v);
          await new Promise((r) => setImmediate(r));
        }
        parentPort.postMessage({ ready: true, count: vectors.size });
        return;
      }
      const v = await embed('query: ' + q),
        scores = [];
      for (const [k, a] of vectors) {
        let s = 0;
        for (let i = 0; i < a.length; i++) s += a[i] * v[i];
        if (s > 0.8) scores.push([k, s]);
      }
      parentPort.postMessage({ id, scores: scores.sort((a, b) => b[1] - a[1]).slice(0, 16) });
    } catch {
      parentPort.postMessage({ failed: true });
    }
  });
  parentPort.postMessage({ started: true });
}
class Semantic {
  constructor(dir, getRows) {
    this.state = 'Loading';
    this.seq = 0;
    this.pending = new Map();
    this.worker = new Worker(__filename, { workerData: { dir, e5: true } });
    this.reset = () => {
      this.state = 'Indexing';
      this.worker.postMessage({ rows: getRows() });
    };
    const fallback = () => {
      this.state = 'Offline fallback';
      for (const finish of this.pending.values()) finish(new Map());
    };
    this.worker.on('message', (m) => {
      if (m.failed) {
        fallback();
        this.worker.terminate();
        return;
      }
      if (m.started) this.reset();
      if (m.ready) this.state = 'Ready · ' + m.count;
      if (m.id) this.pending.get(m.id)?.(new Map(m.scores));
    });
    this.worker.on('error', fallback);
    this.worker.on('exit', fallback);
  }
  query(q) {
    if (!this.state.startsWith('Ready')) return new Map();
    return new Promise((resolve) => {
      const id = ++this.seq;
      const finish = (s) => {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(s);
      };
      const timer = setTimeout(() => finish(new Map()), 800);
      this.pending.set(id, finish);
      this.worker.postMessage({ id, q });
    });
  }
  close() {
    this.state = 'Offline fallback';
    for (const finish of this.pending.values()) finish(new Map());
    this.worker.terminate();
  }
}
if (workerData?.e5)
  run().catch((e) => {
    if (process.env.JARVIS_E5_TEST) console.error(e);
    parentPort.postMessage({ failed: true });
  });
module.exports = { download, Semantic };
