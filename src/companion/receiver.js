(() => {
  if (globalThis.jarvisReceiver) chrome.runtime.onMessage.removeListener(globalThis.jarvisReceiver);
  let run, nonce;
  globalThis.jarvisReceiver = (m, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (m.kind === 'start') {
      nonce = m.nonce;
      run = pageLens();
      reply(true);
      return;
    }
    if (!run || nonce !== m.nonce) return;
    if (m.kind === 'end') {
      run = null;
      nonce = null;
      reply(true);
      return;
    }
    if (m.kind === 'command') {
      run(m.command).then(reply, () => reply({ error: 'The active page changed. Inspect it again.' }));
      return true;
    }
  };
  chrome.runtime.onMessage.addListener(globalThis.jarvisReceiver);
})();
