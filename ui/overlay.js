'use strict';
const $ = (id) => document.getElementById(id);
const call = window.jarvis.call;
const orb = new Orb($('ring'), true);
const canAnimate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let approval;
function render(view) {
  const { phase, query, title, text, caption, message, preview, id } = view;
  const motion = canAnimate && view.motion !== false;
  const progress = view.progress;
  document.body.classList.toggle('reduce', !motion);
  $('pill').dataset.phase = phase;
  $('pill').dataset.activity =
    phase === 'working'
      ? /retry|recover|reconnect|restor/i.test(title)
        ? 'recovery'
        : /search|research|sources|compar/i.test(title)
          ? 'research'
          : progress
            ? 'executing'
            : 'thinking'
      : view.quick || view.projectChoice
        ? 'question'
        : phase;
  $('pill').classList.toggle('large', !!view.large);
  $('pill').classList.toggle('follow', !!view.follow);

  $('progress').hidden = !progress;
  if (progress) {
    $('track').replaceChildren(
      ...Array.from({ length: Math.min(64, progress.total) }, (_, i) => {
        // Keep the active step visible for long workflows.
        i += Math.max(0, Math.min(progress.total - 64, (progress.i || 0) - 32));
        const span = document.createElement('span');
        span.className = progress.states
          ? {
              completed: 'passed',
              running: 'now',
              failed: 'broken',
              waiting: 'broken',
              uncertain: 'broken',
              approval: 'now',
            }[progress.states[i]] || ''
          : i < progress.i
            ? 'passed'
            : i === progress.i
              ? 'now'
              : '';
        return span;
      }),
    );
    $('step').textContent = progress.jobs
      ? progress.complete +
        ' / ' +
        progress.total +
        ' completed · ' +
        (progress.concurrent > 1
          ? progress.concurrent + ' steps in parallel'
          : progress.jobs === 1 && progress.verified
            ? progress.verified + ' verified'
            : progress.jobs + ' active ' + (progress.jobs === 1 ? 'request' : 'requests'))
      : progress.count
        ? progress.count + ' of ' + progress.total + ' sources checked'
        : 'Step ' +
          (progress.i + 1) +
          ' of ' +
          progress.total +
          (progress.i ? '  ·  ✓ ' + progress.done.at(-1) : '  ·  ' + progress.label);
  }
  const compact = phase === 'compact';
  // Paint a single orb while idle. Keep background GPU usage low.
  orb.update(phase, motion && !compact, phase !== 'idle');
  document.body.classList.toggle('compact', compact);
  $('expand').title =
    compact && view.panelShortcut ? 'Open dashboard · Ctrl + Alt + Shift + ↓' : 'Open dashboard';
  $('stop').title = compact ? 'Turn off compact panel · Restore from tray' : 'Dismiss';
  $('stop').setAttribute('aria-label', $('stop').title);
  approval = id;
  const review = phase === 'approval';
  $('review').hidden = !review;
  $('shot').hidden = !view.image;
  if (view.image) $('shot').src = view.image;
  else $('shot').removeAttribute('src');
  const invite = $('invite'),
    item =
      (view.calendarId && { id: view.calendarId, labels: ['Open event', 'Snooze 10 min', 'Dismiss'] }) ||
      view.invitation ||
      (view.quick && {
        id: view.quick.questionId,
        labels: view.quick.labels.length ? view.quick.labels : ['Answer in Assistant'],
      });
  invite.hidden = !item;
  if (invite.dataset.offer !== (item?.id || '')) {
    invite.dataset.offer = item?.id || '';
    invite.replaceChildren(
      ...(item?.labels || []).map((text, index) => {
        const b = document.createElement('button');
        b.textContent = text;
        b.className = index ? 'secondary' : 'primary';
        b.onclick = () =>
          (view.calendarId
            ? call('calendarAlert', { id: item.id, index })
            : view.quick
              ? view.quick.labels.length
                ? call('quickAnswer', { questionId: item.id, index })
                : call('dashboard')
              : call('invitation', { id: item.id, index })
          ).catch(() => call('dashboard'));
        return b;
      }),
    );
  }
  $('more').hidden = !!item || !['done', 'speaking', 'error'].includes(phase);
  document.querySelector('.pulse').hidden = !['listening', 'working', 'speaking'].includes(phase);
  if (phase === 'working' && motion && $('stage').textContent !== title + '…')
    $('stage').animate(
      [
        { opacity: 0, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      { duration: 210 },
    );
  $('stage').textContent =
    {
      compact:
        { ready: 'Wake on', loading: 'Starting…', error: 'Check mic', listening: 'Listening' }[
          view.microphone
        ] || 'Mic off',
      listening: view.follow ? 'Follow-up · Listening' : 'Listening',
      approval: 'Review request',
      working: title + '…',
      done: title,
      error: 'Check request',
      speaking: title,
    }[phase] || '';
  const line = $('caption');
  line.textContent = review
    ? message
    : phase === 'listening'
      ? query || (view.follow ? 'Anything else?' : 'Go ahead…')
      : phase === 'working'
        ? view.aside || query
        : caption || text || '';
  if (
    phase === 'speaking' &&
    caption &&
    Number.isInteger(view.at) &&
    view.length > 0 &&
    line.textContent === caption
  ) {
    const mark = document.createElement('mark');
    mark.textContent = caption.slice(view.at, view.at + view.length);
    line.replaceChildren(caption.slice(0, view.at), mark, caption.slice(view.at + view.length));
  }
  $('excerpt').textContent = preview || '';
  $('excerpt').scrollTop = 0;
  line.scrollTop = phase === 'listening' ? line.scrollHeight : 0;
  if (!review && phase !== 'listening' && line.scrollHeight > line.clientHeight) {
    let fullText = line.textContent.trim().slice(0, 280);
    while (line.scrollHeight > line.clientHeight && fullText.length > 1) {
      fullText = fullText.slice(0, Math.max(0, fullText.length - 6));
      line.textContent = fullText + '…';
    }
  }
}
window.jarvis.listen((name, data) => {
  if (name === 'view') {
    render(data);
    if (data.deliveryId)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (!document.hidden) call('calendarPresented', data.deliveryId);
        }),
      );
  }
  if (name === 'level') orb.target = data;
});
$('stop').onclick = () => call(document.body.classList.contains('compact') ? 'dismissPanel' : 'cancel');
$('expand').onclick = () => call('dashboard');
$('pill').onclick = (event) => {
  if (document.body.classList.contains('compact') && !event.target.closest('button')) call('dashboard');
};
$('more').onclick = () => call('details');
$('approve').onclick = () => call('approve', { id: approval, ok: true });
$('decline').onclick = () => call('approve', { id: approval, ok: false });
call('overlayReady');
