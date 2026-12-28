'use strict';
const { randomUUID } = require('node:crypto');
const lens = require('./companion/lens');
const write = new Set(['fill', 'clear', 'choose', 'check', 'uncheck', 'press', 'focus', 'reveal']);
function parse(input) {
  let q = input
    .trim()
    .replace(/^(?:hey )?jarvis[, ]+/i, '')
    .replace(/^(?:please |can you )/i, '');
  const shared = /^(?:(?:on|in) (?:the |my )?shared tab[, ]+|shared tab[, ]+)/i.test(q);
  if (shared) q = q.replace(/^(?:(?:on|in) (?:the |my )?shared tab[, ]+|shared tab[, ]+)/i, '');
  const action = (op, title, fields = {}) => ({
    kind: 'web',
    op,
    title,
    shared,
    ...fields,
    ...(write.has(op) ? { confirm: title + '?' } : {}),
  });
  let m;
  if (!shared && /^(?:pair|connect) (?:my |personal )?browser$/i.test(q))
    return action('pair', 'Connect a personal tab', {
      confirm: 'Set up one-tab sharing and copy a temporary pairing code to the clipboard?',
    });
  if (!shared && /^(?:disconnect browser|stop sharing (?:my |the )?tab|stop browser sharing)$/i.test(q))
    return action('disconnect', 'Stop browser sharing');
  if (!shared && /^(?:show|check) browser connection$/i.test(q))
    return action('status', 'Browser connection');
  if (
    !shared &&
    (m = /^(?:(?:open|launch|start|use) (?:google |microsoft )?(chrome|edge)|(chrome|edge) kholo)$/i.exec(q))
  )
    return action('channel', 'Open ' + (m[1] || m[2]), {
      channel: (m[1] || m[2]).toLowerCase() === 'edge' ? 'msedge' : 'chrome',
    });
  if (
    /^(?:(?:inspect|map) (?:this |the )?(?:web ?page|page|website|browser tab)|(?:show|list) (?:page actions|browser controls|interactive elements)|(?:is )?page (?:ke )?controls dikhao|what can you do on this page)[?.!]?$/i.test(
      q,
    )
  )
    return action('list', 'Inspect page');
  if (/^(?:read|show|list) (?:the |this )?(?:page outline|headings|page headings)$/i.test(q))
    return action('outline', 'Page outline');
  if (/^(?:read|show) (?:the |my )?(?:selection|selected text)(?: on this page)?$/i.test(q))
    return action('selection', 'Read selection');
  if (shared && /^read (?:this |the )?page$/i.test(q)) return action('read', 'Read shared page');
  if (shared && (m = /^scroll (up|down)$/i.exec(q)))
    return action('scroll', 'Scroll shared page', { direction: m[1].toLowerCase() });
  if (!shared && (m = /^wait for (?:text )?(.{1,120}) on (?:the |this )?page$/i.exec(q)))
    return action('wait', 'Wait for page text', { label: m[1] });
  if (!shared && /^(?:duplicate|copy) (?:this |the |current )?(?:browser )?tab$/i.test(q))
    return action('duplicate', 'Open a copy of this tab', {
      confirm: 'Open a copy of the current page URL?',
    });
  if (!shared && /^(?:restore|reopen) (?:the )?(?:last )?closed tab$/i.test(q))
    return action('restore', 'Restore last tab', { confirm: 'Reopen the last page closed by Jarvis?' });
  const target = (op, label, value, role) => {
    label = label.trim();
    const num = /^(?:control|element) (?:number )?(\d{1,3})$/i.exec(label);
    if (
      !label ||
      label.length > 140 ||
      /[\p{C}]/u.test(label + (value || '')) ||
      value?.length > 1000 ||
      (num && !+num[1])
    )
      return action('help', 'Check page command');
    return action(
      op,
      {
        fill: 'Fill field',
        clear: 'Clear field',
        choose: 'Choose option',
        press: 'Press page button',
        check: 'Check box',
        uncheck: 'Uncheck box',
        focus: 'Focus field',
        reveal: 'Scroll to control',
      }[op],
      { label, value, role, index: num ? +num[1] : undefined },
    );
  };
  if ((m = /^fill (?:the )?(?:(?:web|page|browser) )?(?:field )?(.+?) with (.+)$/i.exec(q)))
    return target('fill', m[1], m[2], 'field');
  if ((m = /^(?:enter|type) (.+?) (?:in|into) (?:the )?(?:web|page|browser) field (.+)$/i.exec(q)))
    return target('fill', m[2], m[1], 'field');
  if ((m = /^(.+?) field (?:mein|me) (.+?) (?:likho|bharo|daalo)$/i.exec(q)))
    return target('fill', m[1], m[2], 'field');
  if (
    (m = /^(?:select|choose) (.+?) (?:from|in) (?:the )?(?:(?:page|browser) )?(?:dropdown )?(.+)$/i.exec(
      q,
    )) &&
    !/ in this app$/i.test(q)
  )
    return target('choose', m[2], m[1], 'dropdown');
  if ((m = /^(clear|focus) (?:the )?(?:browser |page |web )field (.+)$/i.exec(q)))
    return target(m[1].toLowerCase(), m[2], null, 'field');
  if ((m = /^(check|uncheck) (?:the )?(?:web |browser |page )(?:checkbox )?(.+)$/i.exec(q)))
    return target(m[1].toLowerCase(), m[2]);
  if (
    (m =
      /^(?:press|click|tap) (?:the )?(?:(?:web |page |browser )?button (.+)|((?:control|element) (?:number )?\d+)|(.+?) on (?:the |this )?page)$/i.exec(
        q,
      ))
  )
    return target('press', m[1] || m[2] || m[3], null, 'button');
  if ((m = /^(.+?) (?:button par click karo|button dabao)$/i.exec(q)))
    return target('press', m[1], null, 'button');
  if ((m = /^scroll to ((?:control|element) \d+)$/i.exec(q))) return target('reveal', m[1]);
  if (shared || /^(?:fill (?:web |page |browser )?field |(?:press|click) (?:page|browser) button )/i.test(q))
    return action('help', 'Check page command');
  return null;
}
class WebTools {
  constructor(owner) {
    this.owner = owner;
    this.reset();
  }
  reset() {
    this.pending = new WeakMap();
    for (const dispose of this.disposers || []) dispose();
    this.disposers = new Set();
    this.handles = new WeakMap();
    this.bridge?.close();
    this.bridge = null;
  }
  async current() {
    const context = this.owner.context,
      tabs = context?.pages() || [];
    const page = await this.owner.currentTab(tabs);
    if (!page || !/^https?:\/\//i.test(page.url()) || (await page.evaluate(() => document.hidden)))
      throw Error('Select a visible webpage in the Jarvis browser first.');
    return page;
  }
  async handle(page) {
    let h = this.handles.get(page);
    if (!h) {
      h = await page.evaluateHandle(lens);
      this.handles.set(page, h);
      const disposers = this.disposers;
      const dispose = () => {
        disposers.delete(dispose);
        this.handles.delete(page);
        page.off('framenavigated', clear);
        page.off('close', dispose);
        void h.dispose().catch(() => {});
      };
      const clear = (frame) => {
        if (frame === page.mainFrame()) dispose();
      };
      disposers.add(dispose);
      page.once('close', dispose);
      page.on('framenavigated', clear);
    }
    return h;
  }
  async send(page, request, signal) {
    signal?.throwIfAborted();
    let result;
    if (!page) {
      if (!this.bridge) throw Error('Pair your browser and share one tab first.');
      result = await this.bridge.request(request, signal);
    } else {
      if ((await this.current()) !== page) throw Error('The active tab changed.');
      const h = await this.handle(page);
      signal?.throwIfAborted();
      result = await h.evaluate((fn, r) => fn(r), request);
    }
    signal?.throwIfAborted();
    if (result?.error) throw Error(result.error);
    return result;
  }
  async prepare(a, signal) {
    if (!write.has(a.op)) return a;
    const page = a.shared ? null : await this.current();
    const id = randomUUID(),
      url = page?.url();
    const info = await this.send(
      page,
      {
        mode: 'prepare',
        op: a.op,
        index: a.index,
        value: a.op === 'choose' ? a.value : undefined,
        label: a.label,
        role: a.role,
        id,
      },
      signal,
    );
    const next = {
      ...a,
      confirm: a.title + ' “' + info.name + '” on ' + info.host + '?',
      preview: [info.replacing ? 'Existing text will be replaced.' : '', a.value || '']
        .filter(Boolean)
        .join('\n'),
    };
    this.pending.set(next, {
      id,
      page,
      url,
      value: a.op === 'fill' ? a.value : undefined,
      expires: Date.now() + 60000,
    });
    return next;
  }
  async run(a, signal, stage) {
    signal?.throwIfAborted();
    if (a.op === 'help')
      throw Error('Try “inspect page”, “fill field City with Delhi” or “click button Search”.');
    if (a.op === 'pair') {
      this.reset();
      if (!this.owner.pair) throw Error('Pair from the main Jarvis window.');
      this.bridge = await this.owner.pair(signal);
      return {
        verified: true,
        evidence: 'temporary pairing listener',
        private: true,
        text: 'Pairing code copied for two minutes. Load the extension folder, then use its icon on the tab to share.',
      };
    }
    if (a.op === 'status')
      return {
        verified: true,
        evidence: 'tab bridge heartbeat',
        text: this.bridge?.connected ? 'One tab is shared.' : 'No personal tab is shared.',
      };
    if (a.op === 'disconnect') {
      this.reset();
      return { verified: true, evidence: 'listener disposed', text: 'Browser sharing stopped.' };
    }
    if (write.has(a.op)) {
      const token = this.pending.get(a);
      this.pending.delete(a);
      if (!token || Date.now() > token.expires || token.page?.url() !== token.url)
        throw Error('The approved tab changed or expired. Inspect again.');
      const { page, id, url } = token;
      try {
        return await this.send(page, { mode: 'apply', id, value: token.value }, signal);
      } catch (e) {
        signal?.throwIfAborted();
        if (
          page &&
          a.op === 'press' &&
          !page.isClosed() &&
          page.url() !== url &&
          /^https?:/.test(page.url()) &&
          /execution context was destroyed/i.test(e.message)
        )
          return {
            verified: true,
            evidence: 'navigation observed',
            text: 'The button opened a different page.',
          };
        throw e;
      }
    }
    const page = a.shared ? null : await this.current();
    if (a.op === 'wait') {
      stage?.('Waiting for page text');
      const until = Date.now() + 12000,
        url = page.url();
      while (Date.now() < until) {
        signal?.throwIfAborted();
        if (page.url() !== url || page !== (await this.current())) throw Error('Page changed while waiting.');
        if (await page.getByText(a.label, { exact: false }).first().isVisible())
          return { verified: true, text: 'The requested text is visible.', evidence: 'visible text' };
        await require('node:timers/promises').setTimeout(200, undefined, { signal });
      }
      return { verified: false, text: 'The requested text did not appear within 12 seconds.' };
    }
    const result = await this.send(page, { mode: a.op, direction: a.direction }, signal);
    if (result.rows) {
      const lines = result.rows.map(
        (r, i) =>
          i +
          1 +
          '. ' +
          r.role +
          ' · ' +
          (r.name || 'Unlabelled') +
          (r.disabled ? ' · disabled' : '') +
          (r.options.length ? ' · ' + r.options.join(' / ') : ''),
      );
      return {
        verified: !!lines.length,
        text: lines.length
          ? 'Found ' + lines.length + ' controls. Choose by label or number.'
          : 'No visible controls.',
        detail: lines.join('\n').slice(0, 16000),
        private: true,
        evidence: 'visible controls',
      };
    }
    if (typeof result.content === 'string')
      return {
        verified: !!result.content,
        evidence: 'visible document text',
        private: true,
        text: result.content.slice(0, 450) || 'No readable text.',
        detail: result.content,
      };
    return result;
  }
}
module.exports = { WebTools, parse, write };
