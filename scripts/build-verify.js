// Run with Node after npm run dist. Inspect the *installer's* payload, so the
// check catches stale installers as well as missing files in win-unpacked.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const asar = require('@electron/asar');
const { FuseV1Options, getCurrentFuseWire } = require('@electron/fuses');
const { NtExecutable, NtExecutableResource } = require('resedit');
const { getPath7za } = require('app-builder-lib/out/toolsets/7zip');

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const { version } = require('../package.json');
const installer = path.join(dist, `Jarvis-Setup-${version}-x64.exe`);

function inspectPE(filename, archive) {
  const bytes = fs.readFileSync(filename);
  assert.equal(bytes.readUInt16LE(bytes.readUInt32LE(0x3c) + 4), 0x8664, 'Expected x64 PE');
  const app = NtExecutable.from(bytes, { ignoreCert: true });
  const { entries } = NtExecutableResource.from(app);
  assert(
    entries.some((entry) => entry.type === 14),
    'No application icon',
  );
  const manifest = entries.find((entry) => entry.type === 24);
  assert.match(Buffer.from(manifest.bin).toString(), /requestedExecutionLevel level="asInvoker"/);
  const integrity = entries.find((entry) => entry.id === 'ELECTRONASAR');
  const appHash = JSON.parse(Buffer.from(integrity.bin)).find(
    (entry) => entry.file === 'resources\\app.asar',
  );
  assert.equal(appHash.value, digest(asar.getRawHeader(archive).headerString), 'ASAR integrity mismatch');
}

async function verify() {
  assert(fs.existsSync(installer), `Missing ${installer}. Run npm run dist first.`);
  // The full Windows 7-Zip distribution supports reading NSIS directly.
  const windows7z =
    process.platform === 'win32' && process.env.ProgramFiles
      ? path.join(process.env.ProgramFiles, '7-Zip', '7z.exe')
      : null;
  const archiver = windows7z && fs.existsSync(windows7z) ? windows7z : await getPath7za();
  const temp = fs.mkdtempSync(path.join(dist, 'verify-'));
  try {
    // Both paths are literal arguments passed directly to 7-Zip, without a shell.
    execFileSync(archiver, ['e', installer, '-o' + temp, path.join('$PLUGINSDIR', 'app-64.7z')]);
    assert(
      fs.existsSync(path.join(temp, 'app-64.7z')),
      'NSIS payload missing. Check the installer and 7-Zip NSIS support.',
    );
    execFileSync(archiver, ['x', path.join(temp, 'app-64.7z'), '-o' + temp]);
    const executable = path.join(temp, 'Jarvis.exe');
    const archive = path.join(temp, 'resources', 'app.asar');
    const fuses = await getCurrentFuseWire(executable);
    assert.equal(fuses[FuseV1Options.RunAsNode], 48);
    assert.equal(fuses[FuseV1Options.OnlyLoadAppFromAsar], 49);
    assert.equal(fuses[FuseV1Options.EnableEmbeddedAsarIntegrityValidation], 49);
    inspectPE(executable, archive);
    assert.equal(JSON.parse(asar.extractFile(archive, 'package.json')).version, version);
    for (const file of [
      'src/main.js',
      'src/autonomy.js',
      'src/capabilities.js',
      'src/watches.js',
      'src/memory.js',
      'src/semantic.js',
      'ui/calendar.js',
      'ui/calendar.css',
      'src/calendar.js',
      'src/calendar-host.js',
      'src/calendar-tools.js',
      'src/collection.js',
      'ui/memory.js',
      'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm',
      'src/mcp.js',
      'ui/mcp.js',
      'ui/mcp.css',
      'ui/chevron.svg',
      'ui/brand-github.svg',
      ...['learn', 'context', 'linear', 'notion', 'sentry', 'mcp'].map((name) => 'ui/brand-' + name + '.png'),
      'node_modules/@modelcontextprotocol/sdk/dist/cjs/client/index.js',
      'node_modules/ajv/dist/2020.js',
      'node_modules/echarts/dist/echarts.min.js',
      'node_modules/pdfjs-dist/build/pdf.min.mjs',
      'node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
      'node_modules/linkedom/cjs/index.js',
      'src/desktop.ps1',
      'src/observe.ps1',
      'src/recovery.js',
      'src/windows-settings.js',
      'src/settings-pages.js',
      'src/windows-settings.ps1',
      'src/windows-apps.js',
      'src/web-tools.js',
      'src/tab-bridge.js',
      ...['manifest.json', 'lens.js', 'worker.js', 'popup.js', 'popup.html', 'receiver.js'].map(
        (name) => 'src/companion/' + name,
      ),
      'src/windows-apps.ps1',
      'assets/voice.tar.gz',
      'assets/hindi.tar.gz',
      'src/providers.js',
      'src/workspace.js',
      'assets/jarvis.ico',
      'node_modules/playwright-core/browsers.json',
      'node_modules/playwright-core/index.js',
      'node_modules/vosk-browser/dist/vosk.js',
    ]) {
      assert(asar.statFile(archive, path.normalize(file))?.size, 'Missing ' + file);
    }
    for (const dir of ['src', 'ui', 'assets']) {
      for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true, recursive: true })) {
        if (!entry.isFile() || entry.name.startsWith('.')) continue;
        const source = path.join(entry.parentPath, entry.name);
        const file = path.relative(root, source);
        assert.equal(
          digest(asar.extractFile(archive, file)),
          digest(fs.readFileSync(source)),
          'Stale ' + file,
        );
      }
    }
    console.log(
      'Verified x64 executable, ASAR integrity, icons, fuses, source files and runtime dependencies.',
    );
    console.log(digest(fs.readFileSync(installer)), path.basename(installer));
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

verify().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
