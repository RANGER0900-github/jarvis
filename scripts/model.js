// Development convenience. The Windows build includes this archive already.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const dir = path.resolve(__dirname, '../assets');
function verify(archive) {
  const list = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' })
    .replaceAll('\\', '/')
    .split(/\r?\n/);
  for (const item of ['am/final.mdl', 'conf/model.conf', 'graph/Gr.fst', 'ivector/final.ie']) {
    if (!list.includes('model/' + item)) throw new Error('Incomplete model. Missing ' + item);
  }
  console.log('Offline voice model verified.');
}
for (const [filename, upstream, zipHash] of [
  [
    'voice.tar.gz',
    'vosk-model-small-en-us-0.15',
    '30f26242c4eb449f948e42cb302dd7a686cb29a3423a8367f99ff41780942498',
  ],
  [
    'hindi.tar.gz',
    'vosk-model-small-hi-0.22',
    '7c50a10866889f0ac21d912c20537a055a597ed09fc1d3e5bcd798f9f0017e48',
  ],
]) {
  const target = path.join(dir, filename);
  const site = 'https://alphacephei.com/vosk/models/' + upstream + '.zip';
  console.log(upstream);
  if (fs.existsSync(target) && !process.argv.includes('--restore')) verify(target);
  else {
    const cwd = fs.mkdtempSync(path.join(dir, 'download-'));
    const run = (program, args) => execFileSync(program, args, { cwd, stdio: 'inherit', shell: false });
    try {
      run('curl', [
        '--fail',
        '--silent',
        '--show-error',
        '--location',
        '--proto',
        '=https',
        '--retry',
        '2',
        '--output',
        'model.zip',
        site,
      ]);
      const hash = createHash('sha256')
        .update(fs.readFileSync(path.join(cwd, 'model.zip')))
        .digest('hex');
      if (hash !== zipHash)
        throw new Error('Unexpected Vosk archive checksum. The existing model was left untouched.');
      if (process.platform === 'win32') run('tar', ['-xf', 'model.zip']);
      else run('unzip', ['-q', 'model.zip']);
      fs.renameSync(path.join(cwd, upstream), path.join(cwd, 'model'));
      run('tar', ['-czf', 'voice.tar.gz', 'model']);
      const next = path.join(cwd, 'voice.tar.gz');
      verify(next);
      fs.renameSync(next, target);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
    }
  }
}
