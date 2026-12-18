'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Workspace, relativeName } = require('../src/workspace');
const { plan, execute } = require('../src/router');
const { roman, reply } = require('../src/language');
const { spoken } = require('../ui/hinglish');
const { Models, describe, hasGemini, gate, catalog } = require('../src/models');
const { Routing, imports, importKeys, validatePool } = require('../src/providers');
const { GeminiVoice, payload, engines, retryMs } = require('../src/voice-api');
const { measureClip } = require('../ui/dsp');

const vault = {
  seal: (s) => Buffer.from(s).toString('base64'),
  open: (s) => Buffer.from(s, 'base64').toString(),
};
function ctx(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-verify-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const settings = { profiles: {}, provider: 'offline', auto: false };
  const models = new Models({ settings, vault, save() {}, agents: {} });
  const workspace = new Workspace(dir);
  return {
    settings,
    models,
    workspace,
    dir,
    signal: new AbortController().signal,
    confirm: async () => true,
  };
}
const profile = (id, key = 'fake') => ({ id, key, base: catalog[id].base, model: catalog[id].model });
const answer = (text) => Response.json({ choices: [{ message: { content: text } }] });

test('Hindi is romanized before captions, including common music recognition errors', () => {
  assert.equal(spoken('जार्विस यूट्यूब पर गाना बचाओ'), 'YouTube par gaana bajao');
  assert.equal(spoken('पाँच मिनट का टाइम लगाओ'), 'paanch minute ka timer lagao');
  assert.equal(roman('मेरे पास १२ मिनट हैं।'), 'mere paas 12 minute hain.');
  assert.doesNotMatch(roman('धन्यवाद, आप कैसे हैं? क्या समय हुआ है?'), /\p{Script=Devanagari}/u);
  assert.equal(reply('Playing Yellow on YouTube.'), 'YouTube par Yellow chal raha hai.');
  assert.equal(reply('Timer set for 5 minutes.'), '5 minutes ka timer laga diya.');
});
test('Hinglish and English commands route to the same on-device actions', () => {
  const run = (line) => plan(line, 'nvidia', 'hinglish');
  const song = run('Jarvis, YouTube par gaana bajao');
  assert.equal(song.scope, 'browser');
  assert.equal(song.action.query, 'Hindi songs');
  assert.equal(run('YouTube par Arijit Singh ka gaana bajao').action.query, 'Arijit Singh');
  assert.equal(run('Tum hi ho YouTube pe bajao').action.query, 'Tum hi ho');
  assert.equal(run('Paanch minute ka timer lagao').action.duration, 300000);
  assert.equal(run('मेरी स्क्रीन पढ़ो').action.op, 'read');
  assert.equal(run('Screen dekho').scope, 'vision');
  assert.equal(run('नोटपैड खोलो').action.op, 'launch');
  assert.equal(run('Google par weather search karo').action.query, 'weather');
  assert.equal(run('Abhi kitne baje hain').action.kind, 'clock');
  assert.equal(run('Switch to tab two').scope, 'browser');
  assert.equal(run('Remember globally use metric units').action.scope, 'global');
  assert.equal(run('Ask NVIDIA how to write JS').provider, 'nvidia');
  assert.equal(run('Is project ke liye yaad rakho blue sky').action.scope, 'project');
});
test('Charon uses the beta interaction envelope, voice style, exact script and WAV output', async () => {
  const body = payload('Hello <short pause> Jarvis', {
    language: 'hinglish',
    tone: 'alert',
    direction: 'Pause gently.',
  });
  assert.equal(body.model, 'gemini-3.8-flash-lite-tts');
  assert.equal(body.generation_config.speech_config[0].voice, 'Charon');
  assert.equal(body.input[0].content[0].text, 'Hello <short pause> Jarvis');
  assert.match(body.input[0].content[0].annotations[0].style, /urgent.*hi-IN.*Pause gently/);
  assert.equal(body.response_format.sample_rate, 24000);
  assert.equal(body.store, false);
  const fake = Buffer.alloc(90);
  fake.write('RIFF');
  fake.write('WAVE', 8);
  const voice = new GeminiVoice({
    fetcher: async (url, init) => {
      assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/interactions');
      assert.equal(init.redirect, 'error');
      assert.equal(init.headers['x-goog-api-key'], 'demo');
      const req = JSON.parse(init.body);
      assert.equal(req.model, engines[1]);
      assert.equal(req.generation_config.speech_config[0].voice, 'Puck');
      return Response.json({
        steps: [{ type: 'model_output', content: [{ type: 'audio', data: fake.toString('base64') }] }],
      });
    },
  });
  const audio = await voice.generate(
    'hello',
    { ttsModel: engines[1], speaker: 'Puck' },
    'demo',
    new AbortController().signal,
  );
  assert.deepEqual(Buffer.from(audio), fake);
});
test('speech honors Retry-After, prevents replay during cooldown and accepts cancellation', async () => {
  let count = 0,
    now = 50;
  const voice = new GeminiVoice({
    now: () => now,
    fetcher: async () => {
      count++;
      return new Response('', { status: 429, headers: { 'Retry-After': '30' } });
    },
  });
  const c = new AbortController(),
    read = () => voice.generate('test', {}, 'demo', c.signal);
  await assert.rejects(read, /429/);
  await assert.rejects(read, /cooling/);
  assert.equal(count, 1);
  now += 31000;
  c.abort();
  await assert.rejects(read, /abort/i);
  assert.equal(count, 1);
  assert.equal(retryMs('Thu, 01 Jan 1970 00:02:00 GMT', 0), 120000);
});
test('speech timing trims edges, finds a silence between phrases and detects empty output', () => {
  const signal = new Float32Array(3000);
  const buf = { sampleRate: 1000, getChannelData: () => signal };
  assert.throws(() => measureClip(buf, ['Silent']), /Silent/);
  signal.fill(0.1, 400, 1370);
  signal.fill(0.1, 1560, 2510);
  const result = measureClip(buf, ['First', 'Other']);
  assert.ok(result.start > 0 && result.duration < 3);
  assert.ok(result.times[1] + result.start >= 1.37 && result.times[1] + result.start <= 1.56);
});
test('key import is explicit, allowlisted, origin-bound and never reads unrelated values', () => {
  const env = {
    NVIDIA_API_KEY: 'a',
    NVIDIA_API_KEY_2: 'b',
    get SECRET() {
      throw Error('unexpected');
    },
  };
  const input = profile('nvidia', 'manual');
  assert.deepEqual(imports('nvidia', env), ['NVIDIA_API_KEY', 'NVIDIA_API_KEY_2']);
  assert.equal(importKeys(input, catalog, env).key, 'manual');
  assert.equal(importKeys({ ...input, importEnvironment: true }, catalog, env).key, 'a\nb');
  assert.throws(
    () => importKeys({ ...input, importEnvironment: true, base: 'https://wrong.example' }, catalog, env),
    /official/,
  );
  assert.deepEqual(validatePool('a\na\nb'), ['a', 'b']);
  assert.throws(() => validatePool('secret with spaces'), /spaces/);
});
test('Gemini gates new API profiles and fixed endpoints cannot redirect their credentials', (t) => {
  const { models, settings } = ctx(t);
  assert.throws(() => gate(settings.profiles, profile('nvidia')), /Gemini/);
  assert.throws(() => models.configure(profile('gemini', '')), /at least/);
  assert.throws(
    () => models.configure({ ...profile('gemini'), base: 'https://foreign.example' }),
    /official/,
  );
  models.configure(profile('gemini', 'sensitive-a\nsensitive-b'));
  assert.ok(hasGemini(settings.profiles));
  gate(settings.profiles, profile('nvidia'));
  const view = describe(settings.profiles);
  assert.equal(view.find((x) => x.id === 'gemini').keyCount, 2);
  assert.ok(!JSON.stringify(view).includes('sensitive-'));
  for (const cipher of [settings.profiles.gemini.secret, ...settings.profiles.gemini.additional])
    assert.ok(!JSON.stringify(view).includes(cipher));
  settings.cloudVoice = settings.auto = true;
  models.reset('gemini', true);
  assert.equal(settings.auto, false);
  assert.equal(settings.cloudVoice, false);
});
test('NVIDIA discovers shared models for two keys, balances turns and reserves credentials for its own host', async (t) => {
  const { models } = ctx(t),
    keys = [];
  const cfg = profile('nvidia', 'first\nsecond');
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    assert.ok(url.startsWith('https://integrate.api.nvidia.com/v1/'));
    keys.push(o.headers.Authorization);
    if (url.endsWith('/models'))
      return Response.json({
        data: [{ id: 'nvidia/nemotron-3-ultra-550b-a55b' }, { id: o.headers.Authorization }],
      });
    return answer('ok');
  });
  assert.deepEqual(await models.list(cfg), ['nvidia/nemotron-3-ultra-550b-a55b']);
  models.configure(cfg);
  await models.ask('first');
  await models.ask('second');
  assert.deepEqual(keys, ['Bearer first', 'Bearer second', 'Bearer first', 'Bearer second']);
});
test('Auto routes after throttling, pauses the entire origin and does not resend chat history to a different service', async (t) => {
  const c = ctx(t),
    seen = [];
  c.models.configure(profile('gemini'));
  c.models.configure(profile('nvidia', 'a\nb'));
  c.settings.auto = true;
  let now = 80000;
  c.models.routing = new Routing(c.settings, () => now);
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const host = new URL(url).hostname;
    seen.push([host, JSON.parse(opts.body).messages]);
    if (host.includes('nvidia')) return new Response('', { status: 429, headers: { 'retry-after': '42' } });
    return answer('ok');
  });
  const result = await execute(plan('Explain an ecosystem', 'nvidia'), c);
  assert.equal(result.provider, 'gemini');
  assert.equal(seen.length, 2);
  assert.equal(seen[1][1].length, 2);
  assert.equal(c.models.routing.remaining(c.settings.profiles.nvidia), 42000);
  await execute(plan('Explain this again', 'nvidia'), c);
  assert.equal(seen.length, 3);
  await assert.rejects(execute(plan('Ask NVIDIA to compare two concepts', 'nvidia'), c), /cooling/);
  assert.equal(seen.length, 3);
  now += 43000;
  assert.equal(c.models.routing.remaining(c.settings.profiles.nvidia), 0);
});
test('Auto prioritizes code and planning agents, skips excluded profiles, requires approval and never retries an issued agent call', async (t) => {
  const c = ctx(t);
  let count = 0;
  c.models.configure(profile('gemini'));
  c.models.configure({ id: 'codex' });
  c.models.configure({ id: 'hermes' });
  c.settings.auto = true;
  assert.equal(c.models.routing.order('Debug my JavaScript function')[0], 'codex');
  assert.equal(c.models.routing.order('Plan this task')[0], 'hermes');
  c.models.agents.askAgent = async () => {
    count++;
    throw Object.assign(new Error('limit'), { status: 429 });
  };
  c.confirm = async () => false;
  await assert.rejects(execute(plan('Debug my code', 'gemini'), c), /Cancelled/);
  assert.equal(count, 0);
  c.confirm = async () => true;
  await assert.rejects(execute(plan('Debug my code', 'gemini'), c), /limit/);
  assert.equal(count, 1);
  assert.ok(!c.models.routing.order('code').includes('codex'));
  c.settings.profiles.hermes.auto = false;
  assert.deepEqual(c.models.routing.order('code'), ['gemini']);
});
test('preferences and global notes persist while project memories and chat context remain separate', (t) => {
  const c = ctx(t),
    w = c.workspace;
  w.remember('global', 'My name is Sam');
  w.remember('preference', 'Use short examples');
  w.remember('project', 'Orchard uses TypeScript');
  w.remember('project', 'Orchard uses TypeScript');
  assert.equal(w.memories().length, 3);
  const a = new Workspace(c.dir);
  assert.match(a.context('Orchard'), /TypeScript/);
  const entry = a.items('project')[0];
  a.remember('project', 'Use Go', entry.id);
  assert.match(a.context('Go'), /Use Go/);
  a.select('North', true);
  assert.doesNotMatch(a.context('north'), /TypeScript|Use Go/);
  assert.match(a.context('north'), /Sam/);
  assert.match(a.context('north'), /short examples/);
  assert.throws(() => a.remember('global', 'password: example'), /password/);
  a.select('default');
  a.remember('project', '', entry.id, true);
  assert.equal(a.items('project').length, 0);
  c.models.configure({ id: 'hermes', session: 'a1' });
  c.models.chats.set('custom', [{}]);
  c.models.switchProject();
  assert.equal(c.settings.profiles.hermes.session, '');
  assert.equal(c.models.chats.size, 0);
});
test('memory is optional, bounded and visible before any provider receives it', async (t) => {
  const c = ctx(t),
    seen = [];
  c.models.configure(profile('gemini'));
  c.workspace.remember('preference', 'Short examples');
  t.mock.method(globalThis, 'fetch', async (_, o) => {
    seen.push(JSON.parse(o.body));
    return answer('OK');
  });
  const item = plan('What is gravity?', 'gemini');
  await execute(item, c);
  assert.doesNotMatch(JSON.stringify(seen[0]), /Short examples/);
  c.settings.useMemory = true;
  c.confirm = async (_, excerpt) => {
    assert.match(excerpt, /Short examples/);
    return false;
  };
  await assert.rejects(execute(item, c), /Cancelled/);
  assert.equal(seen.length, 1);
  c.confirm = async () => true;
  await execute(item, c);
  assert.match(seen[1].messages[0].content, /Short examples/);
  for (let i = 0; i < 15; i++) c.workspace.remember('global', i + '_' + 'X'.repeat(520));
  assert.ok(c.workspace.context('gravity').length <= 3000);
});
test('file names, stale edits, outside links and unsupported extensions are rejected', (t) => {
  const { workspace: w, dir } = ctx(t);
  for (const bad of [
    '../top.js',
    'C:/etc.py',
    'con.txt',
    'aux.js',
    'evil.bat',
    'out.txt:alternate',
    'a/b/../../foo.js',
    '.env',
    '/x.txt',
    'file.exe',
    'run.cmd',
  ])
    assert.throws(() => relativeName(bad), undefined, bad);
  const file = w.read('src/hello.js');
  assert.equal(file.version, null);
  assert.deepEqual(w.list(), []);
  const saved = w.save({ ...file, text: 'test' });
  assert.equal(saved.text, 'test');
  assert.throws(() => w.save({ ...file, text: 'old draft' }), /changed/);
  assert.deepEqual(w.list(), ['src/hello.js']);
  w.select('Other', true);
  assert.throws(() => w.save({ ...saved, text: 'wrong project' }), /project changed/);
  const outside = path.join(dir, 'outside');
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, path.join(w.folder(), 'linked'), 'junction');
  assert.throws(() => w.read('linked/test.py'), /link/);
  assert.deepEqual(w.list(), []);
});
test('code generation requires approval before upload and write, strips Markdown and never executes the code', async (t) => {
  const c = ctx(t);
  c.models.configure(profile('gemini'));
  const item = plan('Write code in src/main.js to print the sum', 'gemini');
  let count = 0;
  const code = 'throw new Error("This must never execute")';
  t.mock.method(globalThis, 'fetch', async (_, o) => {
    count++;
    assert.match(JSON.parse(o.body).messages.at(-1).content, /print the sum/);
    return answer('\x60\x60\x60js\n' + code + '\n\x60\x60\x60');
  });
  c.confirm = async () => false;
  await assert.rejects(execute(item, c), /Cancelled/);
  assert.equal(count, 0);
  c.confirm = async (msg) => msg.includes('Send this code');
  await assert.rejects(execute(item, c), /Cancelled/);
  assert.equal(count, 1);
  assert.deepEqual(c.workspace.list(), []);
  const checks = [];
  c.confirm = async (msg, text) => {
    checks.push(text);
    return true;
  };
  await execute(item, c);
  assert.equal(checks.length, 2);
  assert.equal(checks[1], code + '\n');
  assert.equal(c.workspace.read('src/main.js').text, code + '\n');
  assert.equal(c.models.chats.size, 0);
  await assert.rejects(execute(item, c), /already exists/);
  assert.equal(count, 2);
});
test('editing an existing file previews the old contents and rechecks before committing', async (t) => {
  const c = ctx(t);
  c.models.configure(profile('gemini'));
  const original = c.workspace.save({ ...c.workspace.read('a.py'), text: 'print(1)' });
  t.mock.method(globalThis, 'fetch', async () => answer('print(2)'));
  const item = plan('edit a.py to print two', 'gemini');
  c.confirm = async (msg, text) => {
    if (msg.startsWith('Send')) assert.match(text, /print\(1\)/);
    else c.workspace.save({ ...original, text: 'external change' });
    return true;
  };
  await assert.rejects(execute(item, c), /changed/);
  assert.equal(c.workspace.read('a.py').text, 'external change');
});
