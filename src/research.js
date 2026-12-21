'use strict';
const parseHTML = (html) => require('linkedom').parseHTML(html);
const dns = require('node:dns/promises');
const https = require('node:https');
const ip = require('ipaddr.js');
const { enabled } = require('./library');
const { hasSecret } = require('./tasks');
const clean = (s) =>
  String(s || '')
    .replace(/\s+/g, ' ')
    .trim();
const bank = 'https://www.canarabank.bank.in/';
const deposits = bank + 'recurring-deposits',
  rates = bank + 'term-deposits-rate-of-interest-p.a.';
function publicUrl(input, base) {
  const url = new URL(input, base);
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    !/^([a-z0-9-]+\.)+[a-z]{2,63}$/.test(url.hostname) ||
    /\.(test|local|internal|localhost|onion|invalid|lan|home)$/.test(url.hostname) ||
    hasSecret(url.href)
  )
    throw Error('Only public HTTPS addresses are supported.');
  url.hash = '';
  return url.href;
}
async function publicFile(input, signal, max = 3500000, hops = 4) {
  const url = new URL(publicUrl(input));
  signal = AbortSignal.any([
    signal || new AbortController().signal,
    AbortSignal.timeout(max > 1e7 ? 45000 : 11000),
  ]);
  // Validate every redirect, pin the checked address and never forward cookies.
  const ips = await dns.lookup(url.hostname, { all: true });
  if (!ips.length || ips.some((a) => ip.process(a.address).range() !== 'unicast'))
    throw Error('Private network destinations are blocked.');
  const chosen = ips.find((a) => a.family === 4) || ips[0];
  signal.throwIfAborted();
  const res = await new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        signal,
        agent: process.env.NODE_USE_ENV_PROXY === '1' ? https.globalAgent : false,
        lookup: (_h, opts, cb) => (opts.all ? cb(null, [chosen]) : cb(null, chosen.address, chosen.family)),
        headers: { 'User-Agent': 'JarvisDesktop/4.0 (public research)', 'Accept-Encoding': 'identity' },
      },
      resolve,
    );
    req.on('error', reject);
  });
  if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && hops) {
    res.destroy();
    return publicFile(publicUrl(res.headers.location, url), signal, max, hops - 1);
  }
  if (res.statusCode !== 200 || Number(res.headers['content-length']) > max) {
    res.destroy();
    throw Error('Public resource unavailable or too large. HTTP ' + res.statusCode);
  }
  const chunks = [];
  let n = 0;
  for await (const chunk of res) {
    if ((n += chunk.length) > max) throw Error('Download exceeds the size limit.');
    chunks.push(chunk);
  }
  return {
    url: url.href,
    bytes: Buffer.concat(chunks),
    type: (res.headers['content-type'] || '').split(';')[0].trim().toLowerCase(),
  };
}
function parseBank(document) {
  const table = [...document.querySelectorAll('table')].find(
    (t) => /domestic/i.test(t.textContent) && /general public/i.test(t.textContent),
  );
  if (!table) return;
  const rows = [...table.querySelectorAll('tr')].map((r) => [...r.children].map((c) => clean(c.textContent)));
  const label = rows.slice(0, 7).flat().join(' ');
  const effective = label.match(/w\.?e\.?f\.?\s*(\d\d?[./-]\d\d?[./-]\d{4})/i)?.[1];
  if (
    !effective ||
    !/callable\s+non.callable/i.test(label) ||
    !/general public senior citizen/i.test(label) ||
    !/rate of interest.*annualised/i.test(label) ||
    !/less than rs\.?\s*3 crore/i.test(label)
  )
    return;
  const [d, m, y] = effective.split(/[./-]/).map(Number);
  if (Date.UTC(y, m - 1, d) > Date.now() + 86400000 || m < 1 || m > 12 || d < 1 || d > 31) return;
  const terms = [];
  for (const [period, rate] of rows) {
    const match = period?.match(/^(\d+) years? (?:&|and) above to (?:less than )?(\d+) years?/i);
    if (match && Number(rate) > 0 && Number(rate) < 30)
      terms.push({
        min: +match[1],
        max: +match[2],
        inclusive: !/less than/i.test(period),
        rate: +rate,
        period,
      });
  }
  return terms.length ? { terms, effective } : null;
}
function extract(html, url, query = '', type = 'text/html') {
  if (type === 'text/plain') {
    return {
      url,
      title: new URL(url).hostname,
      date: '',
      checked: new Date().toISOString(),
      excerpt: selectExcerpt(clean(html), query),
      media: [],
    };
  }
  const { document } = parseHTML(html);
  const title = clean(document.title).slice(0, 160) || new URL(url).hostname;
  const date =
    document
      .querySelector('meta[property="article:published_time"],meta[name="date"],time')
      ?.getAttribute('content') ||
    document.querySelector('time')?.getAttribute('datetime') ||
    '';
  const media = [];
  for (const el of document.querySelectorAll(
    'img,video,video source,meta[property="og:image"],meta[property="og:video"]',
  )) {
    try {
      const src = publicUrl(
        el.getAttribute('data-src') || el.getAttribute('src') || el.getAttribute('content') || '',
        url,
      );
      if (src !== url && !media.some((m) => m.url === src))
        media.push({
          url: src,
          kind: el.matches('video,source,[property="og:video"]') ? 'video' : 'image',
          title: clean(el.getAttribute('alt') || el.getAttribute('title')).slice(0, 140),
        });
    } catch {}
    if (media.length === 60) break;
  }
  const bankInfo = url === rates ? parseBank(document) : undefined;
  for (const node of document.querySelectorAll('script,style,noscript,nav,header,footer,iframe,form'))
    node.remove();
  let article;
  try {
    article = new (require('@mozilla/readability').Readability)(document.cloneNode(true), {
      maxElemsToParse: 30000,
    }).parse();
  } catch {}
  const text = clean(
    article?.textContent?.length > 350
      ? article.textContent
      : document.body?.textContent || document.documentElement.textContent,
  );
  const excerpt = selectExcerpt(text, query);
  return {
    url,
    title,
    date: String(date).slice(0, 50),
    checked: new Date().toISOString(),
    excerpt,
    bankInfo,
    media,
  };
}
function selectExcerpt(text, query) {
  const tokens = new Set(query.toLowerCase().match(/[a-z0-9]{4,}/g) || []);
  const chunks = text.match(/.{1,480}(?:\s|$)/g) || [];
  const scored = chunks
    .slice(0, 250)
    .map((s, i) => ({ s, i, score: [...tokens].filter((t) => s.toLowerCase().includes(t)).length }));
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 5)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s)
    .join('')
    .trim();
}
function links(html, base) {
  const { document } = parseHTML(html);
  const urls = [];
  for (const a of document.querySelectorAll('a.result__a,a.result-link,li.b_algo h2 a,a[href]:has(h3)')) {
    try {
      let u = new URL(a.getAttribute('href'), base);
      const href = publicUrl(u.searchParams.get('uddg') || u.href);
      if (!/(^|\.)(bing|microsoft|duckduckgo|google)\.com$/.test(new URL(href).hostname)) urls.push(href);
    } catch {}
  }
  return [...new Set(urls)];
}
async function discover(q, ctx, max) {
  const urls = [];
  if (
    ctx.tavily &&
    ctx.settings.tavilyEnabled &&
    ctx.settings.cloud !== false &&
    !(ctx.settings.auto && ctx.settings.routingMode === 'local')
  ) {
    try {
      const r = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(13000)]),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ctx.tavily() },
        body: JSON.stringify({ query: q, search_depth: max > 5 ? 'advanced' : 'basic', max_results: max }),
      });
      if (r.ok)
        for (const row of (await r.json()).results || [])
          try {
            urls.push(publicUrl(row.url));
          } catch {}
    } catch {
      ctx.signal.throwIfAborted();
    }
  }
  if (urls.length >= max || !ctx.settings.browser) return urls;
  ctx.stage('Searching the web');
  for (const base of ['https://html.duckduckgo.com/html/?q=', 'https://www.bing.com/search?q=']) {
    try {
      const file = await publicFile(base + encodeURIComponent(q), ctx.signal);
      urls.push(...links(file.bytes.toString(), file.url));
      if (urls.length >= max) break;
    } catch {
      ctx.signal.throwIfAborted();
    }
  }
  if (!urls.length && ctx.browser?.searchPublic) {
    ctx.stage('Opening browser');
    urls.push(...(await ctx.browser.searchPublic(q, ctx.signal).catch(() => [])));
  }
  return urls;
}
async function research(query, ctx, { canara = false, compare = false, deep = false } = {}) {
  enabled(ctx.settings, 'research');
  const max = deep ? 20 : 5;
  const explicit = query.match(/https:\/\/[^\s<>"']+/g) || [];
  const fixed = canara ? [deposits, rates] : [...(ctx.directLinks || [])];
  if (compare)
    fixed.push(
      'https://www.rbcroyalbank.com/investments/gic-rates.html',
      'https://www.bankofcanada.ca/rates/interest-rates/canadian-interest-rates/',
    );
  for (const u of explicit) fixed.push(publicUrl(u));
  ctx.stage('Finding primary sources');
  if (!fixed.length || deep || compare) {
    const q = compare ? 'India Canada bank recurring deposits and GIC interest rates' : query;
    fixed.push(
      ...(await discover(q, ctx, max)).sort(
        (a, b) => Number(/\.gov\.|\.gov\/|\.edu\//.test(b)) - Number(/\.gov\.|\.gov\/|\.edu\//.test(a)),
      ),
    );
  }
  if (deep && !canara && !compare && !explicit.length && ctx.settings.research !== false && ctx.confirm) {
    const { strategy, prompts } = require('./strategy');
    ctx.stage('Planning independent source checks');
    const angles = await strategy(ctx, query);
    const additional = [];
    for (const angle of angles) {
      ctx.signal.throwIfAborted();
      enabled(ctx.settings, 'research');
      ctx.stage('Checking ' + prompts[angle]);
      const results = await discover(query + ' ' + prompts[angle], ctx, 4);
      additional.push(...results.slice(0, 4));
    }
    fixed.splice(8, 0, ...additional);
  }
  const urls = [...new Set(fixed)].slice(0, max);
  const sources = [];
  let count = 0,
    next = 0;
  await Promise.all(
    Array.from({ length: Math.min(4, urls.length) }, async () => {
      while (next < urls.length) {
        const index = next++;
        try {
          const f = await publicFile(urls[index], ctx.signal, 6000000);
          if (f.type === 'application/pdf') {
            const pdf = await ctx.decode(f.bytes, 'application/pdf', ctx.signal);
            sources[index] = {
              title: new URL(f.url).hostname + ' · PDF',
              url: f.url,
              checked: new Date().toISOString(),
              excerpt: pdf.text.slice(0, 2300),
            };
          } else if (/html|text\/plain/.test(f.type)) {
            const { media, ...data } = extract(
              f.bytes.toString(),
              f.url,
              query + ' rates terms recurring interest deposits',
              f.type,
            );
            if (
              data.excerpt.length >= 80 &&
              !/access denied|captcha|just a moment|robot check|request rejected/i.test(data.title)
            )
              sources[index] = data;
          }
        } catch {
          ctx.signal.throwIfAborted();
        }
        ctx.stage('Checking sources', ++count, urls.length);
      }
    }),
  );
  const seen = new Set();
  return sources.filter((s) => s && !hasSecret(s.excerpt) && !seen.has(s.url) && seen.add(s.url));
}
async function webMedia(input, signal) {
  const f = await publicFile(input, signal);
  if (!/html/.test(f.type)) throw Error('Select a public web page.');
  const { media, ...source } = extract(f.bytes.toString(), f.url);
  return { media, source };
}
module.exports = {
  publicUrl,
  publicFile,
  webMedia,
  extract,
  research,
  discover,
  parseBank,
  rates,
  deposits,
  links,
};
