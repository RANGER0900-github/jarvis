'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const { Workspace } = require('../src/workspace');
const { plan, execute, routine } = require('../src/router');
const { Models, catalog } = require('../src/models');
const { handsFree } = require('../src/tasks');
const { Utilities } = require('../src/utilities');
const { Routing } = require('../src/providers');
const say = (s) => plan(s, 'gemini', 'hinglish');
function setup(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-v3-'));
  const workspace = new Workspace(dataDir);
  const utility = new Utilities({ dataDir });
  t.after(() => {
    utility.dispose();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const settings = { auto: true, profiles: {}, desktop: true, browser: true, language: 'hinglish' };
  const models = new Models({ settings, vault: { seal: (s) => s, open: (s) => s }, save() {} });
  for (const id of ['nvidia', 'gemini'])
    models.configure({ id, model: catalog[id].model, base: catalog[id].base, key: 'mock-' + id });
  const c = new AbortController();
  return { models, workspace, settings, utility, signal: c.signal, controller: c, confirm: async () => true };
}
const ok = () => Response.json({ choices: [{ message: { content: 'The comparison.' } }] });
test('Hinglish corrections, ordinals, reminders, screen reviews and local files', () => {
  for (const query of [
    'Nahi, doosra wala bajao',
    'Doosra wala',
    'play the second one',
    'play the second result',
    'नहीं दूसरा वाला बजाओ',
  ]) {
    const a = say(query).action;
    assert.equal(a.index, 2, query);
  }
  assert.equal(say('phir se chalao').action.op, 'resume');
  assert.equal(say('thoda volume kam kar do').action.mode, 'down');
  assert.equal(say('Is screen pe kya problem hai').scope, 'vision');
  assert.equal(say('save that summary as research.md').action.name, 'research.md');
  assert.equal(say('Yaad rakho ki mujhe short answers pasand hain').action.scope, 'preference');
  assert.equal(say('Create a Python file that sorts my downloads').action.name, 'main.py');
  const reminder = say('Kal subah nau baje meeting yaad dilana').action;
  assert.equal(reminder.text, 'meeting');
  assert.equal(new Date(reminder.dueAt).getHours(), 9);
  assert.ok(reminder.dueAt > Date.now());
});
test('notes and broken private requests stay on this PC even in Auto', async (t) => {
  const ctx = setup(t);
  t.mock.method(globalThis, 'fetch', async () => {
    throw Error('unintended disclosure');
  });
  await execute(say('meri private meeting ka note bana do'), ctx);
  assert.equal(ctx.utility.list()[0].text, 'meri private meeting');
  for (const s of [
    'new private meeting note for Sam',
    'meri baat yaad rakho please',
    'password is sensitive',
    'please dictate',
    'send my clipboard to ai',
    'ask nvidia ' + ('sk-' + 'q'.repeat(33)),
  ]) {
    assert.equal(say(s).scope, 'hint', s);
  }
  assert.equal(globalThis.fetch.mock.callCount(), 0);
});
test('multi-step requests validate permissions first and bind volume to verified video', async (t) => {
  const ctx = setup(t);
  const target = { id: 'example' };
  const steps = [],
    calls = [];
  ctx.progress = (s) => steps.push(s.label);
  ctx.browser = {
    run: async (a) => {
      calls.push(a);
      return { verified: true, evidence: 'fixture media clock', target, text: 'Done.' };
    },
  };
  const plan = say('YouTube par Kesariya bajao aur volume 30 percent kar do aur das minute baad rok dena');
  assert.equal(plan.steps.length, 3);
  assert.equal(handsFree(plan), false);
  assert.equal(handsFree(say('doosra wala')), true);
  ctx.settings.browser = false;
  await assert.rejects(execute(plan, ctx), /before starting/);
  assert.equal(calls.length, 0);
  ctx.settings.browser = true;
  await execute(plan, ctx);
  assert.equal(steps.length, 3);
  assert.equal(calls[1].target, target);
  assert.equal(calls[1].percent, 30);
  assert.equal(calls[2].duration, 600000);
  assert.equal(say('Play Yellow and set the volume to 30 percent').steps[1].scope, 'browser');
  assert.equal(say('pause it in ten minutes').action.duration, 600000);
});
test('unverified browser results and cancellation stop remaining steps', async (t) => {
  const ctx = setup(t);
  let n = 0;
  const plan = say('Play Yellow and set volume to 20 percent');
  ctx.browser = {
    run: async () => {
      n++;
      return { text: 'Please sign in.' };
    },
  };
  const r = await execute(plan, ctx);
  assert.equal(r.failed, true);
  assert.match(r.text, /step 1/);
  assert.equal(n, 1);
  ctx.browser.run = async () => {
    n++;
    ctx.controller.abort();
    return { verified: true, text: 'Playing' };
  };
  await assert.rejects(execute(plan, ctx), /aborted/);
  assert.equal(n, 2);
});
test('Auto stays on the same service and reviews the bounded objective and latest turn on failover', async (t) => {
  const ctx = setup(t),
    payloads = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    payloads.push([url, JSON.parse(init.body)]);
    return ok();
  });
  await execute(say('Compare OLED and LCD for battery life'), ctx);
  await execute(say('Which one should I buy?'), ctx);
  assert.ok(payloads.every(([url]) => url.startsWith(catalog.nvidia.base)));
  assert.equal(payloads[1][1].messages.length, 4);
  ctx.models.routing.record(ctx.settings.profiles.nvidia, 0, { status: 429, delay: 60000 }, 25);
  let preview;
  ctx.confirm = async (_, p) => {
    preview = p;
    return false;
  };
  await assert.rejects(execute(say('Explain this again'), ctx), /Cancelled/);
  assert.equal(payloads.length, 2);
  assert.match(preview, /Which one/);
  assert.match(preview, /Compare OLED/);
  assert.match(preview, /Redacted task brief/);
  assert.ok(preview.length < 2000);
  ctx.confirm = async () => true;
  await execute(say('Explain this again'), ctx);
  assert.equal(payloads[2][1].messages.at(-1).content, preview);
  ctx.models.switchProject();
  assert.equal(ctx.models.thread, null);
});
test('Fast selects latency-oriented models, local strategy blocks remote chats and agents', async (t) => {
  const ctx = setup(t),
    sent = [];
  ctx.settings.routingMode = 'fast';
  t.mock.method(globalThis, 'fetch', async (_, init) => {
    sent.push(JSON.parse(init.body).model);
    return ok();
  });
  await execute(say('Hello world, how are you?'), ctx);
  assert.equal(sent[0], 'gemini-3.1-flash-lite');
  ctx.settings.profiles.gemini.auto = false;
  await execute(say('Can I grow flowers in shade?'), ctx);
  assert.equal(sent[1], 'nvidia/nemotron-3.5-lightning-30b-a3b');
  ctx.settings.routingMode = 'local';
  await assert.rejects(execute(say('Tell me about tulips'), ctx), /loopback/);
  await assert.rejects(ctx.models.ask('blocked', { provider: 'nvidia' }), /loopback/);
  assert.equal(sent.length, 2);
  ctx.models.configure({ id: 'ollama', model: 'test', base: 'http://127.0.0.1:11434/v1' });
  assert.deepEqual(ctx.models.routing.order('debug code'), ['ollama']);
});
test('local-only entries and unrelated memories are excluded, including after restarting', (t) => {
  const { workspace: w } = setup(t);
  w.remember('project', 'Dashboard uses TypeScript');
  w.remember('global', 'Dentist appointment on Friday');
  w.remember('preference', 'Use short sentences');
  w.remember('project', 'Private lunar report', undefined, false, true);
  const again = new Workspace(path.dirname(w.root));
  assert.equal(again.context('Explain lunar eclipses'), '[preference] Use short sentences');
  assert.match(again.context('Dashboard styles'), /TypeScript/);
});
test('revision history is bounded, project-specific and reversible without overwriting newer work', (t) => {
  const { workspace: w } = setup(t),
    name = 'src/example.py';
  let file = w.read(name);
  for (let i = 0; i < 14; i++) file = w.save({ ...file, text: 'value = ' + i });
  assert.equal(w.versions(name).length, 10);
  const old = { ...file, id: w.versions(name)[0] };
  assert.equal(w.previous(old), 'value = 12');
  assert.throws(() => w.previous({ ...old, id: '../other.py' }));
  assert.equal(w.read(name).text, 'value = 13');
  w.select('Second', true);
  assert.throws(() => w.previous(old));
  assert.equal(w.versions(name).length, 0);
  w.select('Default');
  w.save({ ...file, text: w.previous(old) });
  assert.throws(() => w.save({ ...file, text: 'stale' }), /changed/);
  w.clearVersions(file);
  assert.equal(w.versions(name).length, 0);
  assert.equal(w.read(name).text, 'value = 12');
});
test('a routine is revalidated, has a project boundary and requires review', async (t) => {
  const ctx = setup(t);
  for (const s of [
    'ask gemini for secrets',
    'type text',
    'read my screen',
    'run routine focus',
    'close this tab',
    'write code in main.py to print 42',
  ])
    assert.throws(() => routine([s], 'english'));
  const lines = ['Open Notepad', 'Set a timer for 25 minutes'];
  ctx.workspace.updateRoutine({ project: 'Default', name: 'Focus', lines });
  const calls = [];
  ctx.desktop = {
    prepare: (a) => a,
    run: (a) => {
      calls.push(a);
      return { text: 'Notepad opened.' };
    },
  };
  ctx.uncover = async () => {};
  ctx.confirm = async (_, s) => {
    assert.match(s, /Notepad/);
    return false;
  };
  await assert.rejects(execute(say('run routine focus'), ctx), /Cancelled/);
  assert.equal(calls.length, 0);
  ctx.confirm = async () => true;
  await execute(say('Focus routine chalao'), ctx);
  assert.equal(calls.length, 1);
  assert.equal(ctx.utility.list().length, 1);
  ctx.workspace.select('Second', true);
  await assert.rejects(execute(say('run routine focus'), ctx), /Workspace/);
});
test('stress · 10,000 routing decisions across keys, faults and shared cooldowns', () => {
  let now = 100000;
  const profiles = {};
  for (const id of ['gemini', 'nvidia', 'openai', 'responses'])
    profiles[id] = { id, base: catalog[id].base, secret: id + '0', additional: [id + '1', id + '2'] };
  const router = new Routing({ profiles, provider: 'gemini' }, () => now);
  const counts = {};
  for (let i = 0; i < 10000; i++) {
    now += 250;
    const ids = router.order(['write code', 'compare ideas', 'plan', 'tell me more'][i % 4]);
    const p = profiles[ids[0]];
    assert.ok(p);
    const { cipher, index } = router.slot(p);
    assert.equal(cipher, p.id + index);
    counts[cipher] = (counts[cipher] || 0) + 1;
    const fault = i % 13 === 0;
    router.record(p, index, fault ? { status: 429, delay: 2000 } : null, 120);
    if (fault)
      for (const id of router.order('test')) assert.notEqual(router.group(profiles[id]), router.group(p));
  }
  assert.equal(
    Object.values(counts).reduce((a, b) => a + b),
    10000,
  );
});
test('stress · 1,000 isolated simulated chat completions, 20 in flight', async (t) => {
  const c = setup(t);
  t.mock.method(globalThis, 'fetch', async (url, o) => {
    const body = JSON.parse(o.body);
    assert.equal(body.messages.length, 2);
    const id = url.startsWith(catalog.gemini.base) ? 'gemini' : 'nvidia';
    assert.equal(o.headers.Authorization, 'Bearer mock-' + id);
    return Response.json({ choices: [{ message: { content: body.messages.at(-1).content } }] });
  });
  for (let batch = 0; batch < 50; batch++) {
    await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const text = 'job ' + (batch * 20 + i);
        const r = await c.models.ask(text, { provider: i % 2 ? 'gemini' : 'nvidia', isolated: true });
        assert.equal(r.text, text);
      }),
    );
  }
  assert.equal(globalThis.fetch.mock.callCount(), 1000);
  assert.equal(c.models.chats.size, 0);
});

test('NIM degraded Ultra uses Lightning once and never switches on ordinary 400 errors', async (t) => {
  const ctx = setup(t),
    calls = [];
  let detail = "Function id 'fixture': DEGRADED function cannot be invoked";
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.ok(url.startsWith(catalog.nvidia.base));
    const { model } = JSON.parse(init.body);
    calls.push(model);
    return model === catalog.nvidia.fast ? ok() : Response.json({ detail }, { status: 400 });
  });
  const item = say('ask nvidia how far away is the moon');
  const reply = await execute(item, ctx);
  assert.equal(reply.provider, 'nvidia');
  assert.match(reply.detail, /Lightning/i);
  assert.deepEqual(calls, [catalog.nvidia.model, catalog.nvidia.fast]);
  assert.equal(ctx.settings.profiles.nvidia.model, catalog.nvidia.model);
  detail = 'bad format';
  await assert.rejects(execute(item, ctx), /400/);
  assert.equal(calls.length, 3);
});
test('named chat retries a temporary 503 once on the same provider after cooldown', async (t) => {
  const ctx = setup(t),
    calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(url);
    return calls.length === 1 ? new Response('', { status: 503, headers: { 'retry-after': '1' } }) : ok();
  });
  const reply = await execute(say('ask gemini how far is Mars'), ctx);
  assert.equal(reply.provider, 'gemini');
  assert.equal(calls.length, 2);
  assert.equal(calls[0], calls[1]);
});
test('cancel stops a named chat during the server cooldown', async (t) => {
  const ctx = setup(t);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response('', { status: 503 });
  });
  ctx.route = (label) => {
    if (label.includes('retrying')) ctx.controller.abort();
  };
  await assert.rejects(execute(say('ask gemini explain Mars'), ctx), { name: 'AbortError' });
  assert.equal(calls, 1);
});
