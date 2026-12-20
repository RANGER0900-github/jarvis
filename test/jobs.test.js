'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setImmediate: tick } = require('node:timers/promises');
const { build, parts, isMulti, validate } = require('../src/planner');
const { Scheduler, Journal, limit, recover, wait } = require('../src/jobs');
const { shopping, offers, compare, verify, Discord } = require('../src/connectors');
const { Agent } = require('../src/agent');
const { Workspace } = require('../src/workspace');
const { Models } = require('../src/models');
const example =
  'open chrome and research for best ps5 price link , send the best link to my friend Rick Johnson in discord , and at the end close everything';
const settings = {
  project: 'Default',
  access: 'full',
  jobMode: 'performance',
  market: 'IN',
  browser: true,
  cloud: true,
  messaging: true,
  provider: 'offline',
};
const signal = new AbortController().signal;
const vault = {
  seal: (x) => Buffer.from(x).toString('base64'),
  open: (x) => Buffer.from(x, 'base64').toString(),
};
const ok = { text: 'OK' };
async function until(fn) {
  for (let i = 0; i < 500; i++) {
    if (fn()) return;
    await tick();
  }
  assert.fail('Scheduler did not settle');
}
const idle = (q) => until(() => !q.busy);
test('1,000 English and Hinglish task variations isolate recipient from search and order the dependency graph', () => {
  for (let i = 0; i < 1000; i++) {
    const name = 'Rick ' + i;
    const q =
      i % 2
        ? 'Jarvis, Chrome kholo aur PS5 ka best price dhoondo aur ' +
          name +
          ' ko discord par link bhejo aur sab band karo'
        : example.replace('Rick Johnson', name);
    assert.ok(isMulti(q));
    const { steps: s } = build(q, settings);
    assert.deepEqual(
      s.map((x) => x.tool),
      ['launch', 'shop', 'verify', 'recipient', 'send', 'cleanup'],
    );
    assert.deepEqual(
      s.map((x) => x.deps),
      [[], [0], [1], [], [2, 3], [0, 1, 2, 3, 4]],
    );
    assert.equal(s[3].data.name, name);
    assert.doesNotMatch(s[1].data.query, /Rick|discord|send|close/i);
  }
});
test('literal boundaries, unsafe actions and unsupported conditions stay local', () => {
  for (const q of [
    'Type open chrome and then send this link to Rick on Discord',
    'Take a note buy milk and open chrome',
    'Remember to research and then send the link',
  ])
    assert.equal(parts(q).length, 1);
  for (const q of [
    'send it to Rick on discord',
    'research PS5 prices then send it to Rick on Discord only if he asks',
    'research PS5 prices then do not send the link to Rick on Discord',
    'research PS5 prices then send it to Rick on Discord under 0',
    'research PS5 prices then send it to Rick on Discord unless shipping costs extra',
  ]) {
    const s = build(q, settings).steps;
    assert.equal(
      s.some((x) => x.tool === 'send'),
      false,
      q,
    );
  }
  assert.throws(() => build('api key = abcdef'));
  assert.throws(() => validate([{ tool: 'launch', id: 0, deps: [0] }]));
  assert.throws(() => validate([{ tool: 'eval', id: 0, deps: [] }]));
  assert.equal(
    build(example.replace('in discord', 'in discord only if the price is under ₹45,000')).steps[4].data.limit,
    45000,
  );
});
test('5,000 two-step workflows over a simulated eight hours execute 10,000 ordered steps and respect concurrency caps', async () => {
  let calls = 0,
    peak = 0,
    clock = 0;
  const q = new Scheduler({
    settings,
    now: () => clock,
    run: async (j, s) => {
      assert.equal(j.steps.filter((x) => x.status === 'completed').length, s.id);
      peak = Math.max(peak, q.active.size);
      calls++;
      return ok;
    },
  });
  for (let i = 0; i < 100; i++) {
    for (let n = 0; n < 50; n++) q.submit('set a timer for 1 minute then set a timer for 2 minutes');
    await idle(q);
    assert.ok(q.list().every((j) => j.status === 'completed'));
    for (const j of q.list()) q.control({ id: j.id, op: 'delete' });
    clock += 288000;
  }
  assert.equal(calls, 10000);
  assert.equal(clock, 8 * 3600000);
  assert.equal(peak, 8);
  assert.equal(limit('auto', 1, 12), 1);
  assert.equal(limit('auto', 2 ** 34, 16), 4);
  assert.equal(limit('balanced'), 3);
  assert.equal(limit('sequential'), 1);
});
test('50 stages cross batch boundaries and a 260-step run requires budget renewal', async () => {
  const q = new Scheduler({ settings, run: async () => ok });
  for (const count of [50, 260]) {
    const j = q.submit(Array(count).fill('set a timer for 1 minute').join(' then '));
    await idle(q);
    if (count > 256) {
      assert.equal(j.status, 'waiting');
      assert.equal(j.steps[256].attempts, undefined);
      q.control({ op: 'resume', id: j.id });
      await idle(q);
    }
    assert.equal(j.status, 'completed');
    assert.equal(j.steps.length, count);
    assert.ok(j.steps.every((s) => s.attempts === 1));
  }
});
test('parallel jobs share input locks, support pausing and cancellation and leave unrelated branches running', async () => {
  const releases = [];
  let input = 0;
  const q = new Scheduler({
    settings,
    run: async (j, s, c) => {
      if (s.data.scope === 'desktop') {
        assert.equal(++input, 1);
        await new Promise((r) => {
          releases.push(r);
          c.signal.addEventListener('abort', r, { once: true });
        });
        input--;
      }
      return ok;
    },
  });
  const a = q.submit('open notepad meanwhile set a timer for 1 minute');
  const b = q.submit('open notepad');
  await until(() => a.steps[1]?.status === 'completed');
  assert.equal(b.steps[0].status, 'queued');
  q.control({ id: a.id, op: 'pause' });
  await until(() => releases.length === 2);
  releases[1]();
  await idle(q);
  assert.equal(b.status, 'completed');
  assert.equal(a.status, 'paused');
  q.control({ id: a.id, op: 'resume' });
  await until(() => releases.length === 3);
  q.control({ op: 'stopAll' });
  await idle(q);
  assert.equal(a.status, 'cancelled');
  assert.equal(a.steps[1].attempts, 1);
});
test('one review per follow-up, approval cancellation, edits preserve completed outcomes', async () => {
  const q = new Scheduler({
    settings: { ...settings, access: 'ask' },
    run: async (j, s) => {
      if (s.id === 1 && s.attempts === 1) throw wait('Change the second step.');
      return ok;
    },
  });
  const j = q.submit('set a timer for 1 minute meanwhile set a timer for 2 minutes', { follow: true });
  await until(() => q.approvals.size);
  assert.equal(q.approvals.size, 1);
  q.approvals.values().next().value.finish(true);
  await idle(q);
  assert.equal(j.status, 'waiting');
  assert.throws(() => q.control({ id: j.id, op: 'edit', text: 'open notepad' }));
  q.control({ id: j.id, op: 'edit', text: 'set a timer for 1 minute meanwhile open notepad' });
  q.control({ id: j.id, op: 'resume' });
  await until(() => q.approvals.size);
  q.control({ id: j.id, op: 'cancel' });
  await idle(q);
  assert.equal(q.approvals.size, 0);
  assert.equal(j.steps[0].attempts, 1);
});
test('1,000 interrupted task recoveries keep completed work, uncertain sends and project boundaries', () => {
  const db = new Journal(':memory:', vault);
  for (let i = 0; i < 1000; i++) {
    const j = build(example, { project: i % 2 ? 'Other' : 'Default' });
    j.status = 'running';
    j.steps[0].status = 'completed';
    j.steps[1].status = 'running';
    j.steps[4].status = 'running';
    j.steps[4].committed = true;
    if (i % 3 === 0) {
      j.status = 'paused';
      j.interrupted = true;
    }
    db.save(j);
  }
  assert.doesNotMatch(db.db.prepare('select payload from jobs limit 1').get().payload, /Rick/);
  const q = new Scheduler({ settings, store: db });
  assert.equal(q.list().length, 500);
  for (const j of q.list()) {
    assert.equal(j.steps[0].status, 'completed');
    assert.equal(j.steps[1].status, 'queued');
    assert.equal(j.steps[4].status, 'uncertain');
    assert.equal(j.steps[5].status, 'waiting');
    assert.throws(() => q.control({ id: j.id, op: 'repeat' }));
  }
  const other = [...q.jobs.values()].find((j) => j.project === 'Other');
  assert.throws(() => q.get(other.id));
  recover(other, false);
  assert.equal(other.status, 'paused');
  db.remove(other.id);
  db.close();
});
test('fast lock and unlock resumes interrupted reads once, leaves pending writes waiting', async () => {
  let n = 0;
  const q = new Scheduler({
    settings,
    run: async (j, s, { signal }) => {
      if (++n === 1) await new Promise((r) => signal.addEventListener('abort', r, { once: true }));
      return ok;
    },
  });
  const j = q.submit('research the clouds then open notepad');
  await until(() => n === 1);
  q.suspend();
  q.wake();
  await idle(q);
  assert.equal(n, 2);
  assert.equal(j.status, 'waiting');
  assert.equal(j.steps[1].attempts, undefined);
});
test('500 disabled permission checks prevent execution even with full access', async () => {
  let calls = 0;
  const q = new Scheduler({
    settings: { ...settings, downloads: false, browser: false },
    run: async () => {
      calls++;
      return ok;
    },
  });
  for (let i = 0; i < 500; i++) q.submit(i % 2 ? 'open chrome' : 'download https://example.com/report.pdf');
  await idle(q);
  assert.equal(calls, 0);
  assert.ok(q.list().every((j) => j.status === 'waiting'));
});
test('safe reads retry transient errors at most three times, ambiguous external outcomes never retry', async () => {
  let count = 0;
  const q = new Scheduler({
    settings,
    run: async (j, s, c) => {
      if (s.tool === 'research' && s.attempts < 3) throw Error('HTTP 503');
      if (s.tool === 'send') {
        count++;
        c.commit();
        throw Error('ECONNRESET');
      }
      return ok;
    },
  });
  const j = q.submit('research earth then send the link to Rick on Discord');
  await new Promise((r) => setTimeout(r, 1650));
  await idle(q);
  assert.equal(j.steps[0].attempts, 3);
  assert.equal(count, 1);
  q.control({ id: j.id, op: 'resume' });
  await idle(q);
  assert.equal(count, 1);
  assert.equal(j.steps.at(-1).status, 'uncertain');
});
const urls = ['https://www.croma.com/ps5', 'https://www.flipkart.com/ps5'];
function page(url, changes = {}, name = 'Sony PS5 Digital Console') {
  const product = {
    '@type': 'Product',
    name,
    offers: {
      '@type': 'Offer',
      url,
      availability: 'https://schema.org/InStock',
      price: url === urls[0] ? 41000 : 42000,
      priceCurrency: 'INR',
      shippingDetails: { shippingRate: { currency: 'INR', value: url === urls[0] ? 1500 : 0 } },
      ...changes,
    },
  };
  return {
    url,
    type: 'text/html',
    bytes: Buffer.from('<script type="application/ld+json">' + JSON.stringify(product) + '</script>'),
  };
}
const fakeSearch = async () => urls,
  load = async (url) => page(url);
test('retail validation checks product, store, edition, shipping, stock, currency and a fresh price', async () => {
  assert.throws(() => shopping('PS5', {}));
  assert.deepEqual(shopping('PS5', { market: 'IN' }).words, ['ps5']);
  const opts = shopping('PS5 Digital best price', settings);
  for (const file of [
    page(urls[0], { availability: 'OutOfStock' }),
    page(urls[0], { priceCurrency: 'CAD' }),
    page(urls[0], {}, 'PS5 Digital Console Cover'),
    page(urls[0], {}, 'Sony PS5 Disc Console'),
    page('https://croma.com.example.com/ps5'),
  ])
    assert.equal(offers(file, opts).length, 0);
  const result = await compare(opts, { signal, stage() {} }, fakeSearch, load);
  assert.equal(result.rows[0].url, urls[1]);
  assert.equal((await verify(result, 1, signal, load)).url, urls[0]);
  await assert.rejects(
    verify(result, 0, signal, async (url) => page(url, { price: 50000 })),
    /changed/,
  );
  await assert.rejects(
    compare(opts, { signal, stage() {} }, async () => [urls[0]], load),
    /two stores/,
  );
});
const user = { id: '12345678901234567', name: 'rick', alias: 'Rick Johnson' };
const channel = '23456789012345678';
test('complete Chrome → compare → recheck → Discord → cleanup with mocked destinations, draft recovery and a receipt', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const events = [];
  const windows = {
    sessions: new Map(),
    async launch(j, channel) {
      events.push(channel);
      this.sessions.set(j.id, {});
    },
    async search(j, q) {
      assert.doesNotMatch(q, /rick|discord/i);
      return [];
    },
    async close() {
      events.push('cleanup');
      return ok;
    },
  };
  const discord = new Discord(
    () => 'fake',
    async (url, opts) => {
      assert.equal(opts.headers.Authorization, 'Bot fake');
      if (url.endsWith('/users/' + user.id)) return Response.json({ id: user.id, username: user.name });
      if (url.endsWith('/channels'))
        return Response.json({ id: channel, type: 1, recipients: [{ id: user.id }] });
      assert.ok(url.endsWith('/channels/' + channel + '/messages'));
      const body = JSON.parse(opts.body);
      assert.equal(body.content, urls[1]);
      assert.equal(body.enforce_nonce, true);
      assert.deepEqual(body.allowed_mentions.parse, []);
      events.push('message');
      return Response.json({ id: '99999999999999999', channel_id: channel, content: body.content });
    },
  );
  const p = { ...settings, discordKey: 'mock' };
  const agent = new Agent({
    vault,
    settings: p,
    workspace: new Workspace(root, 'Default'),
    models: {},
    windows,
    discord,
    context: () => ({}),
    compare: (opts, ctx) => compare(opts, ctx, fakeSearch, load),
    verify: (...args) => {
      events.push('verify');
      return verify(...args, load);
    },
  });
  const q = agent.queue,
    j = q.submit(example);
  await idle(q);
  assert.equal(j.status, 'waiting', JSON.stringify(j.steps));
  assert.equal(j.steps[4].draft, urls[1]);
  p.contacts = vault.seal(JSON.stringify([user, { ...user, id: '33333333333333333' }]));
  q.control({ op: 'resume', id: j.id });
  await idle(q);
  assert.equal(j.status, 'waiting');
  assert.equal(j.steps[4].need, 'contact');
  const selection = agent.snapshot().jobs[0].steps[4];
  await agent.control({
    op: 'answer',
    id: j.id,
    step: 4,
    index: 0,
    questionId: selection.questionId,
    need: 'contact',
    label: selection.options[0],
  });
  await idle(q);
  p.contacts = vault.seal(JSON.stringify([user]));
  assert.equal(j.status, 'completed', JSON.stringify(j.steps));
  assert.deepEqual(events, ['chrome', 'verify', 'verify', 'message', 'cleanup']);
  assert.equal(j.steps[4].receipt, '99999999999999999');
  const blocked = q.submit(example.replace('in discord', 'in discord only if under INR 40000'));
  await idle(q);
  assert.equal(blocked.status, 'waiting');
  assert.match(blocked.steps[4].error, /condition/);
  assert.equal(events.filter((x) => x === 'message').length, 1);
});
test('Discord refuses account mismatches, permission denial and invalid DM recipient before committing', async () => {
  for (const option of ['name', 'approval', 'dm']) {
    let posted = false;
    const bot = new Discord(
      () => 'test',
      async (url) => {
        if (url.endsWith(user.id))
          return Response.json({ id: user.id, username: option === 'name' ? 'other' : user.name });
        if (url.endsWith('channels'))
          return Response.json({ id: channel, type: 1, recipients: [{ id: 'wrong' }] });
        posted = true;
      },
    );
    await assert.rejects(
      bot.send(user, urls[0], 'x', {
        signal,
        confirm: async () => option !== 'approval',
        check() {},
        commit() {
          posted = true;
        },
      }),
    );
    assert.equal(posted, false);
  }
});
test('API requests share a per-origin limit and queued requests can abort', async () => {
  const m = new Models({
    settings: { provider: 'gemini', profiles: { gemini: { id: 'gemini', base: 'https://example.com' } } },
  });
  let n = 0,
    peak = 0;
  m.perform = async () => {
    peak = Math.max(++n, peak);
    await tick();
    n--;
    return ok;
  };
  const running = Array.from({ length: 10 }, () => m.ask('test'));
  const ctrl = new AbortController();
  const extra = m.ask('abort', { signal: ctrl.signal });
  ctrl.abort();
  await assert.rejects(extra);
  await Promise.all(running);
  assert.equal(peak, 2);
});
const executablePath = process.env.JARVIS_TEST_CHROMIUM || '/usr/bin/chromium';
if (fs.existsSync(executablePath))
  test('isolated Chromium jobs keep edited and unrelated tabs, close only their own unchanged tabs', async (t) => {
    const { Windows } = require('../src/agent');
    const windows = new Windows({ headless: true, executablePath });
    t.after(() => Promise.allSettled([...windows.sessions.values()].map((x) => x.engine.close())));
    const j = { id: 'demo' };
    const session = await windows.launch(j, 'chrome', signal);
    const context = session.browser.context;
    await context.route('**/*', (r) =>
      r.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<input name="q"><a href="https://www.croma.com/product"><h3>Example PS5</h3></a>',
      }),
    );
    assert.deepEqual(await windows.search(j, 'PS5 digital', signal), ['https://www.croma.com/product']);
    const unrelated = await context.newPage();
    await unrelated.goto('https://example.com');
    await session.page.locator('input').fill('work in progress');
    await assert.rejects(windows.search(j, 'different query', signal), /changed/);
    const result = await windows.close(j);
    assert.match(result.text, /1 changed/);
    assert.equal(unrelated.isClosed(), false);
    assert.equal(session.page.isClosed(), false);
    const j2 = { id: 'separate' };
    const other = await windows.launch(j2, 'edge', signal);
    assert.equal(other.browser.context.pages().length, 1);
    assert.match((await windows.close(j2)).text, /1 job tabs closed/);
    assert.equal(session.page.isClosed(), false);
  });
test('task-specific model context stays inside its branch and permission changes prevent file writes', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const prompts = [];
  const options = {
    ...settings,
    provider: 'gemini',
    profiles: { gemini: { id: 'gemini' } },
    jobCalls: 4,
    jobTokens: 30000,
    files: false,
  };
  const models = {
    routing: { group: () => 'gemini', remaining: () => 0 },
    ask: async (prompt, opts) => {
      assert.equal(opts.isolated, true);
      prompts.push(prompt);
      return { text: prompt.includes('alpha') ? 'first marker' : 'second marker' };
    },
  };
  const workspace = new Workspace(root, 'Default');
  const a = new Agent({ models, settings: options, workspace, context: () => ({ workspace }) });
  const q = a.queue;
  const j = q.submit('explain alpha then explain it further meanwhile explain beta then explain it simply');
  const f = q.submit('create file test.txt containing demo');
  await idle(q);
  assert.equal(j.status, 'completed', JSON.stringify(j.steps));
  assert.equal(j.calls, 4);
  assert.match(
    prompts.find((p) => p.includes('further')),
    /first marker/,
  );
  assert.match(
    prompts.find((p) => p.includes('simply')),
    /second marker/,
  );
  assert.equal(f.status, 'failed');
  assert.match(f.steps[0].error, /files/);
  assert.equal(workspace.read('test.txt').text, null);
});
test('offline dictation without punctuation and unhandled conditions cannot trigger a partial send', async () => {
  const spoken =
    'open chrome research for best p s five price link send the best link to my friend Rick Johnson in discord close everything';
  const s = build(spoken).steps;
  assert.deepEqual(
    s.map((x) => x.tool),
    ['launch', 'shop', 'verify', 'recipient', 'send', 'cleanup'],
  );
  assert.equal(s[1].data.query, 'best PS5 price');
  let calls = 0;
  const q = new Scheduler({
    settings,
    run: async () => {
      calls++;
      return ok;
    },
  });
  const j = q.submit(
    'research best PS5 price then send it to Rick on discord, unless it has expensive shipping',
  );
  await idle(q);
  assert.equal(j.status, 'waiting');
  assert.equal(calls, 0);
});

test('product matching works across categories, locales, currencies and model numbers with no product preset', () => {
  for (const [query, name] of [
    ['Find the best price for wireless headphones', 'Arc Wireless Headphones'],
    ['What is the price of a 2 TB SSD in India', 'Violet 2TB SSD'],
    ['Compare prices for an oven X7', 'Wisp Oven X7'],
    ['phone case ka best price', 'Lotus Phone Case'],
    ['check the price for a laptop stand', 'Vela Laptop Stand'],
  ]) {
    const options = shopping(query, { locale: 'en-IN' });
    assert.equal(options.market, 'IN');
    assert.equal(offers(page(urls[0], {}, name), options).length, 1, query);
  }
  assert.equal(shopping('lowest price for a camera in Canada', { locale: 'en-US' }).market, 'CA');
  assert.equal(shopping('best price for a camera in INR', { locale: 'en-GB' }).market, 'IN');
  assert.equal(shopping('best price for a camera', { locale: 'en-GB' }).market, 'GB');
  const v = shopping('X7 price', { market: 'IN' });
  assert.equal(offers(page(urls[0], {}, 'Oven X70'), v).length, 0);
  assert.equal(offers(page(urls[0], {}, 'X7 Cover'), v).length, 0);
});
test('different variants are not compared, and real search results supply the choices', async () => {
  const opts = shopping('best price for a camera in India');
  const addresses = [...urls, ...urls.map((u) => u + '-alternative')];
  const fetch = async (u) => page(u, {}, u.endsWith('-alternative') ? 'Vela Camera 2' : 'Vela Camera 1');
  await assert.rejects(
    compare(opts, { signal, stage() {} }, async () => [addresses[0], addresses[3]], fetch),
    /two stores/,
  );
  let choices;
  await assert.rejects(
    compare(opts, { signal, stage() {} }, async () => addresses, fetch),
    (e) => {
      assert.equal(e.need, 'variant');
      choices = e.choices;
      return true;
    },
  );
  assert.equal(choices.length, 2);
  const selected = await compare(
    { ...opts, variant: choices[1].key },
    { signal, stage() {} },
    async () => addresses,
    fetch,
  );
  assert.ok(selected.rows.every((r) => r.name === choices[1].label));
});
test('conversation answers the current question only and continues without repeating finished steps', async () => {
  const { question, reply } = require('../src/dialogue');
  const q = new Scheduler({
    settings,
    run: async (j, s) => {
      if (s.tool === 'shop' && !s.market) throw question('market', 'Where?');
      if (s.tool === 'shop' && !s.variant)
        throw question('variant', 'Which one?', [
          { key: 'a', label: 'Sky blue' },
          { key: 'b', label: 'Cloud gray' },
        ]);
      return ok;
    },
  });
  const j = q.submit('Could you open Edge and find the best price for a travel bag');
  await idle(q);
  assert.equal(j.status, 'waiting');
  assert.equal(reply(q, 'Set a timer for 10 minutes'), false);
  q.prompt = { id: j.id, step: 1, questionId: j.steps[1].questionId, until: Date.now() + 30000 };
  assert.equal(reply(q, 'In Canada'), true);
  await idle(q);
  assert.equal(j.steps[1].market, 'CA');
  q.prompt = { id: j.id, step: 1, questionId: j.steps[1].questionId, until: Date.now() + 30000 };
  assert.equal(reply(q, 'Use the second one'), true);
  await idle(q);
  assert.equal(j.status, 'completed');
  assert.equal(j.steps[1].variant, 'b');
  assert.equal(j.steps[0].attempts, 1);
  assert.equal(reply(q, 'Canada'), false);
});
test('an unrelated request or stale conversation never becomes search input', async () => {
  const { question, reply } = require('../src/dialogue');
  const q = new Scheduler({
    settings,
    run: async () => {
      throw question('product', 'Which product?');
    },
  });
  const j = q.submit('Find the best price');
  await idle(q);
  for (const t of [
    'play music',
    'take a note hello',
    'Set a timer',
    'pause',
    'read my screen',
    'what is 2 plus 2',
    'send the link to Robin on Discord',
    'open chrome',
    'my password is private',
  ]) {
    q.prompt = { id: j.id, step: 0, until: Date.now() + 30000 };
    assert.equal(reply(q, t), false, t);
  }
  q.prompt = { id: j.id, step: 0, until: Date.now() - 10 };
  assert.equal(reply(q, 'running shoes'), false);
  assert.equal(j.steps[0].product, undefined);
});
