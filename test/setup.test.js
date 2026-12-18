'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Setup, migrate, selectVoice, links } = require('../src/setup');
const { catalog } = require('../src/models');

function fixture(old = {}) {
  const p = {
    setup: false,
    speaker: 'Charon',
    language: 'english',
    miniPanel: true,
    provider: 'offline',
    profiles: {},
    ...old,
  };
  migrate(p);
  const checked = [];
  const models = {
    agents: { detectAgents: async () => ({ codex: true, hermes: false }) },
    vault: {
      seal: (key) => 'encrypted-' + Buffer.from(key).toString('base64'),
      open: (secret) => Buffer.from(secret.slice(10), 'base64').toString(),
    },
    inventory: async (c) => {
      checked.push(c.id);
      return [catalog[c.id].model || 'local-llm'];
    },
  };
  const save = (next) => {
    for (const k of Object.keys(p)) delete p[k];
    Object.assign(p, next);
  };
  const wizard = new Setup(p, models, save);
  return { p, models, save, wizard, checked, first: () => wizard.run({ op: 'next', key: 'example-gemini' }) };
}
test('new profiles require Gemini and one distinct configured provider', async () => {
  const { p, wizard, first, checked } = fixture();
  assert.equal(wizard.state().provider, 'nvidia');
  await assert.rejects(wizard.run({ op: 'next' }), /API key/);
  await assert.rejects(wizard.run({ op: 'next', key: 'nvapi-placeholder' }), /different provider/);
  assert.equal((await first()).step, 1);
  for (const provider of ['gemini', 'offline', '__proto__', 'bogus'])
    await assert.rejects(wizard.run({ op: 'next', provider }), /second provider/);
  await assert.rejects(wizard.run({ op: 'next', provider: 'nvidia' }), /API key/);
  await assert.rejects(
    wizard.run({ op: 'next', provider: 'nvidia', key: 'example-key', model: 'example-key' }),
    /credentials/,
  );
  assert.equal((await wizard.run({ op: 'next', provider: 'nvidia', key: 'example-nvidia' })).step, 2);
  assert.deepEqual(checked, ['gemini', 'nvidia']);
  assert.doesNotMatch(JSON.stringify(wizard.state()), /encrypted-|example-/);
  assert.doesNotMatch(JSON.stringify(p), /example-(gemini|nvidia)/);
  assert.equal(p.setup, false);
  await wizard.run({ op: 'next' });
  await wizard.run({ op: 'next', mic: false });
  assert.equal(p.setup, true);
  assert.equal(p.provider, 'nvidia');
  assert.equal(p.profiles.nvidia.model, catalog.nvidia.model);
  assert.equal(p.wizard, undefined);
  assert.equal(p.mic, false);
  assert.equal(p.speaker, 'Charon');
  assert.equal(p.hinglishSpeaker, 'Charon');
  await assert.rejects(wizard.run({ op: 'reset' }), /unavailable/);
});
test('back and reset remove staged keys and retain an upgraded profile', async () => {
  const { wizard, p, first } = fixture({
    setup: true,
    speaker: 'Orus',
    profiles: { codex: { id: 'codex' } },
    mic: false,
    startup: true,
  });
  assert.equal(wizard.state().upgrading, true);
  assert.equal(wizard.state().mic, false);
  assert.equal(wizard.state().startup, true);
  await first();
  await wizard.run({ op: 'next', provider: 'codex' });
  assert.equal((await wizard.run({ op: 'back' })).step, 1);
  await wizard.run({ op: 'reset' });
  assert.equal(p.wizard, null);
  assert.deepEqual(p.profiles, { codex: { id: 'codex' } });
  assert.equal(wizard.state().step, 0);
});
test('CLI discovery, local servers, missing models and optional custom authentication', async () => {
  const { wizard, first, models } = fixture();
  await first();
  await assert.rejects(wizard.run({ op: 'next', provider: 'hermes' }), /not found/);
  await assert.rejects(
    wizard.run({ op: 'next', provider: 'ollama', base: 'https://example.org/v1' }),
    /localhost/,
  );
  models.inventory = async () => ['model-x', 'model-y'];
  const input = { op: 'next', provider: 'ollama', base: catalog.ollama.base };
  assert.deepEqual((await wizard.run(input)).models, ['model-x', 'model-y']);
  assert.equal(wizard.state().step, 1);
  assert.equal((await wizard.run({ ...input, model: 'model-y' })).step, 2);
  await wizard.run({ op: 'back' });
  await assert.rejects(
    wizard.run({ op: 'next', provider: 'custom', base: 'http://example.org/v1', model: 'abc' }),
    /HTTPS/,
  );
  await assert.rejects(
    wizard.run({ op: 'next', provider: 'custom', base: 'https://example.org/v1' }),
    /model ID/,
  );
  assert.equal(
    (await wizard.run({ op: 'next', provider: 'custom', base: 'https://example.org/v1', model: 'abc' })).step,
    2,
  );
});
test('failed discovery, double clicks, key storage and write failures never advance a step', async () => {
  const { wizard, models, p, first } = fixture();
  models.vault.seal = () => {
    throw Error('No encryption');
  };
  await assert.rejects(first(), /encryption/);
  models.vault.seal = () => 'cipher';
  models.inventory = async () => {
    throw Error('Timed out');
  };
  await assert.rejects(first(), /Timed out/);
  let resolve;
  models.inventory = () => new Promise((r) => (resolve = r));
  const request = first();
  await assert.rejects(first(), /unavailable/);
  wizard.persist = () => {
    throw Error('Disk full');
  };
  resolve([catalog.gemini.model]);
  await assert.rejects(request, /Disk full/);
  assert.equal(wizard.state().step, 0);
  assert.equal(p.wizard, undefined);
});
test('migration retains active profiles and voice edits stay language-specific', () => {
  const { p } = fixture({
    setup: true,
    profiles: {
      gemini: { id: 'gemini', base: catalog.gemini.base, secret: 'cipher' },
      ollama: { id: 'ollama', model: 'abc' },
    },
    speaker: 'Zephyr',
  });
  assert.equal(p.setup, true);
  assert.equal(p.hinglishSpeaker, 'Zephyr');
  selectVoice(p, { language: 'hinglish', speaker: 'Kore' });
  selectVoice(p, { language: 'english' });
  assert.equal(p.speaker, 'Zephyr');
  selectVoice(p, { language: 'hinglish' });
  assert.equal(p.speaker, 'Kore');
});
test('draft recovery repairs missing dependencies and does not enable the microphone', () => {
  const { wizard, p } = fixture({
    wizard: { step: 3, provider: 'invalid', mic: true, language: 'invalid', englishSpeaker: 'unknown' },
  });
  assert.equal(wizard.state().step, 0);
  assert.equal(wizard.state().provider, 'nvidia');
  assert.equal(wizard.state().englishSpeaker, 'Charon');
  assert.equal(p.setup, false);
});
test('setup help links use fixed HTTPS destinations', () => {
  for (const [id, url] of Object.entries(links)) {
    assert.ok(Object.hasOwn(catalog, id));
    assert.equal(new URL(url).protocol, 'https:');
  }
});
