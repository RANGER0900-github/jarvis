'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const { PassThrough } = require('node:stream');
const { EventEmitter } = require('node:events');
const fs = require('node:fs/promises');
const path = require('node:path');
const { askAgent, detectAgents, listCodexThreads } = require('../src/agents');

const id = '0199a213-81c0-7800-8aa1-bbab2a035a53';
const session = '20260225_143052_a1b2c3';

async function workspace(t) {
  const dir = await fs.mkdtemp(path.join(process.cwd(), 'test-agents-'));
  const { PATH, CODEX_HOME } = process.env;
  t.after(async () => {
    process.env.PATH = PATH;
    if (CODEX_HOME === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = CODEX_HOME;
    await fs.rm(dir, { recursive: true, force: true });
  });
  process.env.PATH = dir;
  process.env.CODEX_HOME = dir;
  for (const provider of ['codex', 'hermes']) {
    await fs.writeFile(path.join(dir, provider + (process.platform === 'win32' ? '.exe' : '')), '', {
      mode: 0o700,
    });
  }
  return dir;
}

function fixture(t, events, exitCode = 0) {
  const calls = [];
  t.mock.method(childProcess, 'spawn', (file, args, opts) => {
    const call = { file, args, opts, input: '' };
    calls.push(call);
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.stdin.on('data', (part) => {
      call.input += part;
    });
    child.stdin.on('end', () => {
      if (events === null) return;
      child.stderr.end('private diagnostic');
      for (const event of events) child.stdout.write(JSON.stringify(event) + '\r\n');
      child.stdout.end();
      child.emit('close', exitCode);
    });
    return child;
  });
  return calls;
}

test('locates local agents and lists only the latest Codex titles on request', async (t) => {
  const dataDir = await workspace(t);
  assert.deepEqual(await detectAgents(), { codex: true, hermes: true });
  assert.deepEqual(await listCodexThreads(), []);
  const lines = [
    'partial row',
    JSON.stringify({ id, thread_name: 'old' }),
    JSON.stringify({ id: '--invalid', thread_name: 'bad' }),
    JSON.stringify({ id, thread_name: 'New\nname', other: 'private' }),
  ];
  await fs.writeFile(path.join(dataDir, 'session_index.jsonl'), lines.join('\n'));
  assert.deepEqual(await listCodexThreads(), [{ id, title: 'New name' }]);
});

test('Codex round trip uses stdin, structured final messages and read-only resume by UUID', async (t) => {
  const dataDir = await workspace(t);
  const calls = fixture(t, [
    { type: 'thread.started', thread_id: id },
    { type: 'item.completed', item: { type: 'reasoning', text: 'private' } },
    { type: 'item.completed', item: { type: 'command_execution', aggregated_output: 'private' } },
    { type: 'item.completed', item: { type: 'agent_message', phase: 'commentary', text: 'pending' } },
    { type: 'item.completed', item: { type: 'agent_message', phase: 'final_answer', text: 'Ready' } },
    { type: 'turn.completed' },
  ]);
  const prompt = 'What does "A & B" mean?\n— Ω';
  const opts = { provider: 'codex', dataDir, prompt, model: 'gpt-5.4' };
  const first = await askAgent(opts);
  assert.deepEqual(first, { text: 'Ready', threadId: id });
  await askAgent({ ...opts, threadId: first.threadId });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].args.includes('resume'), false);
  assert.deepEqual(calls[1].args.slice(-3), ['resume', id, '-']);
  for (const { opts, args, input } of calls) {
    assert.equal(opts.shell, false);
    assert.equal(opts.cwd, path.join(dataDir, 'agent-workspace'));
    assert.ok(input.endsWith(prompt));
    assert.equal(args.includes(prompt), false);
    assert.equal(args[args.indexOf('--sandbox') + 1], 'read-only');
    assert.equal(args[args.indexOf('--model') + 1], 'gpt-5.4');
    assert.ok(args.includes('features.shell_tool=false'));
    assert.ok(args.includes('mcp_servers={}'));
  }
});

test('Hermes consumes terminal result, supports continuity and leaves model selection to CLI', async (t) => {
  const dataDir = await workspace(t);
  const calls = fixture(t, [
    { type: 'text', text: 'partial' },
    { type: 'tool_result', output: 'private' },
    { type: 'result', session_id: session, exit_code: 0, text: 'All done' },
  ]);
  const result = await askAgent({ provider: 'hermes', dataDir, prompt: 'hello', threadId: session });
  assert.deepEqual(result, { text: 'All done', threadId: session });
  assert.deepEqual(calls[0].args, [
    'chat',
    '--query-file',
    '-',
    '--format',
    'stream-json',
    '--toolsets',
    'clarify',
    '--resume',
    session,
  ]);
});

test('rejects flags and malformed identifiers before starting an agent', async (t) => {
  const calls = fixture(t, []);
  for (const opts of [
    { provider: 'unknown' },
    { model: '--invalid' },
    { threadId: '--last' },
    { provider: 'hermes', threadId: '../other' },
    { provider: 'hermes', threadId: 'latest' },
    { prompt: '' },
    { model: 'x\ny' },
  ]) {
    await assert.rejects(askAgent({ provider: 'codex', prompt: 'hello', ...opts }));
  }
  assert.equal(calls.length, 0);
});

test('discards incomplete replies and redacts diagnostics', async (t) => {
  const dataDir = await workspace(t);
  const opts = { provider: 'codex', dataDir, prompt: 'hello' };
  fixture(t, [
    { type: 'thread.started', thread_id: id },
    { type: 'item.completed', item: { type: 'agent_message', text: 'partial' } },
  ]);
  await assert.rejects(askAgent(opts), /complete reply/);
  fixture(t, [{ type: 'error', message: '401 private diagnostic' }], 1);
  await assert.rejects(
    askAgent(opts),
    (error) => /codex login/.test(error.message) && !/private/.test(error.message),
  );
});

test('cancels pending and already aborted requests', async (t) => {
  const dataDir = await workspace(t);
  const calls = fixture(t, null);
  const controller = new AbortController();
  const opts = { provider: 'hermes', dataDir, prompt: 'hello', signal: controller.signal };
  const result = askAgent(opts);
  while (calls.length === 0) await new Promise((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(result, { name: 'AbortError' });
  await assert.rejects(askAgent(opts), { name: 'AbortError' });
  assert.equal(calls.length, 1);
});
