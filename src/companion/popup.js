'use strict';
const field = document.querySelector('input'),
  btn = document.querySelector('button'),
  info = document.getElementById('info');
let sharing = false;
function render(v) {
  sharing = !!v.active;
  btn.disabled = false;
  field.hidden = sharing;
  field.required = !sharing;
  document.getElementById('title').textContent = sharing ? 'Sharing this tab' : 'Share this tab';
  info.textContent =
    v.error ||
    (sharing
      ? 'In Jarvis, say “On shared tab, inspect page”.'
      : 'Say “Pair browser” in Jarvis. Paste the temporary code to let Jarvis read and control this page.');
  btn.textContent = sharing ? 'Stop sharing' : 'Share for 15 minutes';
}
chrome.runtime.sendMessage({ op: 'status' }).then(render);
document.querySelector('form').onsubmit = async (e) => {
  e.preventDefault();
  btn.disabled = true;
  const code = field.value.trim();
  field.value = '';
  try {
    render(await chrome.runtime.sendMessage({ op: sharing ? 'stop' : 'pair', code }));
  } catch {
    render({ error: 'Reconnect in Jarvis.' });
  }
};
