'use strict';

const path = require('node:path');

const SITES = new Map(
  Object.entries({
    google: 'www.google.com',
    youtube: 'www.youtube.com',
    'youtube music': 'music.youtube.com',
    gmail: 'mail.google.com',
    'google mail': 'mail.google.com',
    drive: 'drive.google.com',
    'google drive': 'drive.google.com',
    'google docs': 'docs.google.com',
    'google sheets': 'sheets.google.com',
    'google calendar': 'calendar.google.com',
    maps: 'maps.google.com',
    'google maps': 'maps.google.com',
    'google news': 'news.google.com',
    'google images': 'images.google.com',
    'google translate': 'translate.google.com',
    wikipedia: 'en.wikipedia.org',
    github: 'github.com',
    'git hub': 'github.com',
    reddit: 'www.reddit.com',
    amazon: 'www.amazon.com',
    bing: 'www.bing.com',
    outlook: 'outlook.live.com',
    spotify: 'open.spotify.com',
    netflix: 'www.netflix.com',
    'whatsapp web': 'web.whatsapp.com',
    linkedin: 'www.linkedin.com',
    instagram: 'www.instagram.com',
    facebook: 'www.facebook.com',
    'stack overflow': 'stackoverflow.com',
    'duck duck go': 'duckduckgo.com',
    duckduckgo: 'duckduckgo.com',
  }),
);

const SEARCH = new Map(
  Object.entries({
    google: 'https://www.google.com/search?q=',
    youtube: 'https://www.youtube.com/results?search_query=',
    maps: 'https://www.google.com/maps/search/?api=1&query=',
    images: 'https://www.google.com/search?tbm=isch&q=',
    news: 'https://news.google.com/search?q=',
    wikipedia: 'https://en.wikipedia.org/w/index.php?search=',
    github: 'https://github.com/search?q=',
    reddit: 'https://www.reddit.com/search/?q=',
    amazon: 'https://www.amazon.com/s?k=',
    bing: 'https://www.bing.com/search?q=',
    duckduckgo: 'https://duckduckgo.com/?q=',
    'stack overflow': 'https://stackoverflow.com/search?q=',
    spotify: 'https://open.spotify.com/search/',
  }),
);

function service(name = '') {
  const key = name
    .toLowerCase()
    .replace(/^google (?=maps|images|news)/, '')
    .replace(/^(git hub|duck duck go)$/, (s) => s.replace(/ /g, ''));
  return SEARCH.has(key) ? key : null;
}

function search(engine, query, play = false) {
  if (!query.trim()) return null;
  return {
    kind: play ? 'youtube' : 'search',
    title: play
      ? 'Play on YouTube'
      : 'Search ' + (engine === 'youtube' ? 'YouTube' : engine[0].toUpperCase() + engine.slice(1)),
    engine,
    query: query.trim(),
  };
}

// Only typed or spoken web addresses. No credentials, local addresses, custom
// ports, shell handlers, data URLs or browser-internal schemes.
function webAddress(input) {
  const host =
    SITES.get(input.toLowerCase()) || input.replace(/\s+dot\s+/gi, '.').replace(/\s+slash\s+/gi, '/');
  if (/[\s\\\x00-\x1f]/.test(host)) return null;
  const value = /^https?:\/\//i.test(host) ? host : 'https://' + host;
  if (!/^https?:\/\/[a-z0-9.-]+(?:[/?#]|$)/i.test(value)) return null;
  try {
    const url = new URL(value);
    const domain = url.hostname;
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return null;
    if (/\.(local|localdomain|localhost|internal|lan|home|onion|invalid)$/.test(domain)) return null;
    return url.href;
  } catch {
    return null;
  }
}

const NUMBERS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function number(input) {
  const value = input.toLowerCase().replace(/-/g, ' ');
  if (/^\d{1,4}$/.test(value)) return Number(value);
  if (/^(one hundred|a hundred)$/.test(value)) return 100;
  if (NUMBERS.includes(value)) return NUMBERS.indexOf(value);
  const [tens, ones, extra] = value.split(' ');
  const first = TENS.indexOf(tens),
    last = ones ? NUMBERS.indexOf(ones) : 0;
  return first > 1 && last >= 0 && last < 10 && !extra ? first * 10 + last : NaN;
}

const tab = (op, title, fields) => ({ kind: 'tab', op, title, ...fields });
const page = (op, title, fields) => ({ kind: 'page', op, title, ...fields });
const media = (op, title, fields) => ({ kind: 'youtube', op, title, ...fields });
const ordinal = (word) =>
  ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'].indexOf(
    word,
  );

function parseBrowser(input) {
  if (typeof input !== 'string' || !input.trim() || input.length > 2000) return null;
  const web = require('./web-tools').parse(input);
  if (web) return web;
  const text = input
    .trim()
    .replace(/^(?:hey\s+)?jarvis[, ]+/i, '')
    .replace(/^(?:(?:can|could|would) you )?(?:please )?/i, '')
    .replace(/\s+please[.!?]?$/i, '')
    .replace(/[.!?]$/, '')
    .replace(/\byou tube\b/gi, 'YouTube')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = text.toLowerCase();
  let match;

  if (/^(?:open |launch |start )?(?:a |the )?(?:new (?:browser )?tab|(?:web )?browser)$/.test(lower))
    return tab('new', 'Open browser tab');
  if (/^close (?:the |this |current |the current )?(?:browser )?tab$/.test(lower)) {
    return tab('close', 'Close tab', {
      confirm: 'Close the current Jarvis browser tab? Unsaved changes may be lost.',
    });
  }
  if (/^(?:show|list|read)(?: me)?(?: my| the)?(?: open| browser)? tabs$/.test(lower))
    return tab('list', 'Browser tabs');
  if ((match = /^(?:(?:switch|go) to )?(?:the )?(next|previous|last)(?: browser)? tab$/.exec(lower)))
    return tab(match[1], 'Switch tab');
  if ((match = /^(?:(?:switch|go) to )?(?:the )?(?:browser )?tab (?:number )?(.+)$/.exec(lower))) {
    const index = number(match[1]);
    if (index > 0) return tab('index', 'Switch tab', { index });
  }
  if ((match = /^(?:switch|go) to (?:the )?(.+) tab$/.exec(lower)))
    return tab('name', 'Find tab', { name: match[1] });

  if (/^(?:go |navigate |browser )?back$/.test(lower)) return page('back', 'Go back');
  if (/^(?:go |navigate |browser )?forward$/.test(lower)) return page('forward', 'Go forward');
  if (/^(?:refresh|reload)(?:(?: the| this| current)? (?:web ?page|page|tab))?$/.test(lower))
    return page('reload', 'Refresh page');
  if (
    /^read(?: me)?(?: the| this| current)? (?:page|web ?page|website|article|browser tab)(?: aloud| out loud)?$/.test(
      lower,
    )
  )
    return page('read', 'Read page');
  if (/^(?:read|extract|show)(?: me)? (?:the |this |page )?tables?(?: on this page)?$/.test(lower))
    return page('tables', 'Read visible tables');
  if (/^(?:show|list|read)(?: me)? (?:the |page )?(?:controls|buttons)(?: on this page)?$/.test(lower))
    return page('controls', 'Inspect page controls');
  if (
    /^(?:show|list|inspect|read) (?:the )?(?:form fields|page fields|inputs)(?: on this page)?$/.test(lower)
  )
    return page('fields', 'Inspect form labels');
  if (/^(?:list|read|show)(?: me)?(?: the)? links(?: on (?:this|the) page)?$/.test(lower))
    return page('links', 'Page links');
  if ((match = /^(?:open|follow)(?: the)? (?:link (?:number )?(.+)|(\w+) link)$/.exec(lower))) {
    const index = match[1] ? number(match[1]) : ordinal(match[2]);
    const label = match[1]?.replace(/^(called|named) /, '');
    if ((index > 0 && index <= 15) || (Number.isNaN(index) && label))
      return page('follow', 'Open page link', {
        index: Number.isNaN(index) ? null : index,
        label,
        confirm: 'Open this link in a new tab?',
      });
  }
  if (
    (match =
      /^(?:scroll|go)(?: the| this)?(?: web| browser)?(?: page)?(?: to)?(?: the)? (down|up|top|bottom)(?:(?: of)? (?:the |this )?page)?$/.exec(
        lower,
      ))
  ) {
    return page('scroll', 'Scroll ' + match[1], { direction: match[1] });
  }
  if (
    (match = /^(?:find|search for) (.+?) (?:in|on) (?:this |the )?(?:page|web ?page|tab)$/i.exec(text)) ||
    (match = /^find (?:in|on) (?:this |the )?page (.+)$/i.exec(text))
  )
    return page('find', 'Find on page', { query: match[1] });

  const control = lower.replace(/^(?:on )?youtube[, ]+/, '').replace(/ on youtube$/, '');
  if (
    (match =
      /^play (?:the )?(?:(\w+) (?:youtube )?(?:result|video)|(?:youtube )?(?:result|video) (?:number )?(.+))$/.exec(
        control,
      ))
  ) {
    const index = match[1] ? ordinal(match[1]) : number(match[2]);
    if (index >= 1 && index <= 10) return media('pick', 'Choose a YouTube result', { index });
  }
  if (
    /^(?:pause|stop)(?: the| this| my)?(?: youtube)?(?: song| track| music| video| playback)?$/.test(control)
  )
    return media('pause', 'Pause video');
  if (
    /^(?:resume|play|unpause|continue)(?: the| this| my)?(?: youtube)?(?: song| track| music| video| playback)?$/.test(
      control,
    )
  )
    return media('resume', 'Resume video');
  if (/^(?:replay|restart)(?: the| this)?(?: youtube)?(?: song| track| video)?$/.test(control))
    return media('restart', 'Replay video');
  if (/^(?:play )?(?:the )?next (?:youtube )?(song|track|video)$/.test(control))
    return media('next', 'Next video');
  if (/^(?:loop|repeat) (?:the |this |youtube )?(song|track|video)$/.test(control))
    return media('loop', 'Loop video', { enabled: true });
  if (
    /^(?:stop (?:looping|repeating)|turn (?:loop|repeat) off)(?: (?:the |this )?(?:song|video))?$/.test(
      control,
    )
  )
    return media('loop', 'Stop looping', { enabled: false });
  if (
    (match = /^(?:set )?(?:the )?(?:video|playback|youtube) speed(?: to| at)? (.+?)(?:x| times)?$/.exec(
      control,
    ))
  ) {
    const spoken = {
      normal: 1,
      half: 0.5,
      double: 2,
      'one point five': 1.5,
      'one point two five': 1.25,
      'one point seven five': 1.75,
    };
    const rate = Number(match[1]) || spoken[match[1]];
    if (rate >= 0.25 && rate <= 2) return media('speed', 'Playback speed', { rate });
  }
  if (/^(?:mute|unmute)(?: the| this)?(?: youtube)?(?: video| audio| music| song)?$/.test(control))
    return media(control.startsWith('un') ? 'unmute' : 'mute', 'Video sound');
  if (
    (match = /^(?:turn |switch )?(on|off) (?:the |youtube )?(?:closed )?(?:captions|subtitles)$/.exec(
      control,
    )) ||
    (match = /^(?:turn |switch )?(?:the |youtube )?(?:closed )?(?:captions|subtitles) (on|off)$/.exec(
      control,
    ))
  ) {
    return media('captions', 'YouTube captions', { enabled: match[1] === 'on' });
  }
  if (
    (match =
      /^(?:(?:skip|seek|jump|go) )?(ahead|forward|back|backward|backwards|fast forward|rewind)(?: by)? (.+?) (seconds?|minutes?)$/.exec(
        control,
      ))
  ) {
    const seconds = number(match[2]) * (match[3].startsWith('m') ? 60 : 1);
    if (seconds > 0 && seconds <= 86400)
      return media('seek', 'Seek video', { seconds: /^(back|rewind)/.test(match[1]) ? -seconds : seconds });
  }
  if (
    (match = /^(?:set )?(?:the )?(?:youtube |video )?volume(?: to| at)? (.+?)(?: ?%| per ?cent)?$/.exec(
      control,
    ))
  ) {
    const percent = number(match[1]);
    if (percent >= 0 && percent <= 100) return media('volume', 'Video volume', { percent });
  }

  if ((match = /^(?:open|go to) (.+?) and search (?:for )?(.+)$/i.exec(text)) && service(match[1]))
    return search(service(match[1]), match[2]);
  if (
    (match = /^(?:(?:open|go to|on) )?youtube[, ]+(?:and )?play (.+)$/i.exec(text)) ||
    (match = /^play (.+?)(?: (?:on|from|in) youtube)?$/i.exec(text))
  ) {
    if (/ on spotify$/i.test(match[1])) return search('spotify', match[1].slice(0, -11));
    return search('youtube', match[1].replace(/^(?:the )?(?:song|video) (?:called |named )?/i, ''), true);
  }
  if (
    (match = /^(?:open|visit|launch|go to|navigate to|browse to) (.+?)(?: in (?:a )?new tab)?$/i.exec(text))
  ) {
    const url = webAddress(match[1]);
    if (url) return { kind: 'open', title: 'Open website', url };
  }

  if ((match = /^(?:search|look up|find)(?: for)? (?:images|photos|pictures) of (.+)$/i.exec(text)))
    return search('images', match[1]);
  if ((match = /^(?:show me |open |find )?(?:directions|route) to (.+)$/i.exec(text))) {
    return {
      kind: 'open',
      title: 'Get directions',
      url: 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(match[1]),
    };
  }
  if (
    (match = /^(?:search|look up|find)(?: for)? (.+) (?:on|in|using) (.+)$/i.exec(text)) &&
    service(match[2])
  )
    return search(service(match[2]), match[1]);
  if ((match = /^(?:search|look up) (?:on )?(.+?) for (.+)$/i.exec(text)) && service(match[1]))
    return search(service(match[1]), match[2]);
  if (
    (match =
      /^(?:search )?((?:google )?(?:maps|news|images)|google|youtube|wikipedia)(?: search)?(?: for| of)? (.+)$/i.exec(
        text,
      ))
  )
    return search(service(match[1]), match[2]);
  if ((match = /^(?:search(?: the (?:web|internet))?(?: for)?|look up) (.+)$/i.exec(text)))
    return search('google', match[1]);
  return null;
}

const WEB = /^https?:\/\//i;
const WATCH = /^https:\/\/(?:www\.)?youtube\.com\/watch\?/;
const YOUTUBE = /^https:\/\/(?:www\.)?youtube\.com\//;
const VIDEO = '#movie_player video, video.html5-main-video';
const CONSENT =
  'ytd-consent-bump-v2-lightbox:visible, #consent-bump:visible, form[action*="consent.youtube.com"]:visible, iframe[src*="recaptcha"]:visible';
const RESULT = [
  'ytd-video-renderer a#video-title[href*="/watch?"]',
  'yt-lockup-view-model a[href*="/watch?"]',
  'ytd-video-renderer a[href*="/watch?"]',
]
  .map((s) => s + ':visible:not(ytd-ad-slot-renderer *, ytd-promoted-video-renderer *)')
  .join(', ');
const HELP =
  'YouTube needs your attention. Check the browser for a consent or sign-in prompt, then try again.';
const clip = (value, max = 160) => value.replace(/\s+/g, ' ').trim().slice(0, max);
const titleOf = async (p) =>
  clip(await p.title().catch(() => '')) || (WEB.test(p.url()) ? new URL(p.url()).hostname : 'New tab');

async function startPlayback(p, signal) {
  const video = p.locator(VIDEO).first();
  await video.waitFor({ state: 'attached', timeout: 6500 });
  signal?.throwIfAborted();
  // A play() promise can remain pending while media buffers. Bound the
  // operation and verify that the playback clock actually advances.
  const initial = await video.evaluate((v) => {
    if (v.paused) v.play().catch(() => {});
    return v.currentTime;
  });
  await p.waitForFunction(
    ({ selector, initial }) => {
      const v = document.querySelector(selector);
      return v && !v.paused && !v.ended && v.readyState >= 2 && v.currentTime > initial + 0.08;
    },
    { selector: VIDEO, initial },
    { timeout: 6500, polling: 120 },
  );
}

async function needsAttention(p) {
  return !YOUTUBE.test(p.url()) || (await p.locator(CONSENT).count()) > 0;
}

async function collect(p) {
  const rows = await p.locator(RESULT).evaluateAll((links) =>
    links.slice(0, 75).map((link) => {
      const card = link.closest('ytd-video-renderer, yt-lockup-view-model');
      const heading = card?.querySelector('a#video-title, .yt-lockup-metadata-view-model__title, h3 a');
      return {
        href: link.href,
        title: heading?.title || heading?.innerText || link.title || link.innerText || '',
      };
    }),
  );
  const seen = new Set(),
    items = [];
  for (const { href, title } of rows) {
    if (!WATCH.test(href)) continue;
    const id = new URL(href).searchParams.get('v');
    if (!/^[\w-]{11}$/.test(id || '') || seen.has(id)) continue;
    seen.add(id);
    items.push({ id, title: clip(title, 110) });
    if (items.length === 10) break;
  }
  return items;
}
const trackId = (p) =>
  p && !p.isClosed() && WATCH.test(p.url()) ? new URL(p.url()).searchParams.get('v') : null;
async function verifiedVideo(p, id, name, signal) {
  if (await needsAttention(p)) return { text: HELP };
  await startPlayback(p, signal);
  signal?.throwIfAborted();
  if (trackId(p) !== id) return { text: 'The video changed. I stopped here.' };
  if (await p.locator('#movie_player.ad-showing, #movie_player.ad-interrupting').count())
    return { text: 'YouTube is playing an ad first.', detail: name };
  return { text: 'Playing ' + name + ' on YouTube.', verified: true, target: { page: p, id } };
}
async function playResult(p, query, signal, index = 1, remember) {
  // Use the normal search UI. Never click consent, sign-in, ad or paywall controls.
  try {
    if (await needsAttention(p)) return { text: HELP };
    await p
      .locator(RESULT + ', ' + CONSENT)
      .first()
      .waitFor({ timeout: 7000 });
    if (await needsAttention(p)) return { text: HELP };
    const choices = await collect(p);
    signal?.throwIfAborted();
    remember(choices);
    const choice = choices[index - 1];
    if (!choice) throw Error('Result unavailable');
    const result = p.locator(RESULT).first();
    const href = await result.getAttribute('href');
    const url = new URL(href, p.url());
    const id = url.searchParams.get('v');
    if (id !== choice.id || !WATCH.test(url.href) || !/^[\w-]{11}$/.test(id || ''))
      throw new Error('No video link');
    // A thumbnail and a title can point to the same video. Avoid reading
    // the duration badge as the track name if the thumbnail comes first.
    const title = await result.evaluate((link) => {
      const card = link.closest('ytd-video-renderer, yt-lockup-view-model');
      const heading = card?.querySelector('a#video-title, .yt-lockup-metadata-view-model__title, h3 a');
      return heading?.title || heading?.innerText || link.title;
    });
    const name = clip(title || query, 120);
    signal?.throwIfAborted();
    await result.click({ timeout: 3300 });
    await p.waitForURL((u) => WATCH.test(u.href) && u.searchParams.get('v') === id, {
      waitUntil: 'commit',
      timeout: 5000,
    });
    return await verifiedVideo(p, id, name, signal);
  } catch (error) {
    signal?.throwIfAborted();
    if (p.isClosed()) throw error;
    if (await needsAttention(p)) return { text: HELP };
    if (WATCH.test(p.url()))
      return { text: 'I opened the video, but could not verify playback. Check the player or press Play.' };
    return {
      text: 'I left the YouTube results open. Choose a video there to start playback.',
      detail: query,
    };
  }
}

async function controlVideo(p, a, signal) {
  if (a.op === 'captions' || a.op === 'next') {
    const captions = a.op === 'captions';
    const button = p
      .locator(captions ? '#movie_player .ytp-subtitles-button' : '#movie_player .ytp-next-button')
      .first();
    if (
      !(await button.isVisible()) ||
      !(await button.isEnabled()) ||
      (await button.getAttribute('aria-disabled')) === 'true'
    ) {
      return {
        text: captions ? 'Captions are unavailable for this video.' : 'There is no next video available.',
      };
    }
    if (captions) {
      const on = String(a.enabled);
      if ((await button.getAttribute('aria-pressed')) !== on) {
        signal?.throwIfAborted();
        await button.click();
      }
      await p.locator('#movie_player .ytp-subtitles-button[aria-pressed="' + on + '"]').waitFor();
      return { verified: true, text: a.enabled ? 'Captions on.' : 'Captions off.' };
    }
    signal?.throwIfAborted();
    const before = trackId(p);
    await button.click();
    await p.waitForURL((u) => WATCH.test(u.href) && u.searchParams.get('v') !== before, { timeout: 6500 });
    return verifiedVideo(p, trackId(p), 'the next video', signal);
  }
  const video = p.locator(VIDEO).first();
  if (!(await video.count())) return { text: 'I could not find a video in this YouTube tab.' };
  signal?.throwIfAborted();
  switch (a.op) {
    case 'resume':
    case 'restart':
      if (a.op === 'restart')
        await video.evaluate((v) => {
          v.currentTime = 0;
        });
      try {
        await startPlayback(p, signal);
        return { verified: true, text: a.op === 'restart' ? 'Playing from the start.' : 'Playback resumed.' };
      } catch {
        signal?.throwIfAborted();
        return { text: 'YouTube did not start playing. Check the player.' };
      }
    case 'pause':
      if (
        !(await video.evaluate((v) => {
          v.pause();
          return v.paused;
        }))
      )
        return { text: 'I could not pause the player.' };
      return { verified: true, text: 'Video paused.' };
    case 'loop':
      if (
        !(await video.evaluate((v, enabled) => {
          v.loop = enabled;
          return v.loop === enabled;
        }, a.enabled))
      )
        return { text: 'I could not change repeat mode.' };
      return { verified: true, text: a.enabled ? 'Repeat on.' : 'Repeat off.' };
    case 'speed':
      if (
        !(await video.evaluate((v, rate) => {
          v.playbackRate = rate;
          return v.playbackRate === rate;
        }, a.rate))
      )
        return { text: 'I could not set the speed.' };
      return { verified: true, text: 'Playback speed set to ' + a.rate + ' times.' };
    case 'mute':
    case 'unmute':
      if (
        !(await video.evaluate((v, muted) => {
          v.muted = muted;
          return v.muted === muted;
        }, a.op === 'mute'))
      )
        return { text: 'I could not change player sound.' };
      return { verified: true, text: a.op === 'mute' ? 'Video muted.' : 'Video unmuted.' };
    case 'volume':
      if (a.delta)
        a = {
          ...a,
          percent: Math.max(
            0,
            Math.min(100, Math.round((await video.evaluate((v) => v.volume)) * 100) + a.delta),
          ),
        };
      const applied = await video.evaluate((v, volume) => {
        v.volume = volume;
        v.muted = !volume;
        return Math.abs(v.volume - volume) < 0.005 && v.muted === !volume;
      }, a.percent / 100);
      if (!applied) return { text: 'I could not set the player volume.' };
      return { verified: true, text: 'Video volume at ' + a.percent + ' percent.' };
    case 'seek': {
      const moved = await video.evaluate((v, by) => {
        if (!Number.isFinite(v.duration)) return false;
        v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + by));
        return true;
      }, a.seconds);
      return {
        verified: moved,
        text: moved
          ? 'Moved ' + (a.seconds > 0 ? 'ahead ' : 'back ') + Math.abs(a.seconds) + ' seconds.'
          : 'I cannot seek in this stream.',
      };
    }
    default:
      return { text: 'I could not apply that video control.' };
  }
}

async function pageLinks(p) {
  if (!p || !WEB.test(p.url())) return [];
  const links = await p.locator('a[href]:visible:not([download])').evaluateAll((anchors) =>
    anchors.slice(0, 200).map((a) => ({
      label: (a.innerText || a.getAttribute('aria-label') || a.title || '').trim().slice(0, 180),
      href: a.href,
    })),
  );
  const seen = new Set(),
    out = [];
  for (const { label, href } of links) {
    if (!label || typeof href !== 'string' || href.length > 2000 || !WEB.test(href)) continue;
    const url = webAddress(href);
    if (!url || seen.has(url) || url.split('#')[0] === p.url().split('#')[0]) continue;
    seen.add(url);
    out.push({ label: clip(label, 160), url });
  }
  return out;
}

function resolveListing(list, p, links, index, now = Date.now()) {
  if (!index || !list) return links;
  const previous = list.entries[index - 1];
  if (
    list.page !== p ||
    list.url !== p.url() ||
    now > list.expires ||
    !previous ||
    !links.some((x) => x.url === previous.url && x.label === previous.label)
  )
    throw Error('Those results changed. Say “list links” again.');
  return list.entries;
}
async function visibleContent(p, signal) {
  const url = p.url();
  for (const ms of [0, 120, 350, 700]) {
    signal?.throwIfAborted();
    if (ms) await require('node:timers/promises').setTimeout(ms, undefined, { signal });
    if (p.isClosed() || p.url() !== url) return false;
    const ready = await p
      .evaluate(() => {
        if (document.hidden || !document.body || document.readyState === 'loading') return false;
        const text = document.body.innerText.trim();
        if (
          /^(loading[. …]*|access denied|just a moment[.…]*|checking your browser|internal server error|page not found)$/i.test(
            text,
          )
        )
          return false;
        return (
          text.length > 0 ||
          [...document.querySelectorAll('img,video,canvas,input,button')].some(
            (el) => el.getClientRects().length > 0,
          )
        );
      })
      .catch(() => false);
    if (ready && p.url() === url) return true;
  }
  return false;
}
async function controlPage(p, a, owner) {
  if (['controls', 'tables', 'fields'].includes(a.op)) {
    const url = p.url();
    const rows = await p.evaluate((op) => {
      const visible = (el) =>
        el.getClientRects().length &&
        !el.closest('[hidden],[aria-hidden=true]') &&
        getComputedStyle(el).visibility === 'visible';
      const label = (el) =>
        (el.innerText || el.getAttribute('aria-label') || el.title || '')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 160);
      if (op === 'fields') {
        const rows = [];
        for (const el of document.querySelectorAll('input,select,textarea,[role=textbox],[role=combobox]')) {
          if (rows.length >= 40) break;
          if (!visible(el) || el.matches('input[type=password],input[type=hidden],input[type=file]'))
            continue;
          const name = (
            el.getAttribute('aria-label') ||
            el.labels?.[0]?.innerText ||
            el.placeholder ||
            el.title ||
            ''
          )
            .trim()
            .slice(0, 120);
          if (
            /pass(word|code)|secret|token|one.time|\botp\b|credit.card|security.code|cc-|cvc|cvv|\bpin\b/i.test(
              [name, el.name, el.id, el.autocomplete].join(' '),
            )
          )
            continue;
          rows.push([
            el.type || el.getAttribute('role') || el.tagName,
            name || 'Unlabelled',
            el.matches(':disabled,[aria-disabled=true]') ? 'disabled' : el.required ? 'required' : 'optional',
          ]);
        }
        return rows;
      }
      if (op === 'controls')
        return Array.from(document.querySelectorAll('button,[role=button],select,summary'))
          .filter(visible)
          .slice(0, 40)
          .map((el) =>
            [
              el.tagName.toLowerCase(),
              el.getAttribute('aria-label') ||
                el.title ||
                (el.tagName === 'SELECT' ? 'Selection' : label(el)),
              el.matches(':disabled,[aria-disabled=true]') ? 'disabled' : '',
            ].map((s) => s.slice(0, 160)),
          );
      return Array.from(document.querySelectorAll('table tr'))
        .filter(visible)
        .slice(0, 50)
        .map((row) => Array.from(row.cells).filter(visible).slice(0, 12).map(label))
        .filter((row) => row.length);
    }, a.op);
    if (p.url() !== url || p !== (await owner.currentTab(owner.context.pages())))
      return { verified: false, text: 'Page changed during inspection. Try again.' };
    if (!rows.length) return { verified: false, text: 'No visible ' + a.op + ' here.' };
    const detail = rows
      .map((r) => r.join(' · '))
      .join('\n')
      .slice(0, 10000);
    return {
      verified: true,
      evidence: 'visible DOM readback',
      private: true,
      text: clip(detail, 450),
      detail,
      rows,
    };
  }
  if (a.op === 'links') {
    const url = p.url();
    const entries = (await pageLinks(p)).slice(0, 15);
    if (url !== p.url()) throw Error('Page changed. List links again.');
    owner.listing = { page: p, url, entries, expires: Date.now() + 90000 };
    if (!entries.length) return { text: 'There are no readable web links on this page.' };
    const lines = entries.map(({ label }, i) => i + 1 + '. ' + label);
    return { verified: true, text: clip(lines.slice(0, 5).join('. '), 500), detail: lines.join('\n') };
  }
  if (a.op === 'read') {
    const original = p.url();
    let contents = await p.evaluate(() => {
      const source =
        Array.from(document.querySelectorAll('article, main, [role="main"]')).find(
          (el) => el.getClientRects().length,
        ) || document.body;
      return source?.innerText?.trim().slice(0, 10000) || '';
    });
    if (!contents && original === p.url() && p.locator)
      contents = (await p.locator('body').innerText({ timeout: 2500 })).trim().slice(0, 10000);
    if (original !== p.url()) throw Error('Page changed during readback.');
    return {
      text: clip(contents, 650) || 'I could not find readable text on this page.',
      detail: await titleOf(p),
      extract: contents,
      verified: !!contents,
    };
  }
  if (a.op === 'find') {
    const found = await p.evaluate((q) => window.find(q, false, false, true), a.query);
    return {
      verified: found,
      text: found ? 'I highlighted the match.' : 'No match on this page.',
      detail: a.query,
    };
  }
  if (a.op === 'scroll') {
    const moved = await p.evaluate((direction) => {
      const before = window.scrollY;
      if (direction === 'top' || direction === 'bottom') {
        window.scrollTo({
          top: direction === 'top' ? 0 : document.documentElement.scrollHeight,
          behavior: 'instant',
        });
      } else {
        window.scrollBy({
          top: window.innerHeight * (direction === 'up' ? -0.82 : 0.82),
          behavior: 'instant',
        });
      }
      return window.scrollY !== before;
    }, a.direction);
    return {
      verified: moved,
      text: moved
        ? 'Scrolling ' + (['top', 'bottom'].includes(a.direction) ? 'to the ' : '') + a.direction + '.'
        : 'The page did not move.',
    };
  }
  const before = p.url();
  const options = { waitUntil: 'domcontentloaded' };
  if (a.op === 'reload') {
    const loaded = await p.reload(options);
    if (!loaded?.ok() || !(await visibleContent(p)))
      return { verified: false, text: 'The refreshed page could not be verified.' };
    return { verified: true, text: 'Refreshed the page.', detail: await titleOf(p) };
  }
  const response = a.op === 'back' ? await p.goBack(options) : await p.goForward(options);
  if (!response && before === p.url()) return { text: 'There is no further history in that direction.' };
  return {
    verified: (response ? response.ok() : before !== p.url()) && (await visibleContent(p)),
    text: 'Moved ' + a.op + '.',
    detail: await titleOf(p),
  };
}

async function controlTabs(tabs, current, a) {
  if (a.op === 'close') {
    await current.close();
    return { verified: current.isClosed(), text: 'Tab closed.' };
  }
  const from = tabs.indexOf(current);
  if (a.op === 'list') {
    const labels = await Promise.all(tabs.slice(0, 100).map(titleOf));
    const lines = labels.map((t, i) => i + 1 + '. ' + clip(t, 90));
    return {
      verified: true,
      private: true,
      text: lines.slice(0, 10).join('. '),
      detail: lines.map((s, i) => s + (tabs[i] === current ? ' · active' : '')).join('\n'),
    };
  }
  let index;
  if (a.op === 'name') {
    const names = await Promise.all(tabs.map(titleOf));
    const matches = names.flatMap((name, i) =>
      (name + ' ' + tabs[i].url()).toLowerCase().includes(a.name) ? [i] : [],
    );
    if (matches.length > 1)
      return {
        text: 'Several tabs match. Choose a tab number.',
        detail: matches.map((i) => i + 1 + '. ' + names[i]).join('\n'),
      };
    index = matches[0];
  } else if (a.op === 'last') index = tabs.length - 1;
  else if (a.op === 'index') index = a.index - 1;
  else index = (from + (a.op === 'next' ? 1 : -1) + tabs.length) % tabs.length;
  if (!tabs[index]) return { text: 'I could not find that tab.' };
  await tabs[index].bringToFront();
  return {
    verified: await tabs[index].evaluate(() => !document.hidden),
    text: 'Switched to tab ' + (index + 1) + '.',
    detail: await titleOf(tabs[index]),
  };
}

class Browser {
  constructor({ profileDir, executablePath, headless = false }) {
    this.profileDir = path.resolve(profileDir);
    this.executablePath = executablePath;
    this.headless = headless;
    this.web = new (require('./web-tools').WebTools)(this);
    this.profiles = new Map();
    this.copies = new WeakMap();
    this.context = null;
    this.starting = null;
    this.playing = null;
    this.restoredFocus = new WeakSet();
    this.closures = new WeakMap();
    this.follows = new WeakMap();
    this.lastYouTube = '';
  }

  get active() {
    return !!this.context?.pages().length;
  }

  async start() {
    if (this.context) return this.context;
    if (this.profiles.size) return (this.context = this.profiles.values().next().value);
    if (!this.starting)
      this.starting = this.launch().finally(() => {
        this.starting = null;
      });
    return this.starting;
  }

  async channel(channel, signal) {
    if (this.starting) await this.starting;
    signal?.throwIfAborted();
    const id = this.executablePath ? 'custom' : channel;
    const context = this.profiles.get(id) || (await this.launch(id));
    signal?.throwIfAborted();
    const page = (await this.currentTab(context.pages())) || (await context.newPage());
    await page.bringToFront();
    this.context = context;
    this.clearContext();
    return {
      verified: !page.isClosed(),
      text: 'Jarvis ' + (channel === 'chrome' ? 'Chrome' : 'Edge') + ' is active.',
      evidence: 'managed profile',
    };
  }
  async launch(preferred) {
    const { chromium } = require('playwright-core');
    for (const channel of preferred ? [preferred] : this.executablePath ? ['custom'] : ['msedge', 'chrome']) {
      const directory = path.join(this.profileDir, channel);
      let context;
      try {
        // Keep regular browser security defaults instead of the test runner's
        // flags. Use a private OS pipe and a dedicated per-browser profile.
        context = await chromium.launchPersistentContext(directory, {
          ...(this.executablePath ? { executablePath: this.executablePath } : { channel }),
          headless: this.headless,
          viewport: null,
          acceptDownloads: false,
          timeout: 12000,
          ignoreDefaultArgs: true,
          args: [
            '--user-data-dir=' + directory,
            '--remote-debugging-pipe',
            '--enable-automation',
            // Chromium's history cache skips normal load events on restore.
            '--disable-back-forward-cache',
            '--no-first-run',
            '--no-default-browser-check',
            '--disable-sync',
            '--edge-skip-compat-layer-relaunch',
            ...(this.headless ? ['--headless', '--mute-audio', '--disable-background-networking'] : []),
            'about:blank',
          ],
        });
        context.setDefaultTimeout(3500);
        context.setDefaultNavigationTimeout(15000);
        if (!context.pages().length) await context.waitForEvent('page');
        this.profiles.set(channel, context);
        context.on('close', () => {
          this.profiles.delete(channel);
          if (this.context === context) this.context = this.playing = null;
        });
        this.context = context;
        return context;
      } catch (error) {
        await context?.close().catch(() => {});
        if (preferred || this.executablePath || channel === 'chrome') throw error;
      }
    }
  }

  clearContext() {
    this.web.reset();
    this.listing = null;
    this.closedPage = null;
    this.copies = new WeakMap();
    this.closures = new WeakMap();
    this.follows = new WeakMap();
    this.results = null;
    this.lastYouTube = '';
    this.playing = null;
    clearTimeout(this.sleepTimer);
    this.sleepTimer = null;
  }
  async searchPublic(query, signal) {
    // Keep searches out of the user's signed-in tabs and profile.
    const { chromium } = require('playwright-core');
    const browser = await chromium
      .launch(this.executablePath ? { executablePath: this.executablePath } : { channel: 'msedge' })
      .catch(() => chromium.launch({ channel: 'chrome' }));
    const close = () => browser.close().catch(() => {});
    signal.addEventListener('abort', close, { once: true });
    try {
      signal.throwIfAborted();
      const p = await browser.newPage({ serviceWorkers: 'block' });
      await p.route('**/*', (r) =>
        /^https:\/\/(www\.)?google\.com\//i.test(r.request().url()) ? r.continue() : r.abort(),
      );
      await p.goto('https://www.google.com/search?q=' + encodeURIComponent(query), {
        waitUntil: 'domcontentloaded',
        timeout: 12000,
      });
      return require('./research').links(await p.content(), p.url());
    } finally {
      signal.removeEventListener('abort', close);
      await close();
    }
  }
  videoTarget() {
    const page = this.playing,
      id = trackId(page);
    if (id && this.results?.id === id && this.results.page === page) return { page, id };
  }
  async visibleUrl() {
    const page = await this.currentTab(this.context?.pages() || []);
    return page?.url();
  }
  schedulePause(target, ms) {
    if (!Number.isInteger(ms) || ms < 1000 || ms > 86400000) throw Error('Invalid music sleep timer.');
    clearTimeout(this.sleepTimer);
    const timer = (this.sleepTimer = setTimeout(async () => {
      if (timer !== this.sleepTimer) return;
      this.sleepTimer = null;
      if (trackId(target.page) !== target.id) return;
      await target.page
        .evaluate(
          ({ id, selector }) => {
            if (new URL(location.href).searchParams.get('v') === id)
              document.querySelector(selector)?.pause();
          },
          { id: target.id, selector: VIDEO },
        )
        .catch(() => {});
    }, ms));
    timer.unref?.();
    return {
      text: 'Sleep timer set for this video until ' + new Date(Date.now() + ms).toLocaleTimeString() + '.',
      verified: true,
      target,
    };
  }
  async dispose() {
    this.clearContext();
    if (this.starting) await this.starting.catch(() => {});
    await Promise.allSettled(
      [...new Set([...this.profiles.values(), this.context].filter(Boolean))].map((c) => c.close()),
    );
    this.profiles.clear();
    this.context = this.playing = null;
  }

  async currentTab(tabs) {
    if (tabs.length < 2) return tabs[0];
    // Playwright forces every tab to report focus for testing. Restore native
    // state so manual tab switches are respected even after a spoken command.
    const states = await Promise.all(
      tabs.map(async (p) => {
        try {
          if (!this.restoredFocus.has(p)) {
            const session = await p.context().newCDPSession(p);
            try {
              await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
            } finally {
              await session.detach();
            }
            this.restoredFocus.add(p);
          }
          return await p.evaluate(() => (document.hasFocus() ? 2 : document.hidden ? 0 : 1));
        } catch {
          return 0;
        }
      }),
    );
    return tabs[states.indexOf(2)] || tabs[states.lastIndexOf(1)] || tabs.at(-1);
  }

  async prepare(a, signal) {
    if (a.kind === 'web') {
      if (['duplicate', 'restore'].includes(a.op)) {
        const chosen = a.op === 'duplicate' ? await this.web.current() : null;
        const url = chosen?.url() || this.closedPage;
        if (!url || !webAddress(url)) throw Error('No restorable web page in this browser.');
        const next = { ...a, preview: url };
        this.copies.set(next, { url, chosen, until: Date.now() + 60000 });
        return next;
      }
      return this.web.prepare(a, signal);
    }
    if (!['close', 'follow'].includes(a.op)) return a;
    const tabs = this.context?.pages() || [];
    const chosen = await this.currentTab(tabs);
    if (a.op === 'follow') {
      const origin = chosen?.url();
      const live = await pageLinks(chosen);
      if (!chosen || chosen.url() !== origin) throw Error('Page changed. List links again.');
      const links = resolveListing(this.listing, chosen, live, a.index);
      const matches = a.index
        ? links.slice(a.index - 1, a.index)
        : links.filter((item) => item.label.toLowerCase() === a.label);
      if (matches.length !== 1) throw new Error('Say “list links”, then choose one by number.');
      const link = matches[0];
      const prepared = {
        ...a,
        confirm: 'Open a new tab at ' + new URL(link.url).hostname + '?',
        preview: link.label + '\n' + link.url,
      };
      this.follows.set(prepared, { chosen, from: chosen.url(), to: link.url, expires: Date.now() + 90000 });
      return prepared;
    }
    if (!chosen) throw new Error('There is no Jarvis browser tab to close.');
    const url = chosen.url();
    const label = WEB.test(url) ? ' (' + new URL(url).hostname + ')' : '';
    const prepared = {
      ...a,
      confirm: 'Close Jarvis tab ' + (tabs.indexOf(chosen) + 1) + label + '? Unsaved changes may be lost.',
    };
    this.closures.set(prepared, { chosen, url, until: Date.now() + 60000 });
    return prepared;
  }

  async run(a, signal, stage) {
    const r = await this.dispatch(a, signal, stage);
    signal?.throwIfAborted();
    if (!r?.verified || r.evidence) return r;
    const evidence =
      a.kind === 'youtube'
        ? a.query || a.op === 'next' || a.op === 'choose'
          ? 'video identity and advancing playback'
          : a.op === 'schedule' || a.op === 'unschedule'
            ? 'in-session timer state'
            : 'video identity and player ' + a.op + ' readback'
        : a.kind === 'tab'
          ? a.op === 'close'
            ? 'tab closed'
            : a.op === 'list'
              ? 'browser tab inventory'
              : 'active tab visibility'
          : a.kind === 'page'
            ? {
                list: 'page inventory',
                links: 'visible link inventory',
                read: 'page text readback',
                find: 'text match',
                scroll: 'scroll position',
                back: 'history navigation',
                forward: 'history navigation',
                reload: 'document reloaded',
              }[a.op]
            : undefined;
    return evidence ? { ...r, evidence } : r;
  }
  async dispatch(a, signal, stage) {
    signal?.throwIfAborted();
    if (a.kind === 'web') {
      if (a.op === 'channel') return this.channel(a.channel, signal);
      if (['duplicate', 'restore'].includes(a.op)) {
        const target = this.copies.get(a);
        this.copies.delete(a);
        if (
          !target ||
          Date.now() > target.until ||
          (target.chosen
            ? target.chosen !== (await this.web.current()) || target.chosen.url() !== target.url
            : this.closedPage !== target.url)
        )
          throw Error('Tab changed. Ask again.');
        const out = await this.run({ kind: 'open', url: target.url }, signal, stage);
        if (out.verified && a.op === 'restore') this.closedPage = null;
        return out;
      }
      return this.web.run(a, signal, stage);
    }
    if (a.op === 'follow') {
      const target = this.follows.get(a);
      this.follows.delete(a);
      if (
        !target ||
        Date.now() > target.expires ||
        target.chosen.isClosed() ||
        target.chosen.url() !== target.from ||
        target.chosen !== (await this.currentTab(this.context?.pages() || []))
      )
        return { text: 'The active page changed. Ask again to open a link.' };
      // Open the exact approved URL. Never invoke a site's click handler.
      return this.run({ kind: 'open', url: target.to }, signal);
    }
    if (a.op === 'pick') {
      const snapshot = this.results,
        choice = snapshot?.choices[a.index - 1];
      if (!snapshot || Date.now() > snapshot.until || snapshot.page.isClosed() || !choice)
        return { text: 'No recent matching choice. Search YouTube or ask me to play a song first.' };
      const p = snapshot.page;
      if (p.url() !== snapshot.url && (!snapshot.id || trackId(p) !== snapshot.id))
        return { text: 'The YouTube tab changed. Search again first.' };
      signal?.throwIfAborted();
      try {
        await p.bringToFront();
        signal?.throwIfAborted();
        const response = await p.goto('https://www.youtube.com/watch?v=' + choice.id, {
          waitUntil: 'domcontentloaded',
        });
        signal?.throwIfAborted();
        if ((response && !response.ok()) || trackId(p) !== choice.id)
          return { text: 'The selected video is unavailable.' };
        snapshot.url = p.url();
        snapshot.id = choice.id;
        this.playing = p;
        return await verifiedVideo(p, choice.id, choice.title || 'result ' + a.index, signal);
      } catch (e) {
        signal?.throwIfAborted();
        return { text: 'I could not verify this video. Check the YouTube tab.' };
      }
    }
    if (a.op === 'unschedule') {
      const existed = !!this.sleepTimer;
      clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
      return {
        text: existed ? 'Music sleep timer cancelled.' : 'No active music sleep timer.',
        verified: true,
      };
    }
    const navigate = a.kind === 'open' || a.kind === 'search' || (a.kind === 'youtube' && a.query);
    const create = a.kind === 'tab' && a.op === 'new';
    if (!navigate && !create && !this.active) {
      return { text: 'There is no Jarvis browser tab open yet. Try “open YouTube” or “search for weather”.' };
    }
    let context;
    try {
      context = await this.start();
    } catch {
      signal?.throwIfAborted();
      return {
        text: 'I could not start the Jarvis browser. Check that Microsoft Edge or Chrome is installed and allowed to open.',
      };
    }
    try {
      const tabs = context.pages();
      let current = await this.currentTab(tabs);
      signal?.throwIfAborted();
      if (navigate || create) {
        const play = a.kind === 'youtube';
        const url =
          a.kind === 'open'
            ? webAddress(a.url)
            : create
              ? 'https://www.google.com/'
              : SEARCH.get(a.engine) + encodeURIComponent(a.query);
        if (!url || !WEB.test(url)) return { text: 'I could not open that address.' };
        if (play && this.playing && !this.playing.isClosed() && WATCH.test(this.playing.url()))
          current = this.playing;
        else if (!current || current.url() !== 'about:blank') current = await context.newPage();
        await current.bringToFront();
        signal?.throwIfAborted();
        stage?.(play ? 'Searching YouTube' : a.kind === 'search' ? 'Searching the web' : 'Loading page');
        const response = await current.goto(url, { waitUntil: 'domcontentloaded' });
        signal?.throwIfAborted();
        if (response && !response.ok())
          return {
            text: 'The site returned an error. Check the browser.',
            detail: 'HTTP ' + response.status(),
          };
        const remember = (choices) => {
          if (play && choices.length) stage?.('Checking playback');
          this.results = { choices, page: current, url: current.url(), until: Date.now() + 5 * 60000 };
        };
        if (a.engine === 'youtube') {
          this.lastYouTube = a.query;
          this.results = null;
          if (!play && !(await needsAttention(current))) {
            await current
              .locator(RESULT)
              .first()
              .waitFor({ timeout: 3500 })
              .catch(() => {});
            signal?.throwIfAborted();
            remember(await collect(current));
          }
        }
        if (play) {
          this.playing = current;
          const result = await playResult(current, a.query, signal, 1, remember);
          if (this.results) {
            this.results.url = current.url();
            this.results.id = trackId(current);
            if (result.verified)
              result.detail = this.results.choices
                .slice(0, 5)
                .map((x, i) => i + 1 + '. ' + x.title)
                .join('\n');
          }
          return result;
        }
        const dest = new URL(current.url()),
          requested = new URL(url);
        const same =
          dest.hostname.replace(/^www\./, '') === requested.hostname.replace(/^www\./, '') &&
          dest.port === requested.port &&
          (requested.protocol === dest.protocol ||
            (requested.protocol === 'http:' && dest.protocol === 'https:'));
        const samePath =
          dest.pathname.replace(/\/$/, '') === requested.pathname.replace(/\/$/, '') &&
          [...requested.searchParams].every(([k, v]) => dest.searchParams.getAll(k).includes(v)) &&
          (!requested.hash || dest.hash === requested.hash);
        if (
          !same ||
          !samePath ||
          !response?.ok() ||
          !(await visibleContent(current, signal)) ||
          current.url() !== dest.href
        )
          return {
            verified: false,
            text: 'The page redirected or did not show the expected content. Check the tab.',
          };
        const evidence = 'requested destination and visible document';
        if (create) return { verified: true, evidence, text: 'New tab opened.' };
        if (a.kind === 'search')
          return { verified: true, evidence, text: 'Opened the search page.', detail: a.query };
        return {
          verified: true,
          evidence,
          text: 'Opened ' + new URL(url).hostname.replace(/^www\./, '') + '.',
        };
      }
      if (a.kind === 'tab') {
        if (a.op === 'close') {
          const target = this.closures.get(a);
          this.closures.delete(a);
          if (
            !target ||
            Date.now() > target.until ||
            target.chosen !== current ||
            target.url !== current.url()
          ) {
            return { text: 'The selected tab changed. Ask again to close it.' };
          }
        }
        const previous = current.url();
        const result = await controlTabs(tabs, current, a);
        if (
          a.op === 'close' &&
          result.verified &&
          webAddress(previous) &&
          !require('./tasks').hasSecret(previous)
        )
          this.closedPage = previous;
        return result;
      }
      if (a.kind === 'youtube') {
        const chosen =
          a.target?.page ||
          [current, this.playing, ...tabs].find((t) => t && !t.isClosed() && WATCH.test(t.url()));
        if (!chosen) return { text: 'First play a video on YouTube in the Jarvis browser.' };
        const id = trackId(chosen);
        if (!id || (a.target && a.target.id !== id)) return { text: 'The video changed. I stopped here.' };
        const target = { id, page: chosen };
        if (a.op === 'schedule') return this.schedulePause(target, a.duration);
        const result = await controlVideo(chosen, a, signal);
        const ok = result.verified === true;
        return a.op === 'next' ? result : { ...result, verified: ok && trackId(chosen) === id, target };
      }
      if (!WEB.test(current.url())) return { text: 'Open a webpage in the Jarvis browser first.' };
      return await controlPage(current, a, this);
    } catch (error) {
      signal?.throwIfAborted();
      if (/closed|detached/i.test(error.message))
        return { text: 'The browser tab was closed or changed. Please try again.' };
      if (error.name === 'TimeoutError')
        return { text: 'The page took too long to respond. Check the browser and try again.' };
      return { text: 'The browser could not complete that request. Check the page and your connection.' };
    }
  }
}

module.exports = { Browser, parseBrowser, resolveListing };
