'use strict';
const { DateTime: D } = require('luxon');
const { zone, date } = require('./calendar');
const days = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const rules = {
  daily: 'DAILY',
  weekdays: 'WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  weekly: 'WEEKLY',
  monthly: 'MONTHLY',
  yearly: 'YEARLY',
  lastFriday: 'MONTHLY;BYDAY=-1FR',
};
function ics(events) {
  const I = require('ical.js'),
    cal = new I.Component('vcalendar');
  cal.addPropertyWithValue('version', '2.0');
  cal.addPropertyWithValue('prodid', '-//Jarvis//Calendar 8//EN');
  for (const e of events) {
    const c = new I.Component('vevent');
    cal.addSubcomponent(c);
    const add = (k, v) => c.addPropertyWithValue(k, v);
    add('uid', e.uid || e.id + '@jarvis.local');
    add('summary', e.title);
    add('description', [...new Set([...e.notes.split('\n'), ...e.links])].join('\n'));
    add('location', e.location);
    add('dtstamp', I.Time.fromJSDate(new Date(), true));
    const start = date(e.day + 'T' + (e.time || '00:00'), e.zone);
    function at(key, d) {
      const p = add(key, I.Time.fromString(d.toFormat(e.time ? "yyyy-MM-dd'T'HH:mm:ss" : 'yyyy-MM-dd')));
      if (e.time) p.setParameter('tzid', e.zone);
    }
    at('dtstart', start);
    at('dtend', e.time ? start.plus({ minutes: e.duration }) : date(e.end, e.zone).plus({ days: 1 }));
    if (e.repeat !== 'none')
      add(
        'rrule',
        I.Recur.fromString(
          'FREQ=' +
            rules[e.repeat] +
            (e.weekdays?.length ? ';BYDAY=' + e.weekdays.map((n) => days[n - 1]).join(',') : '') +
            (e.count ? ';COUNT=' + e.count : '') +
            ';INTERVAL=' +
            e.interval +
            (e.until
              ? ';UNTIL=' + date(e.until, e.zone).endOf('day').toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'")
              : ''),
        ),
      );
    for (const d of e.except) at('exdate', date(d + 'T' + (e.time || '00:00'), e.zone));
    if (!e.alerts.length) add('x-jarvis-alerts', 'none');
    for (const n of e.alerts) {
      const alarm = new I.Component('valarm');
      alarm.addPropertyWithValue('action', 'DISPLAY');
      alarm.addPropertyWithValue('description', e.title);
      alarm.addPropertyWithValue('trigger', I.Duration.fromSeconds((e.time ? 0 : 32400) - n * 60));
      c.addSubcomponent(alarm);
    }
    if (e.links.length) add('url', e.links[0]);
  }
  return cal.toString();
}
function parseICS(s) {
  const I = require('ical.js'),
    cal = new I.Component(I.parse(s)),
    rows = cal.getAllSubcomponents('vevent');
  if (!rows.length || rows.length > 500) throw Error('Import 1–500 events at a time.');
  return rows.map((c) => {
    const get = (k) => c.getFirstPropertyValue(k),
      d = get('dtstart'),
      end = get('dtend'),
      rule = get('rrule');
    const z =
      c.getFirstProperty('dtstart')?.getParameter('tzid') || (d?.zone?.tzid === 'UTC' ? 'UTC' : zone());
    if (
      !d ||
      !date(d.toString(), z).isValid ||
      get('recurrence-id') ||
      get('rdate') ||
      get('status') === 'CANCELLED'
    )
      throw Error('Unsupported date, exception or recurrence. No changes made.');
    const start = date(d.toString(), z),
      stop = end && date(end.toString(), z);
    if (
      rule?.until &&
      !d.isDate &&
      date(rule.until.toString(), z).toFormat('HH:mm') < start.toFormat('HH:mm')
    )
      throw Error('Repeat cutoff precedes the event time. Review the final date before importing.');
    const r =
      rule &&
      Object.entries(rules).find(
        ([, x]) => x === rule.freq + (rule.parts.BYDAY ? ';BYDAY=' + rule.parts.BYDAY.join(',') : ''),
      );
    const weekly = rule?.freq === 'WEEKLY' && rule.parts.BYDAY?.every((d) => days.includes(d));
    const alarms = c.getAllSubcomponents('valarm');
    const alerts = alarms.map((a) => {
      const trigger = a.getFirstProperty('trigger'),
        value = trigger?.getFirstValue();
      if (
        !value?.toSeconds ||
        trigger.getParameter('related')?.toUpperCase() === 'END' ||
        a.hasProperty('repeat')
      )
        throw Error('Unsupported reminder. No changes made.');
      const n = ((d.isDate ? 32400 : 0) - value.toSeconds()) / 60;
      if (n < 0 || !Number.isInteger(n)) throw Error('Unsupported reminder time.');
      return n;
    });
    if (rule && ((!r && !weekly) || Object.keys(rule.parts).some((k) => k !== 'BYDAY')))
      throw Error('Unsupported recurrence.');
    return {
      title: get('summary'),
      uid: get('uid'),
      day: start.toISODate(),
      time: d.isDate ? '' : start.toFormat('HH:mm'),
      zone: z,
      end: d.isDate && stop ? stop.minus({ days: 1 }).toISODate() : start.toISODate(),
      duration:
        !d.isDate && stop
          ? Math.round(stop.diff(start, 'minutes').minutes)
          : get('duration')?.toSeconds() / 60 || 60,
      location: get('location'),
      links: [
        ...new Set(
          [
            get('url'),
            ...String(get('description') || '')
              .split('\n')
              .filter((x) => /^https?:\/\//.test(x)),
          ].filter(Boolean),
        ),
      ],
      notes: get('description'),
      repeat: r?.[0] || (weekly ? 'weekly' : 'none'),
      weekdays: weekly && !r ? rule.parts.BYDAY.map((d) => days.indexOf(d) + 1) : [],
      count: rule?.count || 0,
      alerts: alarms.length || get('x-jarvis-alerts') === 'none' ? alerts : undefined,
      interval: rule?.interval || 1,
      until: rule?.until ? date(rule.until.toString(), z).toISODate() : '',
      except: c
        .getAllProperties('exdate')
        .flatMap((p) => p.getValues().map((x) => x.toString().slice(0, 10))),
    };
  });
}
function free(c, day, minutes = 60) {
  const t = date(day),
    events = c
      .list(t.minus({ days: 2 }).toISODate(), t.plus({ days: 2 }).toISODate())
      .filter((e) => !e.done && (e.time || (e.occurrence <= day && e.through >= day)));
  let start = t.set({ hour: 8 });
  const slots = [];
  for (; start.hour < 21 && start.day === t.day; start = start.plus({ minutes: 15 })) {
    const end = start.plus({ minutes });
    if (
      +start < Date.now() ||
      +end > +t.set({ hour: 21 }) ||
      events.some((e) => !e.time || (+start < e.finish && +end > e.start))
    )
      continue;
    slots.push(start.toFormat('HH:mm'));
  }
  return slots;
}
// Chrono GB may interpret "January 10" as January 2010.
function dayFirst(s) {
  return s.replace(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+([0-3]?\d)(?:st|nd|rd|th)?\b/gi,
    '$2 $1',
  );
}
function parse(input, now = new Date()) {
  const rawInput = input.trim().replace(/[.!?]+$/, '');
  if (rawInput.length > 2000) return;
  const divided = rawInput.match(
    /^(.+?)(?:[,.!]\s*| (?:and|aur|then) )((?:make|prepare|create|build|write|generate) .+)$/i,
  );
  if (divided && !/\b(?:create|make|build|prepare|generate|write)\b/i.test(divided[1].slice(7))) {
    const batch = require('./collection').parse(divided[2]);
    if (batch?.length) {
      const head = parse(divided[1], now);
      if (head?.op === 'create' && !head.prepare) return { ...head, prepare: true, batch };
      return;
    }
  }
  const prepare = rawInput.match(
    /^(?:prepare everything for|create (?:a |an )?(?:event |preparation )?kit for) (?:my |the )?([^,;.!?]+)$/i,
  );
  if (prepare && !/\b(?:and|then|aur|phir)\b/i.test(prepare[1])) return { op: 'prepare', target: prepare[1] };
  const compound = rawInput.match(/^(.+?)(?:[,.!]\s*| and )prepare everything(?: for (?:it|this|that))?$/i);
  if (compound && !/prepare everything/i.test(compound[1])) {
    const first = parse(compound[1], now);
    if (first?.op === 'create') return { ...first, prepare: true };
    return;
  }
  const links = rawInput.match(/https?:\/\/[^\s<>]+/gi) || [];
  const q = rawInput
    .replace(/(?:\s*(?:with (?:the )?(?:website|link)|website|link)\s*[:=]?\s*)?https?:\/\/[^\s<>]+/gi, ' ')
    .trim();
  if (
    /^(?:what(?:'s| is) (?:my )?next (?:event|appointment|activity)|what(?:'s| is) next on my calendar|show (?:my )?next event|agla event kya hai)$/i.test(
      q,
    )
  )
    return { op: 'next' };
  if (
    /^(?:what(?:'s| is) (?:on )?my schedule|what do i have (?:today|tomorrow)|(?:aaj|kal) (?:ka )?(?:kya )?schedule(?: kya)?(?: hai)?)$/i.test(
      q,
    )
  )
    return {
      op: 'show',
      day: D.fromJSDate(now)
        .plus({ days: /kal|tomorrow/i.test(q) ? 1 : 0 })
        .toISODate(),
    };
  if (/yaad dila|reminder|alarm|timer/i.test(q)) return;
  if (
    /^(?:(?:show|open|view|what's on|what is on|read)(?: my| the)? )?(?:calendar|schedule|agenda|aaj ka schedule)(?: (?:today|tomorrow|kholo))?$/i.test(
      q,
    )
  )
    return {
      op: 'show',
      day: D.fromJSDate(now)
        .plus({ days: /tomorrow/i.test(q) ? 1 : 0 })
        .toISODate(),
    };
  if (
    /^(?:plan|schedule|organize) (?:my )?(?:pending |unfinished )?tasks (?:this week|for (?:this week|the next (?:7|seven) days))$/i.test(
      q,
    )
  )
    return { op: 'plan' };
  if (
    /^(?:add|import|scan|read) (?:this |my |the )?(?:poster|ticket|timetable|invitation|events from .+)(?: to (?:my )?calendar)?$/i.test(
      q,
    )
  )
    return { op: 'extract' };
  const keep = q.match(
    /^((?:move|shift|reschedule) .+?) (?:and keep (?:my |the |its )?checklist unchanged|without changing (?:my |the |its )?checklist)$/i,
  );
  if (keep) {
    const action = parse(keep[1], now);
    if (['move', 'moveDate'].includes(action?.op)) return action;
    return;
  }
  const move = q.match(/^(?:move|shift|reschedule) (?:my |the )?(.+?) to (.+)$/i);
  if (move && !/\b(?:then|and|aur|phir|earlier|later|back|ahead)\b/i.test(q)) {
    const matches = require('chrono-node').en.GB.parse(dayFirst(move[2]), now, { forwardDate: true });
    const m = matches[0];
    if (
      matches.length === 1 &&
      !m.end &&
      m.text === dayFirst(move[2]) &&
      !move[2].includes('/') &&
      (m.start.isCertain('day') || m.start.isCertain('weekday')) &&
      !m.start.isCertain('hour')
    )
      return { op: 'moveDate', target: move[1], day: D.fromJSDate(m.start.date()).toISODate() };
    return { op: 'show', target: move[1] };
  }
  const edit = q.match(
    /^(?:move|shift|reschedule) (?:my |the )?(.+?) (?:by |to )?(\d+)\s*(minutes?|mins?|hours?|days?) (later|earlier|ahead|back)$/i,
  );
  if (edit)
    return {
      op: 'move',
      target: edit[1],
      minutes:
        +edit[2] *
        (/^day/i.test(edit[3]) ? 1440 : /^hour/i.test(edit[3]) ? 60 : 1) *
        (/earlier|back/i.test(edit[4]) ? -1 : 1),
    };
  const change = q.match(
    /^(cancel|complete|show|open) (?:my |the )?(?:next )?(?:calendar event|event|calendar task) (.+)$/i,
  );
  if (change) return { op: change[1].toLowerCase(), target: change[2] };
  const remind = q.match(/^remind me (\d+) (minutes?|hours?|days?) before (?:the |my )?(.+)$/i);
  if (remind)
    return {
      op: 'relative',
      target: remind[3],
      minutes: +remind[1] * (/^day/i.test(remind[2]) ? 1440 : /^hour/i.test(remind[2]) ? 60 : 1),
    };
  if (/^undo (?:last )?(?:event|calendar change)$/i.test(q)) return { op: 'undo' };
  if (/^(?:snooze|remind me again in) (\d+) min(?:ute)?s?$/i.test(q))
    return { op: 'snooze', minutes: +RegExp.$1 };
  if (/^(?:find|show) (?:me )?(\d+|one|two) (hours?|minutes?) (?:free )?(today|tomorrow)/i.test(q)) {
    const [, n, u, d] = q.match(/(\d+|one|two) (hours?|minutes?) (?:free )?(today|tomorrow)/i);
    return {
      op: 'free',
      minutes: ({ one: 1, two: 2 }[n] || +n) * (/hour/i.test(u) ? 60 : 1),
      day: D.fromJSDate(now)
        .plus({ days: /tomorrow/i.test(d) ? 1 : 0 })
        .toISODate(),
    };
  }
  if (
    /^(?:remind me|set (?:a |an )?(?:timer|alarm|reminder)|search|research|open|what|when|how|build|write|play|tell me|if |maybe|might|don't|do not)\b/i.test(
      q,
    ) ||
    /\b(?:and then|then|phir|maybe|might|possibly|tentative|cancelled|canceled|not going|not attending|postponed)\b/i.test(
      q,
    )
  )
    return;
  if (
    /^(?:add|create) (?:a |an )?(?:goal|reminder|timer|note|alarm|file|folder|project|contact|connection|skill|routine)\b/i.test(
      q,
    )
  )
    return;
  if (
    /\b(?:and|aur)\s+(?:send|delete|email|book|open|schedule|cancel|add|make|play|create|prepare|research|write|build|generate)\b/i.test(
      q,
    )
  )
    return;
  const explicit =
    /^(?:schedule|add|book in calendar|create (?:an? )?(?:event|meeting|task)|calendar[: ])\b/i.test(q) ||
    /\b(?:on|to|in) (?:my )?calendar\b/i.test(q);
  const multiple = q.match(/\bevery (\d+|two|three|four) (weeks?|days?|months?|years?)\b/i);
  const interval = multiple
    ? Number({ two: 2, three: 3, four: 4 }[multiple[1].toLowerCase()] || multiple[1])
    : /\b(?:every other|alternate|har doosre)\b/i.test(q)
      ? 2
      : 1;
  if (!interval || interval > 365) return { op: 'draft', title: q };
  const weekdayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const set = q.match(
    /\bevery (?:other )?((?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(?:(?:,\s*(?:and )?| and | aur )(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday))+)\b/i,
  );
  const weekdays = set
    ? weekdayNames.flatMap((d, i) => (set[1].toLowerCase().includes(d.toLowerCase()) ? [i + 1] : []))
    : [];
  const today = D.fromJSDate(now).weekday;
  const next = weekdays.find((n) => n >= today) || weekdays[0];
  const raw = (set ? q.replace(set[1], weekdayNames[next - 1]) : q)
    .replace(/\bevery (\d+|two|three|four) (weeks?|days?|months?|years?)\b/gi, (_, n, unit) =>
      unit.toLowerCase().startsWith('week') ? 'every' : 'every ' + unit.replace(/s$/i, ''),
    )
    .replace(/\b(?:every other|alternate|har doosre)\b/gi, 'every')
    .replace(
      /\b(ek|do|teen|char|chaar|paanch|chhe|saat|aath|nau|das|gyarah|barah)(?=\s+baje)/gi,
      (x) =>
        ({
          ek: 1,
          do: 2,
          teen: 3,
          char: 4,
          chaar: 4,
          paanch: 5,
          chhe: 6,
          saat: 7,
          aath: 8,
          nau: 9,
          das: 10,
          gyarah: 11,
          barah: 12,
        })[x.toLowerCase()],
    )
    .replace(/\bkal\b/gi, 'tomorrow')
    .replace(/\baaj\b/gi, 'today')
    .replace(/\bhar\b/gi, 'every')
    .replace(
      /(subah|shaam|raat)\s*(\d+)(?::(\d+))?\s*baje/gi,
      (_, a, h, m) => h + ':' + (m || '00') + (/subah/i.test(a) ? ' am' : ' pm'),
    )
    .replace(/\b(?:ko|meri|mera|hai|kar do)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (
    !explicit &&
    !/^(?:meri|mera) /i.test(q) &&
    !/^(?:\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}\b|today|tomorrow|every|my |i have )/i.test(
      raw,
    )
  )
    return;
  if (
    !explicit &&
    !/\b(?:conference|exhibition|seminar|workshop|marathon|gym|meeting|exam|appointment|class|birthday|flight|race|concert|wedding|match|interview|lunch|dinner|salary|practice|training|trip|deadline)\b/i.test(
      raw,
    )
  )
    return;
  if (/\b\d\d?\/\d\d?\b/.test(raw)) return { op: 'draft', title: q };
  const repeat = /(?:every|monthly|month).*(?:last friday)|last friday.*(?:every|month)/i.test(raw)
    ? 'lastFriday'
    : /\b(?:every day|daily)\b/i.test(raw)
      ? 'daily'
      : /weekdays/i.test(raw)
        ? 'weekdays'
        : /yearly|birthday|every year/i.test(raw)
          ? 'yearly'
          : /monthly|every month/i.test(raw)
            ? 'monthly'
            : /\bevery\b|weekly/i.test(raw)
              ? 'weekly'
              : 'none';
  const text = dayFirst(raw)
    .replace(
      /^(?:schedule|add|book in calendar|create|calendar)\s+(?:(?:a|an)\s+)?(?:(?:event|task)\s+)?|^(?:i have (?:an? )?|my )|(?:on|to|in) (?:my )?calendar$|\b(?:every (?:day|month|year)|daily|weekly|yearly|monthly|every|weekdays)\b/gi,
      ' ',
    )
    .trim();
  const match = require('chrono-node').en.GB.parse(text, now, { forwardDate: true });
  if (!match.length && repeat !== 'none' && text) return { op: 'draft', title: text, repeat };
  if (!match.length)
    return explicit && /\b(calendar|schedule|event|meeting)\b/i.test(q)
      ? { op: 'draft', title: text }
      : undefined;
  if (match.length > 1) return { op: 'draft', title: text };
  const { index, text: token, start, end } = match[0];
  let title = (text.slice(0, index) + ' ' + text.slice(index + token.length))
    .trim()
    .replace(/^(?:on|at|for|,|:)\s*|\s+(?:on|at|for)$/gi, '')
    .trim();
  title = title.replace(/\s+/g, ' ').replace(/^my /i, '');
  const venue = title.match(/\s+(?:at|venue:|location:)\s+(.+)$/i);
  if (venue) title = title.slice(0, venue.index);
  const d = D.fromJSDate(start.date());
  if (
    (repeat === 'none' &&
      (d.toISODate() < D.fromJSDate(now).toISODate() || (start.isCertain('hour') && +d < +now))) ||
    start.isCertain('timezoneOffset')
  )
    return { op: 'draft', title };

  if (
    !title ||
    (!start.isCertain('day') && !start.isCertain('weekday') && repeat === 'none') ||
    (start.isCertain('hour') &&
      !start.isCertain('meridiem') &&
      start.get('hour') <= 12 &&
      !token.includes(':'))
  )
    return { op: 'draft', title: title || text };
  const time = start.isCertain('hour') ? d.toFormat('HH:mm') : '';
  const v = {
    title,
    links,
    location: venue?.[1] || '',
    day: d.toISODate(),
    time,
    repeat,
    interval,
    weekdays,
    task: /\btask\b/i.test(q),
    duration: end && time ? Math.round((end.date() - start.date()) / 60000) : 60,
    end: end && !time ? D.fromJSDate(end.date()).toISODate() : d.toISODate(),
  };
  if (repeat === 'lastFriday') {
    let x = D.fromJSDate(now).endOf('month');
    x = x.minus({ days: (x.weekday + 2) % 7 });
    if (x.toISODate() < D.fromJSDate(now).toISODate()) {
      x = x.plus({ months: 1 }).endOf('month');
      x = x.minus({ days: (x.weekday + 2) % 7 });
    }
    v.end = v.day = x.toISODate();
  }
  return { op: 'create', event: v };
}
function propose(c, now = D.local()) {
  const first = now.toISODate(),
    end = now.plus({ days: 6 }).toISODate();
  const scratch = Object.create(c);
  scratch.events = new Map(c.events);
  scratch.rangeIndex = null;
  const priority = { High: 3, Normal: 2, Low: 1 };
  const tasks = [...scratch.events.values()]
    .filter((e) => !e.deleted && e.task && !e.done && !e.time && e.repeat === 'none' && e.day <= end)
    .sort((a, b) => priority[b.priority] - priority[a.priority] || a.day.localeCompare(b.day));
  const result = [];
  for (const v of tasks) scratch.events.delete(v.id);
  for (const v of tasks.slice(0, 50)) {
    for (let i = 0; i <= 6; i++) {
      const day = now.plus({ days: i }).toISODate();
      if (day > v.day && v.day >= first) break;
      const time = free(scratch, day, v.duration)[0];
      if (!time) continue;
      const x = { ...v, day, end: day, time, zone: zone() };
      scratch.events.set(x.id, x);
      scratch.rangeIndex?.update(null, x);
      result.push(x);
      break;
    }
  }
  return { result, remaining: tasks.length - result.length };
}
module.exports = { propose, ics, parseICS, free, parse };
