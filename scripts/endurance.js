'use strict';
// Run from a source checkout with Electron installed. Exercise the real assistant UI.
const { _electron } = require('playwright-core');
const fs = require('node:fs'),
  path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
async function main() {
  const seconds = Number(process.argv[2] ?? 86400);
  if (!Number.isInteger(seconds) || seconds < 10 || seconds > 604800)
    throw Error('Enter a duration of 10 to 604800 seconds.');
  const root = path.resolve(__dirname, '..'),
    profile = fs.mkdtempSync(path.join(root, '.jarvis-test-'));
  let app, fault;
  try {
    fs.writeFileSync(
      path.join(profile, 'preferences.json'),
      JSON.stringify({
        setup: true,
        setupVersion: 41,
        provider: 'offline',
        profiles: {},
        mic: false,
        speaks: false,
        proactive: false,
        awareness: false,
      }),
    );
    const args = ['--user-data-dir=' + profile, root];
    if (process.platform === 'linux' && process.getuid() === 0) args.unshift('--no-sandbox');
    app = await _electron.launch({ executablePath: require('electron'), args, timeout: 30000 });
    await app.evaluate(() => {
      globalThis.fetch = async () => {
        throw Error('External requests disabled in endurance run');
      };
    });
    function monitor(page) {
      page.on('pageerror', (e) => {
        fault = e;
      });
      page.on('crash', () => {
        fault = Error('Renderer crash');
      });
    }
    app.on('window', monitor);
    app.windows().forEach(monitor);
    let page;
    for (let i = 0; i < 150 && !page; i++) {
      page = app.windows().find((x) => x.url().endsWith('index.html'));
      if (!page) await delay(100);
    }
    if (!page) throw Error('No dashboard');
    page.setDefaultTimeout(15000);
    await page.waitForSelector('#query');
    const start = performance.now(),
      end = start + seconds * 1000;
    let cycles = 0,
      peak = 0;
    do {
      if (fault) throw fault;
      await page.fill('#query', 'Set volume');
      await page.press('#query', 'Enter');
      const slider = page.locator('.answerForm input[type=range]');
      await slider.waitFor();
      await page.click('#contextBar [data-action=cancel]');
      await slider.waitFor({ state: 'detached' });
      const rssMiB = await app.evaluate(({ app }) =>
        Math.round(app.getAppMetrics().reduce((n, x) => n + x.memory.workingSetSize, 0) / 1024),
      );
      peak = Math.max(peak, rssMiB);
      console.log(
        JSON.stringify({
          cycles: ++cycles,
          elapsedSeconds: Math.round((performance.now() - start) / 1000),
          rssMiB,
          peak,
        }),
      );
      await delay(Math.min(seconds < 120 ? 3000 : 60000, Math.max(0, end - performance.now())));
    } while (performance.now() < end);
    if (fault) throw fault;
    await page.waitForSelector('#query');
    console.log('Completed', cycles, 'round trips.');
  } finally {
    try {
      await app?.close();
    } finally {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 6 });
    }
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
