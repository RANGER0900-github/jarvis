'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs');
if (process.env.JARVIS_ELECTRON_TEST === '1')
  test(
    'Connections marketplace → import → discover → grant → assistant → PDF → disable',
    { timeout: 110000 },
    async (t) => {
      const root = path.resolve(__dirname, '..'),
        profile = fs.mkdtempSync(path.join(root, '.jarvis-test-'));
      fs.writeFileSync(
        path.join(profile, 'preferences.json'),
        JSON.stringify({
          setup: true,
          setupVersion: 41,
          access: 'full',
          provider: 'offline',
          profiles: {},
          mic: false,
          speaks: false,
        }),
      );
      const args = ['--disable-gpu', '--user-data-dir=' + profile, root];
      if (process.platform === 'linux') args.unshift('--no-sandbox');
      const app = await require('playwright-core')._electron.launch({
        executablePath: require('electron'),
        args,
        timeout: 25000,
      });
      t.after(async () => {
        await app.close();
        fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
      });
      await app.evaluate(({ safeStorage }) => {
        if (process.platform !== 'win32') {
          safeStorage.isEncryptionAvailable = () => true;
          safeStorage.getSelectedStorageBackend = () => 'gnome_libsecret';
          safeStorage.encryptString = (x) => Buffer.from(x);
          safeStorage.decryptString = (x) => x.toString();
        }
        globalThis.fetch = async (url, opts = {}) => {
          if (String(url) !== 'https://1.1.1.1/mcp') throw Error('Offline');
          if (opts.method !== 'POST') return new Response('', { status: 405 });
          const { id, method, params } = JSON.parse(opts.body);
          if (id === undefined) return new Response(null, { status: 202 });
          const result =
            method === 'initialize'
              ? {
                  protocolVersion: params.protocolVersion,
                  capabilities: { tools: {} },
                  serverInfo: { name: 'Demo', version: '1' },
                }
              : { tools: [{ name: 'example', inputSchema: { type: 'object' } }] };
          return Response.json({ jsonrpc: '2.0', id, result });
        };
      });
      let p;
      for (let i = 0; i < 150; i++) {
        p = app.windows().find((x) => x.url().endsWith('index.html'));
        if (p) break;
        await new Promise((r) => setTimeout(r, 100));
      }
      const errors = [];
      p.on('pageerror', (e) => errors.push(e.message));
      p.setDefaultTimeout(16000);
      p.on('dialog', (d) => d.accept());
      const click = (k) => p.click('[data-mc="' + k + '"]');
      const shot = async (name) => {
        if (process.env.JARVIS_JOB_SHOTS)
          await p.screenshot({ path: path.join(process.env.JARVIS_JOB_SHOTS, name + '.png') });
      };
      await p.click('nav [data-page=connect]');
      await p.click('#exploreMcp');
      await p.waitForSelector('#mcCards .mcCard');
      await p.waitForFunction(
        () =>
          document.querySelectorAll('.mcLogo img').length === 6 &&
          [...document.querySelectorAll('.mcLogo img, #mcpHub header img')].every(
            (img) => img.naturalWidth > 0,
          ),
      );
      assert.ok(await p.locator('.mcSources').evaluate((el) => el.clientHeight < 55));
      await shot('mcp-explore');
      await p.click('[data-mc="star"][data-idx="2"]');
      await p.waitForSelector('.mcStar[aria-pressed="true"]');
      await p.selectOption('#mcFilter', 'Favourites');
      assert.equal(await p.locator('.mcCard').count(), 1);
      await click('quick');
      assert.equal(await p.inputValue('#mcAuth'), 'Bearer');
      await p.click('[data-idx="Explore"]');
      await click('link');
      await p.fill('#mcLink', 'https://example.com/?token=fake');
      await click('paste');
      await p.waitForFunction(() =>
        document.querySelector('#mcpMsg').textContent.includes('without credentials'),
      );
      await p.fill('#mcLink', 'https://1.1.1.1/mcp');
      await p.press('#mcLink', 'Enter');
      await p.waitForSelector('#mcGrant0');
      assert.equal(await p.inputValue('#mcGrant0'), 'off');
      await click('remove');
      await p.waitForSelector('[data-mc="tab"][data-idx="Add server"]');
      await p.click('[data-idx="Add server"]');
      await p.waitForSelector('#mcUrl');
      await shot('personal-server');
      await p.click('[data-idx="Import"]');
      await p.setInputFiles('#mcFile', {
        name: 'test.json',
        mimeType: 'application/json',
        buffer: Buffer.from(
          JSON.stringify({
            mcpServers: {
              Team: { command: process.execPath, args: [require.resolve('./fixtures/mcp.cjs')] },
            },
          }),
        ),
      });
      await click('parse');
      await click('import');
      await click('connect');
      await p.waitForSelector('#mcGrant0');
      assert.equal(await p.inputValue('#mcGrant0'), 'off');
      await p.selectOption('#mcGrant0', 'read');
      await click('grants');
      await p.waitForSelector('[data-mc=use]');
      await shot('mcp-access');
      await p.click('#mcpClose');
      await p.click('nav [data-page=home]');
      await p.fill('#query', 'List Team issues then export as PDF');
      await p.press('#query', 'Enter');
      let job;
      for (let n = 0; n < 200; n++) {
        job = await p.evaluate(async () => (await call('jobs', { op: 'list' })).jobs[0]);
        if (['failed', 'waiting', 'completed'].includes(job?.status)) break;
        await p.waitForTimeout(100);
      }
      assert.equal(job.status, 'completed', JSON.stringify(job.steps));
      assert.equal(job.steps[0].output.text, 'Two open issues');
      assert.equal(fs.readFileSync(job.steps[1].output.detail).subarray(0, 5).toString(), '%PDF-');
      await p.click('nav [data-page=connect]');
      await p.click('#exploreMcp');
      await click('stop');
      await p.waitForSelector('[data-mc=account]');
      assert.equal(
        await p.evaluate(async () => (await call('mcp', { op: 'state' })).accounts[0].enabled),
        false,
      );
      assert.deepEqual(errors, []);
    },
  );
