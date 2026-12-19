'use strict';
const { parseHTML } = require('linkedom');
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
const editionName = { digital: 'Digital', disc: 'Disc', pro: 'Pro', slim: 'Slim' };
function shopping(query, settings) {
  const market =
    Object.keys(markets).find((k) =>
      new RegExp('\\b(' + markets[k][0] + '|' + markets[k][1] + ')\\b', 'i').test(query),
    ) || settings.market;
  if (!Object.hasOwn(markets, market))
    throw wait('Choose your shopping country in Tasks → Connections, then resume.');
  const ps = /\b(?:ps|playstation) ?5\b/i.test(query);
  const edition = ps
    ? query
        .match(/\b(pro|digital|disc|disk)\b/i)?.[1]
        .toLowerCase()
        .replace('disk', 'disc') || settings.edition
    : '';
  if (ps && !Object.hasOwn(editionName, edition))
    throw wait('Choose PS5 Digital, Disc or Pro in Tasks → Connections, then resume.');
  const words = query
    .toLowerCase()
    .replace(
      /\b(best|lowest|cheapest|for|the|in|a|price[s]?|deals?|of|india|usa|uk|canada|inr|usd|gbp|cad|link|new|buy|ka|sasta)\b/g,
      ' ',
    )
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) throw wait('Specify the exact product.');
  return {
    ps,
    edition,
    market,
    words,
    slim: /\bslim\b/i.test(query),
    query:
      query + ' ' + (edition ? editionName[edition] + ' console ' : '') + markets[market][1] + ' in stock',
  };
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
      if (
        !name ||
        hasSecret(name) ||
        /\b(?:refurbished|pre.?owned|used|renewed|bundle|accessory|cover|stand|headset|case|skin|charger|replacement|controller only)\b/i.test(
          name,
        )
      )
        continue;
      if (opts.ps) {
        if (
          !/\b(?:ps|playstation) ?5\b/i.test(name) ||
          !/\bconsole\b/i.test(name) ||
          (opts.slim && !/\bslim\b/i.test(name))
        )
          continue;
        const match = /\bpro\b/i.test(name)
          ? 'pro'
          : /\bdigital\b/i.test(name)
            ? 'digital'
            : /\b(?:disc|disk|standard)\b/i.test(name)
              ? 'disc'
              : '';
        if (!match || match !== opts.edition) continue;
      } else if (!opts.words.every((w) => name.toLowerCase().includes(w))) continue;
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
  const allShipping = candidates.every((x) => x.shipping !== null);
  const total = (x) => x.price + (allShipping ? x.shipping : 0);
  const rows = candidates
    .sort((a, b) => total(a) - total(b))
    .filter((r, i, all) => i === all.findIndex((x) => x.store === r.store));
  if (rows.length < 2)
    throw wait(
      'Fewer than two matching stores with verified prices and stock. Check your region or add direct retailer URLs to the research step.',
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
    ['url', 'name', 'seller', 'price', 'shipping', 'currency'].some((k) => o[k] !== selected[k])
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
    commit();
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
module.exports = { Discord, shopping, compare, verify, markets, offers };
