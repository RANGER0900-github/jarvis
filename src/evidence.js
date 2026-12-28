'use strict';
const fs = require('node:fs');
function checkFile(file, ext, original) {
  const bytes = fs.readFileSync(file);
  const expected = Buffer.isBuffer(original) ? original : Buffer.from(original);
  if (!bytes.length || !bytes.equals(expected)) throw Error('The saved file differs from the original.');
  if (
    ['pptx', 'xlsx'].includes(ext) &&
    (!bytes.subarray(0, 2).equals(Buffer.from('PK')) ||
      !bytes.includes(Buffer.from(ext === 'pptx' ? 'ppt/presentation.xml' : 'xl/workbook.xml')))
  )
    throw Error('Invalid Office export.');
  if (
    ext === 'pdf' &&
    (bytes.subarray(0, 5).toString() !== '%PDF-' || !bytes.subarray(-2048).includes('%%EOF'))
  )
    throw Error('Incomplete PDF. Check the export.');
  if (ext === 'html' && !/<(?:html|!doctype|head|body|meta)\b/i.test(bytes.toString()))
    throw Error('Incomplete HTML export.');
  return bytes.length;
}
async function validateExport(bytes, format, expected, decode) {
  const normalize = (x) =>
    String(x)
      .normalize('NFKC')
      .replace(/[^\p{L}\p{N}]/gu, '')
      .toLowerCase();
  let text;
  if (format === 'pdf') {
    text = (await decode(bytes)).text;
  } else if (['pptx', 'xlsx'].includes(format)) {
    const zip = await require('jszip').loadAsync(bytes, { checkCRC32: true });
    const sheet = format === 'xlsx';
    const xml = await zip.file(sheet ? 'xl/worksheets/sheet1.xml' : 'ppt/slides/slide1.xml')?.async('string');
    if (!xml || !(sheet ? /<row\b/ : /<a:t\b/).test(xml)) throw Error('Missing Office document content.');
    const strings = sheet && (await zip.file('xl/sharedStrings.xml')?.async('string'));
    text = (xml + (strings || '')).replace(/<[^>]+>/g, '').replace(/&(amp|lt|gt|quot|apos);/g, '');
  } else return;
  const token = normalize(expected ?? '').slice(0, 32);
  if (!text?.trim() || (token && !normalize(text).includes(token)))
    throw Error('Export content could not be confirmed.');
}
function syntax(name, text) {
  if (/\.json$/i.test(name)) JSON.parse(text);
  else if (/\.(?:c?js)$/i.test(name) && !/^\s*(?:import |export )/m.test(text))
    new (require('node:vm').Script)(text);
  else return false;
  return true;
}
function outcome(j) {
  const steps = j.steps;
  if (steps.some((s) => s.status === 'uncertain')) return 'uncertain';
  if (steps.some((s) => s.output?.status === 'running')) return 'running';
  if (steps.every((s) => s.status === 'completed'))
    return steps.every((s) => s.evidence) ? 'verified' : 'partial';
  return steps.some((s) => s.status === 'completed')
    ? 'partial'
    : j.status === 'waiting'
      ? 'waiting'
      : 'failed';
}
function proof(s, result) {
  if (
    !result ||
    result.failed ||
    result.uncertain ||
    result.verified === false ||
    ['running', 'accepted', 'needs_user', 'failed', 'cancelled', 'partial'].includes(result.status)
  )
    return null;
  if (s.tool === 'send' && result.receipt) return 'delivery receipt';
  if (result.verified === true && typeof result.evidence === 'string' && result.evidence.trim())
    return result.evidence;
  if (result.artifactId && result.version) return 'saved revision ' + result.version;
  if (result.url && s.tool === 'verify') return 'verified URL';
  if (s.tool === 'recipient' && result.person) return 'saved contact ID';
  if (s.tool === 'shop' && result.rows?.length) return 'checked listings';
  return null;
}
module.exports = { validateExport, checkFile, syntax, outcome, proof };
