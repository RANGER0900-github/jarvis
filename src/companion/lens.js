// This function also runs in the extension's isolated world. Only structured data crosses the boundary.
function pageLens() {
  let snapshot, pending;
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim().slice(0, 140);
  const failure = (text) => ({ error: text });
  const sensitive =
    /pass(word|code|key)|one.time|\botp\b|secret|token|bank.?account|account.?number|routing.?number|credit.?card|card.?number|cc-|\b(pin|cvc|cvv|ssn|captcha|iban|2fa)\b|security code|authenticator|verification code|recovery (code|phrase)|api.?key/i;
  const manual =
    /\b(pay|order|purchase|confirm|submit|transfer|delete|remove|subscribe|sign in|log in|sign up|send|post|publish|buy|checkout|allow|accept|authorize|agree|install|download|upload|permission|consent|terms|privacy policy|grant)\b/i;
  const visible = (e) => {
    const win = e.ownerDocument.defaultView;
    if (
      !win ||
      !e.isConnected ||
      e.closest('[inert],[hidden],[aria-hidden=true]') ||
      !e.getClientRects().length
    )
      return false;
    const css = win.getComputedStyle(e);
    return css.visibility === 'visible' && css.display !== 'none' && css.opacity !== '0';
  };
  function inspect(e) {
    const tag = e.localName,
      type = String(e.type || '').toLowerCase();
    let role = { select: 'dropdown', textarea: 'field', summary: 'button', button: 'button', a: 'link' }[tag];
    if (tag === 'input')
      role = ['checkbox', 'radio'].includes(type)
        ? type
        : ['text', 'email', 'tel', 'number', 'url', 'search', 'date', 'time', 'month'].includes(type)
          ? 'field'
          : ['submit', 'button'].includes(type)
            ? 'button'
            : null;
    else if (!role && e.getAttribute('role') === 'button') role = 'button';
    if (!role || !visible(e)) return;
    const root = e.getRootNode();
    const labelled = (e.getAttribute('aria-labelledby') || '')
      .split(/\s+/)
      .slice(0, 6)
      .map((id) => id && root.getElementById(id)?.textContent)
      .join(' ')
      .trim();
    let labelText = '';
    if (e.labels?.length) {
      const copy = e.labels[0].cloneNode(true);
      for (const child of copy.querySelectorAll('select,input,textarea,button,[hidden],[aria-hidden=true]'))
        child.remove();
      labelText = copy.textContent.trim();
    }
    const name = clean(
      labelled ||
        e.getAttribute('aria-label') ||
        labelText ||
        e.placeholder ||
        e.title ||
        (['link', 'button'].includes(role) ? e.innerText || e.value : '') ||
        e.name,
    );
    if (sensitive.test([name, e.id, e.name, e.autocomplete, e.placeholder].join(' '))) return;
    const disabled = e.matches(':disabled,[aria-disabled="true"],[readonly]');
    const options =
      role === 'dropdown'
        ? Array.from(e.options)
            .slice(0, 80)
            .filter((x) => !x.matches(':disabled'))
            .map((x) => clean(x.label))
        : [];
    return { role, name, disabled, options };
  }
  function scan() {
    const rows = [];
    let left = 12000;
    function walk(root, depth) {
      if (!root || depth > 5) return;
      const tree = root.ownerDocument || root,
        walker = tree.createTreeWalker(root, 1);
      while (rows.length < 100 && left-- > 0) {
        const e = walker.nextNode();
        if (!e) break;
        if (e.matches('input,textarea,select,button,summary,a[href],[role=button]')) {
          const info = inspect(e);
          if (info) rows.push({ e, ...info });
        }
        if (e.shadowRoot && visible(e)) walk(e.shadowRoot, depth + 1);
        if (e.localName === 'iframe' && visible(e)) {
          try {
            if (e.contentDocument && e.contentWindow.location.origin === location.origin)
              walk(e.contentDocument, depth + 1);
          } catch {}
        }
      }
    }
    walk(document, 0);
    return rows;
  }
  function fingerprint(e) {
    return JSON.stringify([
      inspect(e),
      e.ownerDocument.URL,
      e.type,
      e.id,
      e.name,
      e.form?.action,
      e.form?.method,
      e.formAction,
      e.getAttribute('aria-expanded'),
      e.getAttribute('aria-pressed'),
      e.checked,
      e.value,
      e.selectedIndex,
      e.options &&
        Array.from(e.options)
          .slice(0, 80)
          .map((o) => [o.label, o.value, o.disabled]),
    ]);
  }
  function target(a) {
    const rows = scan();
    if (a.index) {
      const prev = snapshot?.rows[a.index - 1];
      if (
        !prev ||
        snapshot.url !== location.href ||
        Date.now() > snapshot.until ||
        !rows.some((x) => x.e === prev.e && x.name === prev.name && x.role === prev.role)
      )
        return failure('The numbered controls changed. Say “inspect page” again.');
      return prev;
    }
    const names = rows.filter(
      (r) => (!a.role || r.role === a.role) && r.name.toLowerCase() === a.label.toLowerCase(),
    );
    if (names.length !== 1)
      return failure(
        names.length
          ? 'Several controls match. Inspect the page and give a control number.'
          : 'No unique visible match. Inspect the page or check the label.',
      );
    return names[0];
  }
  function prepare(a) {
    pending = null;
    const row = target(a);
    if (row.error) return row;
    const { e, name, role } = row;
    if (
      !name ||
      row.disabled ||
      (!(
        {
          fill: ['field'],
          clear: ['field'],
          choose: ['dropdown'],
          check: ['checkbox', 'radio'],
          uncheck: ['checkbox'],
          press: ['button'],
          focus: ['field', 'dropdown', 'button'],
          reveal: ['button', 'field', 'dropdown', 'link', 'checkbox', 'radio'],
        }[a.op] || []
      ).includes(role) &&
        a.op !== 'reveal')
    )
      return failure('That control does not support this action. Use “list links” for navigation.');
    if (!['focus', 'reveal'].includes(a.op) && (manual.test(name) || sensitive.test(name)))
      return failure('Please handle sensitive actions directly in the browser.');
    if (
      a.op === 'press' &&
      e.form &&
      e.type === 'submit' &&
      !/^(?:search|find|filter|go|show results)$/i.test(name)
    )
      return failure('Please review and submit this form in the browser.');
    if (
      a.op === 'choose' &&
      (e.multiple || row.options.filter((x) => x.toLowerCase() === a.value.toLowerCase()).length !== 1)
    )
      return failure('Choose one available option from “inspect page”.');
    pending = { a, e, url: location.href, signature: fingerprint(e), until: Date.now() + 60000 };
    return { name, role, host: location.host, replacing: ['fill', 'clear'].includes(a.op) && !!e.value };
  }
  function valid(id) {
    if (
      !pending ||
      id !== pending.a.id ||
      pending.until < Date.now() ||
      pending.url !== location.href ||
      document.hidden
    )
      return false;
    const { e, signature } = pending;
    return visible(e) && signature === fingerprint(e) && target(pending.a).e === e;
  }
  function unobscured(e) {
    let node = e;
    for (let depth = 0; depth < 8; depth++) {
      const box = node.getBoundingClientRect(),
        root = node.getRootNode();
      const hit = root.elementFromPoint(
        Math.max(0, box.left) +
          Math.min(box.width, node.ownerDocument.defaultView.innerWidth - Math.max(0, box.left)) / 2,
        Math.max(0, box.top) +
          Math.min(box.height, node.ownerDocument.defaultView.innerHeight - Math.max(0, box.top)) / 2,
      );
      if (!hit || !(node === hit || node.contains(hit))) return false;
      node = root.host || node.ownerDocument.defaultView.frameElement;
      if (!node) return true;
    }
    return false;
  }
  async function apply(id, value) {
    if (!valid(id)) return failure('Page, field or tab changed. Inspect again.');
    const { a, e } = pending,
      win = e.ownerDocument.defaultView;
    e.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (!valid(id) || !unobscured(e)) return failure('Control covered or changed. Review the page.');
    pending = null;
    const state = () =>
        [
          e.getAttribute('aria-expanded'),
          e.getAttribute('aria-pressed'),
          e.parentElement?.open,
          e.disabled,
          e.getAttribute('aria-disabled'),
          e.getAttribute('aria-label'),
          e.innerText,
          e.getRootNode().getElementById(e.getAttribute('aria-controls') || '')?.hidden,
          location.href,
        ].join('|'),
      prior = state();
    let check, expected;
    if (a.op === 'focus') {
      e.focus();
      check = () => e.getRootNode().activeElement === e;
    } else if (a.op === 'reveal') check = () => unobscured(e);
    else if (a.op === 'press') {
      e.click();
      check = () => state() !== prior;
    } else if (['check', 'uncheck'].includes(a.op)) {
      expected = a.op === 'check';
      if (e.checked !== expected || e.indeterminate) e.click();
      check = () => e.isConnected && !e.indeterminate && e.checked === expected;
    } else {
      if (a.op === 'choose') {
        const options = Array.from(e.options).filter(
          (o) => !o.matches(':disabled') && clean(o.label).toLowerCase() === a.value.toLowerCase(),
        );
        if (options.length !== 1) return failure('Options changed.');
        expected = options[0];
        e.selectedIndex = expected.index;
        check = () => e.isConnected && e.selectedOptions[0] === expected;
      } else {
        expected = a.op === 'clear' ? '' : value;
        const proto =
          e.localName === 'textarea' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(e, expected);
        check = () => e.isConnected && e.value === expected;
      }
      for (const type of ['input', 'change'])
        e.dispatchEvent(new win.Event(type, { bubbles: true, composed: true }));
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
    const verified = check();
    return {
      verified,
      private: true,
      text: verified
        ? a.op === 'press'
          ? 'Page change observed.'
          : 'Control state verified.'
        : 'No verified change. Check the page before trying again.',
      evidence: verified ? (a.op === 'press' ? 'page or button changed' : 'DOM state readback') : undefined,
    };
  }
  return async (r) => {
    if (document.hidden || !/^https?:$/.test(location.protocol))
      return failure('Select a visible web page first.');
    if (r.mode === 'prepare') return prepare(r);
    if (r.mode === 'apply') return apply(r.id, r.value);
    if (r.mode === 'list') {
      const rows = scan();
      snapshot = { rows, url: location.href, until: Date.now() + 90000 };
      return {
        rows: rows.map(({ name, role, options, disabled }) => ({
          name,
          role,
          options: options.slice(0, 12),
          disabled,
        })),
      };
    }
    if (r.mode === 'read')
      return {
        content: (document.querySelector('article,main') || document.body)?.innerText?.slice(0, 10000),
      };
    if (r.mode === 'selection') return { content: getSelection()?.toString().trim().slice(0, 10000) };
    if (r.mode === 'outline')
      return {
        content: Array.from(document.querySelectorAll('h1,h2,h3,[role=heading]'))
          .filter(visible)
          .slice(0, 60)
          .map((e) => clean(e.innerText))
          .join('\n'),
      };
    if (r.mode === 'scroll') {
      const before = scrollY;
      scrollBy({ top: innerHeight * (r.direction === 'up' ? -0.8 : 0.8), behavior: 'instant' });
      return {
        verified: scrollY !== before,
        evidence: 'scroll position',
        text: 'Scrolled ' + r.direction + '.',
      };
    }
    return failure('Unsupported page command.');
  };
}
if (typeof module !== 'undefined') module.exports = pageLens;
