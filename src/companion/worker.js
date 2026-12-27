'use strict';
let live;
async function post(s, op, data) {
  const res = await fetch('http://127.0.0.1:' + s.port + '/' + op, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + s.key, 'Content-Type': 'application/json' },
    body: JSON.stringify(data || {}),
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw Error('Disconnected');
  return res.json();
}
function stop(s = live) {
  if (!s || live !== s) return;
  live = null;
  chrome.action.setBadgeText({ text: '' });
  void chrome.tabs.sendMessage(s.tab, { kind: 'end', nonce: s.nonce }, { documentId: s.doc }).catch(() => {});
  void post(s, 'stop').catch(() => {});
}
async function listen(s) {
  try {
    while (s === live) {
      const next = await post(s, 'next');
      if (live !== s) break;
      if (!next.id) continue;
      const tab = await chrome.tabs.get(s.tab);
      if (!tab.active || live !== s) break;
      const result = await chrome.tabs.sendMessage(
        s.tab,
        { nonce: s.nonce, kind: 'command', command: next.command },
        { documentId: s.doc },
      );
      if (live !== s) break;
      await post(s, 'result', { id: next.id, result });
    }
  } catch {
  } finally {
    stop(s);
  }
}
async function start(code) {
  if (live) throw Error();
  const match = /^(\d{4,5})-([a-f0-9]{48})$/.exec(code);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!match || !tab || tab.incognito || !/^https?:\/\//.test(tab.url)) throw Error();
  const s = { port: match[1], key: match[2], tab: tab.id, window: tab.windowId, nonce: crypto.randomUUID() };
  const [injection] = await chrome.scripting.executeScript({
    target: { tabId: s.tab },
    files: ['lens.js', 'receiver.js'],
  });
  s.doc = injection.documentId;
  if (!s.doc) throw Error();
  const session = await post(s, 'pair');
  if (!/^[0-9a-f]{64}$/.test(session.session)) throw Error();
  s.key = session.session;
  live = s;
  try {
    await chrome.tabs.sendMessage(s.tab, { kind: 'start', nonce: s.nonce }, { documentId: s.doc });
    if (!(await chrome.tabs.get(s.tab)).active || live !== s) throw Error();
    chrome.action.setBadgeText({ text: 'ON' });
    void listen(s);
  } catch (e) {
    stop(s);
    throw e;
  }
}
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL('popup.html')) return;
  (async () => {
    if (m.op === 'stop') stop();
    else if (m.op === 'pair') await start(m.code);
    reply({ active: !!live });
  })().catch(() => reply({ error: 'Use a fresh code on a regular website in this browser.' }));
  return true;
});
chrome.tabs.onActivated.addListener((t) => {
  if (live && live.window === t.windowId && live.tab !== t.tabId) stop();
});
chrome.tabs.onRemoved.addListener((id) => {
  if (live?.tab === id) stop();
});
chrome.tabs.onUpdated.addListener((id, c) => {
  if (live?.tab === id && c.status === 'loading') stop();
});
