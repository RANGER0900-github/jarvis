'use strict';
const parseHTML = (html) => require('linkedom').parseHTML(html);
const { publicUrl, publicFile, discover } = require('./research');
const { wait } = require('./jobs');
const { hasSecret } = require('./tasks');
const markets = {
  IN: [
    'INR',
    'India',
    'amazon.in flipkart.com croma.com reliancedigital.in shopatsc.com vijaysales.com gamestheshop.com',
  ],
  US: ['USD', 'USA', 'amazon.com bestbuy.com walmart.com target.com gamestop.com direct.playstation.com'],
  CA: ['CAD', 'Canada', 'amazon.ca bestbuy.ca walmart.ca gamestop.ca staples.ca'],
  GB: ['GBP', 'UK', 'amazon.co.uk currys.co.uk argos.co.uk game.co.uk direct.playstation.com'],
};
const aliases = {
  IN: /\b(?:india|bharat|inr|rupees?|rs\.?)\b|₹/i,
  US: /\b(?:usa|united states|usd|us dollars?)\b|\bUS\b|US\$/i,
  CA: /\b(?:canada|cad|canadian dollars?)\b|CA?\$/i,
  GB: /\b(?:uk|britain|united kingdom|gbp)\b|£/i,
};
function marketFor(text) {
  return Object.keys(aliases).find((k) => aliases[k].test(text));
}
function marketFromLocale(locale) {
  try {
    const country = new Intl.Locale(locale).region;
    return Object.hasOwn(markets, country) ? country : '';
  } catch {
    return '';
  }
}
function tokens(text) {
  return text
    .toLowerCase()
    .replace(/(\d)\s+(gb|mb|tb|hz|mm|cm|inch|kg)\b/g, '$1$2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}
function shopping(query, settings = {}) {
  const market = marketFor(query) || settings.market || marketFromLocale(settings.locale);
  if (!Object.hasOwn(markets, market))
    throw Object.assign(wait('Which country should I check? Say India, Canada, the US or the UK.'), {
      need: 'market',
    });
  const ceiling =
    /\b(under|below|up to|at most)\s*(?:rs\.?|inr|usd|cad|gbp|₹|£|\$)?\s*(\d[\d,]*(?:\.\d{1,2})?)(?=\s|$)/i.exec(
      query,
    );
  const cap = ceiling ? Number(ceiling[2].replaceAll(',', '')) : null;
  if (ceiling && (!Number.isFinite(cap) || cap <= 0)) throw wait('Choose a positive maximum price.');
  const product = query
    .replace(ceiling?.[0] || '', ' ')
    .replace(/^(?:research|search for)\s+/i, '')
    .replace(/what['’]s/gi, ' ')
    .replace(/https:\/\/\S+/g, ' ')
    .replace(aliases[market], ' ')
    .replace(
      /\b(?:best|lowest|cheapest|for|the|in|a|an|prices?|deals?|of|link|online|new|buy|ka|ki|ke|liye|sasta|sabse|daam|compare|check|current|latest|available|on|today|me|show|find|get|please|mujhe|batao|dikhao|dhoondo|karo|costs?|what|is|how much|does)\b/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  const words = tokens(product);
  if (!words.length)
    throw Object.assign(wait('Which product or model should I look up?'), { need: 'product' });
  return {
    market,
    words,
    ...(ceiling ? { cap, inclusive: /up to|at most/i.test(ceiling[1]) } : {}),
    query: query + (marketFor(query) ? '' : ' ' + markets[market][1]) + ' in stock',
  };
}
// Compare like models only. A model number cannot match the beginning of another number.
// Product type words are allowed when the user explicitly asks for them.
const extra =
  /^(?:accessory|cover|stand|headset|case|skin|charger|replacement|protector|adapter|sleeve|cable|mount|strap|bundle|controller)$/;
function matchesProduct(name, opts) {
  const words = tokens(name);
  const requested = opts.words;
  const matches = (a, b) => a === b || (a.length > 3 && b.length > 3 && (a + 's' === b || b + 's' === a));
  if (!requested.every((w) => words.some((x) => matches(w, x)))) return false;
  if (words.some((w) => extra.test(w.replace(/s$/, '')) && !requested.some((x) => matches(x, w))))
    return false;
  return !/\b(?:compatible with|designed for|fits)\b/i.test(name) || requested.some((w) => extra.test(w));
}
function identity(row) {
  // GTIN or a normalized title including the actual model, size and variant.
  return row.gtin || tokens(row.name).sort().join(' ');
}
function retailer(url, opts) {
  const host = new URL(publicUrl(url)).hostname;
  return markets[opts.market][2].split(' ').find((v) => host === v || host.endsWith('.' + v));
}
const list = (v) => (Array.isArray(v) ? v : [v]);
function offers(file, opts) {
  const store = retailer(file.url, opts);
  if (!store || !/html/.test(file.type)) return [];
  const { document } = parseHTML(file.bytes.toString());
  const rows = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    let data;
    try {
      data = JSON.parse(script.textContent);
    } catch {
      continue;
    }
    for (const obj of list(data).flatMap((x) => x?.['@graph'] || x)) {
      if (!list(obj?.['@type']).includes('Product')) continue;
      const name = String(obj.name || '').slice(0, 200);
      if (!name || hasSecret(name) || /\b(?:refurbished|pre.?owned|used|renewed|parts only)\b/i.test(name))
        continue;
      if (!matchesProduct(name, opts)) continue;
      const code = String(obj.gtin || obj.gtin13 || obj.gtin14 || obj.gtin12 || obj.gtin8 || '');
      const gtin = /^\d{8}$|^\d{12,14}$/.test(code) ? code.padStart(14, '0') : '';
      for (const offer of list(obj.offers)) {
        if (
          !offer ||
          !list(offer['@type']).includes('Offer') ||
          !/^(?:https?:\/\/schema\.org\/)?InStock$/i.test(offer.availability) ||
          (offer.itemCondition && !/(?:^|\/)NewCondition$/i.test(offer.itemCondition))
        )
          continue;
        if (
          offer.priceCurrency !== markets[opts.market][0] ||
          !(Number(offer.price) > 0 && Number.isFinite(+offer.price))
        )
          continue;
        if (offer.url)
          try {
            if (publicUrl(offer.url, file.url) !== file.url) continue;
          } catch {
            continue;
          }
        const shipping = offer.shippingDetails?.shippingRate;
        const cost =
          shipping?.currency === offer.priceCurrency &&
          /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(String(shipping.value)) &&
          Number.isFinite(+shipping.value) &&
          +shipping.value >= 0
            ? +shipping.value
            : null;
        rows.push({
          name,
          gtin,
          store,
          url: file.url,
          price: +offer.price,
          currency: offer.priceCurrency,
          shipping: cost,
          checked: Date.now(),
          seller: String(offer.seller?.name || 'Unverified seller').slice(0, 80),
        });
      }
    }
  }
  return rows;
}
function describe(o) {
  return (
    o.store +
    ' · ' +
    o.currency +
    ' ' +
    o.price +
    ' · ' +
    (o.shipping === null ? 'shipping unknown' : 'shipping ' + o.shipping) +
    ' · ' +
    o.seller
  );
}
async function compare(opts, ctx, search = discover, load = publicFile) {
  const links = [
    ...(ctx.directLinks || []),
    ...(opts.query.match(/https:\/\/[^\s]+/g) || []),
    ...(await search(opts.query, ctx, 20)),
  ];
  const urls = [...new Set(links)]
    .filter((u) => {
      try {
        return retailer(u, opts);
      } catch {
        return false;
      }
    })
    .slice(0, 12);
  const candidates = [];
  let cursor = 0,
    count = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, urls.length) }, async () => {
      while (cursor < urls.length) {
        const u = urls[cursor++];
        try {
          const found = offers(await load(u, ctx.signal, 6000000), opts);
          if (found.length === 1) candidates.push(...found);
        } catch {
          ctx.signal.throwIfAborted();
        }
        ctx.stage('Checked ' + ++count + ' of ' + urls.length + ' store pages');
      }
    }),
  );
  const groups = new Map();
  for (const row of candidates) {
    if (opts.cap != null) {
      if (row.shipping === null) continue;
      const total = row.price + row.shipping;
      if (opts.inclusive ? total > opts.cap : total >= opts.cap) continue;
    }
    const id = identity(row);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(row);
  }
  const matches = [...groups.values()].filter(
    (rows) =>
      (!opts.variant || identity(rows[0]) === opts.variant) && new Set(rows.map((x) => x.store)).size >= 2,
  );
  if (matches.length > 1)
    throw Object.assign(
      wait(
        'Which model did you mean? ' +
          matches
            .slice(0, 3)
            .map((g, i) => i + 1 + '. ' + g[0].name)
            .join(' · '),
      ),
      {
        need: 'variant',
        choices: matches.slice(0, 3).map((g) => ({ label: g[0].name, key: identity(g[0]) })),
      },
    );
  const group = matches[0] || [];
  const allShipping = group.every((x) => x.shipping !== null);
  const total = (x) => x.price + (allShipping ? x.shipping : 0);
  const rows = group
    .sort((a, b) => total(a) - total(b))
    .filter((r, i, all) => i === all.findIndex((x) => x.store === r.store));
  if (rows.length < 2)
    throw Object.assign(
      wait(
        'I couldn’t verify the same product at two stores. Say “look for” followed by a more specific model, or ask me to retry.',
      ),
      { need: 'product', insufficient: true },
    );
  return {
    rows,
    opts,
    text:
      'Lowest ' +
      (allShipping ? 'listed total' : 'listed price, shipping incomplete') +
      ' across ' +
      rows.length +
      ' stores. ' +
      describe(rows[0]),
    detail: rows.map((o) => o.name + ' · ' + describe(o) + '\n' + o.url).join('\n'),
  };
}
async function verify(result, index, signal, load = publicFile) {
  const selected = result.rows[index];
  if (!selected) throw wait('No matching offer. Choose a listed option.');
  const fresh = offers(await load(selected.url, signal, 6000000), result.opts);
  const o = fresh[0];
  if (
    fresh.length !== 1 ||
    ['url', 'name', 'gtin', 'seller', 'price', 'shipping', 'currency'].some((k) => o[k] !== selected[k])
  )
    throw wait('Product, stock or price changed. Refresh the comparison before sending.');
  return { url: o.url, text: 'Rechecked ' + describe(o), offer: o };
}

class Discord {
  constructor(token, fetcher = global.fetch) {
    this.token = token;
    this.fetcher = fetcher;
  }
  async api(path, signal, body) {
    const res = await this.fetcher('https://discord.com/api/v10' + path, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      redirect: 'error',
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bot ' + this.token(), 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw Object.assign(
        wait(
          'Discord returned ' +
            res.status +
            '. Check bot permissions, recipient eligibility or rate limit. Draft retained.',
        ),
        { rejected: res.status >= 400 && res.status < 500 && res.status !== 408 },
      );
    }
    return res.json();
  }
  async contact(id, signal) {
    if (!/^\d{16,20}$/.test(id)) throw wait('Enter the Discord user ID.');
    const u = await this.api('/users/' + id, signal);
    if (u.id !== id || u.bot || !u.username) throw wait('Discord could not verify this user.');
    return { id, name: u.username };
  }
  async lookup(plan, signal, allowed) {
    if (!plan.nonce || ![plan.channel, plan.recipient].every((x) => /^\d{16,20}$/.test(x))) return;
    const read = async (route) => {
      if (!allowed()) throw Error('Discord check disabled.');
      return this.api(route, signal);
    };
    const bot = await read('/users/@me'),
      route = '/channels/' + plan.channel;
    const dm = await read(route);
    if (
      !bot.bot ||
      !bot.id ||
      dm.type !== 1 ||
      dm.id !== plan.channel ||
      dm.recipients?.length !== 1 ||
      dm.recipients[0].id !== plan.recipient
    )
      return;
    const messages = await read(route + '/messages?limit=50');
    const matches = messages.filter(
      (m) =>
        m.channel_id === plan.channel &&
        m.author?.id === bot.id &&
        m.nonce === plan.nonce &&
        /^\d{16,20}$/.test(m.id) &&
        typeof m.content === 'string' &&
        require('./recovery').sha(m.content) === plan.hash,
    );
    if (allowed() && matches.length === 1)
      return {
        receipt: matches[0].id,
        verified: true,
        evidence: 'matching Discord message and nonce',
        text: 'Found the original message in Discord.',
        private: true,
      };
  }
  async send(person, content, nonce, ctx, before = async () => {}) {
    const { signal, confirm, check, commit } = ctx;
    const u = await this.contact(person.id, signal);
    if (u.name !== person.name) throw wait('Discord username changed. Verify the saved contact again.');
    if (!(await confirm('Send via Discord bot to @' + u.name + ' (' + person.id + ')?', content)))
      throw wait('Delivery declined. Draft retained.');
    check();
    await before();
    check();
    const dm = await this.api('/users/@me/channels', signal, { recipient_id: person.id });
    if (
      dm.type !== 1 ||
      !/^\d{16,20}$/.test(dm.id) ||
      dm.recipients?.length !== 1 ||
      dm.recipients[0].id !== person.id
    )
      throw wait('Discord DM recipient could not be verified.');
    commit({
      family: 'discord',
      name: 'send',
      channel: dm.id,
      recipient: person.id,
      nonce,
      hash: require('./recovery').sha(content),
    });
    const msg = await this.api('/channels/' + dm.id + '/messages', signal, {
      content,
      nonce,
      enforce_nonce: true,
      allowed_mentions: { parse: [] },
    });
    if (!/^\d{16,20}$/.test(msg.id) || msg.channel_id !== dm.id || msg.content !== content)
      throw Error('No matching message receipt.');
    return {
      receipt: msg.id,
      text: 'Discord accepted the message for @' + u.name + '.',
      detail: 'Message ID ' + msg.id,
    };
  }
}
module.exports = { marketFor, marketFromLocale, Discord, shopping, compare, verify, markets, offers };
