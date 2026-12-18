'use strict';
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const readline = require('node:readline');

// Keep the text shown in the pill identical to the sentence being spoken.
// Bound each caption by words so that decimals and abbreviations survive.
function phrases(value) {
  const clean = value
    .slice(0, 1500)
    .replace(/[*#_\x60]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const out = [];
  let current = '';
  for (const token of clean.match(/\S{1,80}/gu) || []) {
    if (current && current.length + 1 + token.length > 88) {
      out.push(current);
      current = '';
    }
    current += (current ? ' ' : '') + token;
    if (/[!?。]$/.test(token) || (/\.$/.test(token) && !/^(?:Mr|Mrs|Dr|Prof|e\.g|i\.e|\w)\.$/i.test(token))) {
      out.push(current);
      current = '';
    }
  }
  if (current) out.push(current);
  return out;
}

function run(input, signal, onLine) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Windows voices unavailable.'));
  const system = path.join(process.env.SystemRoot, 'System32');
  const file = path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((resolve, reject) => {
    const script = fs.readFileSync(path.join(__dirname, 'speech.ps1'), 'utf8');
    const child = spawn(file, ['-NoLogo', '-NonInteractive', '-NoProfile', '-Command', script], {
      windowsHide: true,
      cwd: system,
      timeout: input.list ? 10000 : 180000,
      signal,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    child.on('error', reject);
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input), 'utf8');
    const lines = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on('line', onLine);
    child.once('close', (code) =>
      code === 0 ? resolve() : reject(new Error('Windows speech unavailable.')),
    );
  });
}

class Speaker {
  async list() {
    const voices = [];
    try {
      await run({ list: true }, undefined, (line) => {
        try {
          const result = JSON.parse(line);
          if (Array.isArray(result)) voices.push(...result.filter((v) => typeof v === 'string'));
        } catch {}
      });
    } catch {}
    return voices;
  }
  stop() {
    this.active?.abort();
    this.active = null;
  }
  async speak(parts, { voice, rate }, onLine) {
    this.stop();
    const now = (this.active = new AbortController());
    let heard = false;
    try {
      await run({ phrases: parts, voice, rate }, now.signal, (line) => {
        if (!now.signal.aborted && /^\d+$/.test(line) && parts[Number(line)]) {
          heard = true;
          onLine(parts[Number(line)]);
        }
      });
      return heard;
    } catch {
      return false;
    } finally {
      if (this.active === now) this.active = null;
    }
  }
}
module.exports = { Speaker, phrases };
