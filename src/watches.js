'use strict';
const { publicFile, publicUrl, extract } = require('./research');
const { createHash } = require('node:crypto');
const { offers } = require('./connectors');
const hour = 3600000;
function pageSpec(q) {
  const m =
    /^(?:monitor|watch|track) (https:\/\/[^\s]+?)(?: (?:for changes|every (\d{1,2}) hours?|hourly|daily))?$/i.exec(
      q,
    );
  if (!m) return;
  const url = publicUrl(m[1]);
  if (new URL(url).search) throw Error('Use a public page without query parameters for recurring checks.');
  return { url, hours: /daily$/i.test(q) ? 24 : Math.max(1, Math.min(24, Number(m[2]) || 1)) };
}
async function observe(spec, signal, load = publicFile) {
  const f = await load(spec.url, signal);
  if (f.url !== spec.url || !/html|text\/plain/.test(f.type))
    throw Error('The watched page changed address or format.');
  if (spec.offer) {
    const rows = offers(f, spec.opts).filter((r) =>
      ['gtin', 'name', 'seller', 'currency', 'url'].every((k) => r[k] === spec.offer[k]),
    );
    if (rows.length !== 1) throw Error('Listing changed. I could not confirm the same product and seller.');
    return rows[0].price;
  }
  const page = extract(f.bytes.toString(), f.url, '', f.type);
  if (!page.excerpt || /captcha|access denied|sign in|just a moment/i.test(page.title))
    throw Error('Public page unavailable.');
  return createHash('sha256')
    .update(page.title + '\n' + page.excerpt)
    .digest('hex');
}
function watches(q) {
  return q.list().filter((j) => j.status === 'completed' && j.watch && !j.watch.stopped);
}
function control(q, text) {
  const m = /^(list|show|stop|cancel) (?:my )?(?:watches|monitors|watch|monitor)(?: (\d+))?$/i.exec(text);
  if (!m) return;
  const list = watches(q);
  if (!list.length) return 'No active monitors in this project.';
  const labels = list.map(
    (j, i) =>
      i +
      1 +
      '. ' +
      new URL(j.watch.url).hostname +
      ' · ' +
      (j.watch.offer?.name || new URL(j.watch.url).pathname) +
      ' · every ' +
      j.watch.hours +
      ' h',
  );
  if (/^(?:show|list)$/i.test(m[1])) return labels.join('\n');
  const j = m[2] ? list[Number(m[2]) - 1] : list.length === 1 ? list[0] : null;
  if (!j) return 'Which monitor? Say “stop monitor” and its number.\n' + labels.join('\n');
  j.watch.stopped = true;
  if (q.save(j) === false) {
    j.watch.stopped = false;
    throw Error('Storage unavailable. Turn off background tasks to pause checks.');
  }
  return 'Monitor stopped.';
}
async function tick(q, allowed, notify, now = Date.now(), load = publicFile) {
  if (q.polling || !allowed() || q.private || q.suspended || !q.store) return;
  const eligible = () =>
    q.settings.autonomy !== false &&
    allowed() &&
    !q.private &&
    !q.suspended &&
    q.settings.background &&
    q.settings.research &&
    q.settings.projectTools;
  if (!eligible()) return;
  q.polling = true;
  try {
    const j = watches(q)
      .filter((j) => j.watch.next <= now)
      .sort((a, b) => a.watch.next - b.watch.next)[0];
    if (!j) return;
    const w = j.watch;
    const current = () => eligible() && watches(q).includes(j) && j.watch === w;
    let message;
    if (w.until <= now) {
      w.stopped = true;
      message = 'Monitor expired after 30 days.';
    } else
      try {
        const value = await observe(w, AbortSignal.timeout(12000), load);
        if (!current()) return;
        if (w.offer ? value < w.value : value !== w.value)
          message = w.offer
            ? 'Price dropped to ' + w.offer.currency + ' ' + value + ' before shipping.'
            : 'The monitored page excerpt changed.';
        w.value = value;
        w.failures = 0;
      } catch {
        if (!current()) return;
        w.failures = (w.failures || 0) + 1;
        if (w.failures >= 3) {
          w.stopped = true;
          message = 'Monitoring stopped after three failed checks. Review the page.';
        }
      }
    w.next = now + w.hours * hour;
    if (q.save(j) !== false && message) notify(message + ' ' + new URL(w.url).hostname, w.url);
  } finally {
    q.polling = false;
  }
}
async function start(j, s, c, q, load) {
  if (!q.store || j.privateSession || q.private)
    throw Object.assign(Error('Monitoring needs secure storage outside private mode.'), { waiting: true });
  const offer = j.steps[s.data.source]?.output?.offer;
  const opts = j.steps[s.data.price]?.output?.opts;
  const spec = s.data.url
    ? pageSpec('watch ' + s.data.url + ' every ' + s.data.hours + ' hours')
    : offer && opts
      ? { offer, opts, url: offer.url, hours: 1 }
      : null;
  if (!spec)
    throw Object.assign(Error('A verified listing is needed to monitor a price.'), { waiting: true });
  if (
    !(await c.confirm(
      'Check this public page every ' + spec.hours + ' h for 30 days while Jarvis runs?',
      spec.url,
    ))
  )
    throw Object.assign(Error('Monitoring declined.'), { waiting: true });
  c.check();
  const value = await observe(spec, c.signal, load);
  c.check();
  c.commit();
  j.watch = { ...spec, value, next: Date.now() + spec.hours * hour, until: Date.now() + 720 * hour };
  if (q.save(j) === false) {
    delete j.watch;
    throw Error('Monitor could not be persisted.');
  }
  return {
    verified: true,
    evidence: 'saved monitor',
    text:
      'Checking ' +
      new URL(spec.url).hostname +
      ' every ' +
      spec.hours +
      ' h for 30 days while Jarvis runs. Say “list monitors” to review.',
  };
}
module.exports = { pageSpec, tick, control, start, observe };
