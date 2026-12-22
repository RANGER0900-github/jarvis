'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict'),
  path = require('node:path'),
  fs = require('node:fs');
if (process.env.JARVIS_ELECTRON_TEST === '1')
  test('Memory → learn → search → undo → private → review', { timeout: 110000 }, async (t) => {
    const root = path.resolve(__dirname, '..'),
      profile = fs.mkdtempSync(path.join(root, '.jarvis-test-'));
    fs.writeFileSync(
      path.join(profile, 'preferences.json'),
      JSON.stringify({
        setup: true,
        useMemory: true,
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

    const shot = async (name) => {
      if (process.env.JARVIS_JOB_SHOTS)
        await p.screenshot({ path: path.join(process.env.JARVIS_JOB_SHOTS, name + '.png') });
    };

    const ask = async (text) => {
      await p.fill('#query', text);
      await p.press('#query', 'Enter');
      await p.waitForTimeout(380);
    };
    const nav = async (name) => {
      await p.click('nav [data-page=' + name + ']');
      await p.waitForTimeout(500);
    };
    await ask('I prefer short answers');
    await p.waitForSelector('[data-mem=undo]');
    await p.click('[data-mem=undo]');
    await p.waitForSelector('#memoryNotice', { state: 'hidden' });
    for (const q of ['My console budget is 45000', 'I prefer Hinglish', 'This project must run offline']) {
      await ask(q);
      await p.waitForSelector('#memoryNotice');
      await p.click('[data-mem=dismiss]');
    }
    await ask('PS5 lene ke liye kitna budget rakha tha?');
    assert.match(await p.innerText('body'), /45000/);
    await nav('workspace');
    await p.waitForSelector('.memRow');
    assert.equal(await p.locator('.memRow').count(), 3);
    await p.click('[data-mem=pin]');
    await p.waitForTimeout(600);
    await shot('memory');
    await p.fill('#memoryFind', 'PS5 budget');
    await p.waitForFunction(() => document.querySelectorAll('.memRow').length === 1);
    await p.click('[data-mem=details]');
    await p.waitForSelector('#memoryDialog[open]');
    await p.click('#memoryDismiss');
    await p.fill('#memoryFind', '');
    await p.waitForTimeout(360);
    await p.click('#memoryOptions summary');
    await p.waitForTimeout(350);
    await shot('memory-settings');
    await p.click('#privateMode');
    await p.waitForSelector('#memoryTools', { state: 'hidden' });
    await nav('home');
    await ask('I prefer jazz');
    assert.equal(await p.isVisible('#memoryNotice'), false);
    await nav('workspace');
    await p.click('#privateMode');
    await p.waitForSelector('.memRow');
    assert.equal(await p.locator('.memRow').count(), 3);
    await nav('home');
    await ask('Actually use French instead');
    await p.waitForSelector('[data-mem=review]');
    await p.click('#memoryNotice [data-mem=review]');
    await p.waitForSelector('#memoryDialog[open]');
    assert.equal(await p.inputValue('#reviewScope'), 'preference');
    await p.click('#memoryConfirm');
    await p.waitForSelector('#memoryDialog', { state: 'hidden' });
    await nav('workspace');
    const french = p.locator('.memRow').filter({ hasText: 'Actually use French instead' });
    await french.waitFor();
    assert.equal(await p.locator('.memRow').count(), 3);
    await french.locator('[data-mem=details]').click();
    await p.click('#memoryDialog [data-mem=restore]');
    await p.locator('.memRow').filter({ hasText: 'I prefer Hinglish' }).waitFor();
    assert.equal(await french.count(), 0);
    await nav('home');
    await ask('I prefer jasmine tea');
    await p.waitForSelector('[data-mem=undo]');
    await p.click('#memoryNotice [data-mem=dismiss]');
    await ask('I prefer jasmine tea');
    assert.equal(await p.isVisible('#memoryNotice'), false);
    await nav('workspace');
    assert.equal(await p.locator('.memRow').filter({ hasText: 'jasmine tea' }).count(), 1);
    assert.deepEqual(errors, []);
  });
