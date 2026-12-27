'use strict';
// These are display labels only. The Windows helper resolves a fresh Shell item on every use.
const aliases = new Map(
  Object.entries({
    word: 'Microsoft Word',
    excel: 'Microsoft Excel',
    powerpoint: 'Microsoft PowerPoint',
    outlook: 'Microsoft Outlook',
    onenote: 'Microsoft OneNote',
    teams: 'Microsoft Teams',
    'vs code': 'Visual Studio Code',
    vscode: 'Visual Studio Code',
    store: 'Microsoft Store',
    'windows store': 'Microsoft Store',
    'sticky notes': 'Microsoft Sticky Notes',
    photos: 'Microsoft Photos',
    'windows photos': 'Photos',
    'windows calculator': 'Calculator',
  }),
);
const native = new Set(['apps', 'activate', 'windows', 'switchApp', 'inspectApp', 'control', 'folderItems']);
const changing = new Set(['activate', 'switchApp', 'control']);
const local = (op, title, extra = {}) => ({ kind: 'desktop', op, title, ...extra });
function appName(s) {
  return (
    /^[\p{L}\p{N}][\p{L}\p{N} '+()&-]{0,79}$/u.test(s) &&
    !s.includes('&&') &&
    !/\b(cmd|powershell|pwsh|command prompt|terminal|regedit|registry editor|run|uninstall|remove|reset|delete|shutdown|then|script host)\b/i.test(
      s,
    )
  );
}
function installed(text) {
  const match = text
    .trim()
    .replace(/[.!?]+$/, '')
    .match(
      /^(?:(?:please )?(?:open|start|launch) (?:the )?(?:(?:installed |windows )?app )?(.+)|(.+?) (?:kholo|open karo))$/i,
    );
  if (!match) return null;
  const name = (match[1] || match[2]).trim();
  if (!appName(name) || /^(?:a |my |last |previous |new |this |current |next )/i.test(name)) return null;
  const alternative = aliases.get(name.toLowerCase());
  return local('activate', 'Open ' + name, { value: name, alternative, confirm: 'Open ' + name + '?' });
}
function parse(text) {
  let q = text.trim().replace(/[.?!]+$/, '');
  let m;
  if (
    (m = q.match(/^(?:search|filter) (?:this folder|explorer|the current folder) (?:for|by) (.{1,100})$/i)) &&
    !/[\p{C}]/u.test(m[1])
  )
    return local('folderItems', 'Filter current Explorer folder', { value: m[1] });
  q = q
    .replace(/^(?:turn on|enable) (.+) in this app$/i, 'check checkbox $1')
    .replace(/^(?:turn off|disable) (.+) in this app$/i, 'uncheck checkbox $1')
    .replace(/^(?:go to|choose|select) (?:the )?(.+?) tab in this app$/i, 'select tab $1')
    .replace(/^(?:focus|go to) (?:the )?(.+?) field in this app$/i, 'focus field $1');

  if (
    /^(?:(?:show|list|which|what) (?:my |all )?(?:windows |installed |installed windows )?apps(?: are installed)?|installed apps dikhao)$/i.test(
      q,
    )
  )
    return local('apps', 'Installed Windows apps');
  if (/^(?:list|show) (?:my )?(?:open|running) (?:apps|windows)$/i.test(q))
    return local('windows', 'Open windows');
  if (
    /^(?:(?:inspect|list|show|read) (?:the |this |current )?(?:(?:window|app) controls|app|window buttons)|what can (?:I|you) do (?:here|in this app)|(?:app ke )?controls dikhao)$/i.test(
      q,
    )
  )
    return local('inspectApp', 'Inspect active app');
  if (
    /^(?:(?:show|list|read) (?:the )?(?:folder contents|explorer files|files in (?:this folder|explorer))|is folder ki files dikhao)$/i.test(
      q,
    )
  )
    return local('folderItems', 'List current Explorer folder');
  if (
    (m = q.match(/^(?:switch to|focus window|bring up) (.+)$/i)) &&
    !/^(?:(?:the|browser) )?tab\b| tab$/i.test(m[1]) &&
    /^[^\p{C}]{1,120}$/u.test(m[1])
  )
    return local('switchApp', 'Switch to ' + m[1], { value: m[1], confirm: 'Switch to ' + m[1] + '?' });
  if (
    (m = q.match(
      /^(?:focus|select|expand|collapse|check|uncheck) (?:the )?(field|item|tab|button|menu|checkbox|folder|file|control) (.+)$/i,
    )) &&
    m[2].length <= 120 &&
    !/[\p{C}]/u.test(m[2])
  ) {
    const verb = q.split(' ')[0].toLowerCase();
    return local('control', q, { verb, role: m[1].toLowerCase(), value: m[2], confirm: q + '?' });
  }
  return null;
}
// Offer examples only from observed labels. Never execute text supplied by the window.
function guide(result) {
  const suggestions = new Set();
  const verbs = {
    field: 'Focus',
    item: 'Select',
    tab: 'Select',
    menu: 'Expand',
    button: 'Click',
    checkbox: 'Check',
  };
  for (const row of (result.detail || '').split(/\r?\n/)) {
    const m = /^(field|item|tab|menu|button|checkbox) ([\p{L}\p{N}][\p{L}\p{N} -]{0,39})$/u.exec(row);
    if (!m || /\b(delete|remove|send|pay|submit|order|buy|install|close|and|then)\b/i.test(m[2])) continue;
    const role = m[1] === 'button' ? '' : m[1] + ' ';
    suggestions.add(verbs[m[1]] + ' ' + role + m[2]);
    if (suggestions.size >= 4) break;
  }
  return suggestions.size
    ? {
        ...result,
        detail: 'Try saying\n' + [...suggestions].join('\n') + '\n\nVisible controls\n' + result.detail,
      }
    : result;
}
module.exports = { native, changing, parse, installed, guide };
