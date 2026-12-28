'use strict';
// A sequence is accepted only if every step is a known local command. Never
// split quoted content, notes, arbitrary web searches, model output or code.
const { command } = require('./language');
const { parseBrowser } = require('./browser');
const { parseDesktop } = require('./desktop');
const { parseUtility } = require('./utilities');

const hint = (message) => ({ scope: 'hint', title: 'Local command', message });
const media = (op, title, extra = {}) => ({
  scope: 'browser',
  title,
  action: { kind: 'youtube', op, title, ...extra },
});
function shortcut(input) {
  const q = input
    .trim()
    .toLowerCase()
    .replace(/[.?!]+$/, '');
  let m;
  if (
    /^(?:stop speaking|be quiet|cancel|never mind|go back to sleep|that is all|bas karo|bas|ruko|cancel karo|chup ho jao)$/.test(
      q,
    )
  )
    return { scope: 'end', title: 'Stopped' };
  if (
    /^(?:cancel (?:the )?(?:music |video |youtube )?sleep timer|sleep timer (?:cancel karo|hata do))$/.test(q)
  )
    return media('unschedule', 'Cancel sleep timer');
  if (/^(?:save (?:it|this|that|the (?:last )?(?:answer|summary)) (?:as a note|to (?:my )?notes))$/.test(q))
    return { scope: 'saveNote', title: 'Save to notes' };
  if (
    (m = q.match(
      /^(?:(?:no|nahi|nahin|nahi ye nahi)[, ]+)?(?:play |choose |select |the |play the )?(first|second|third|fourth|fifth|pehla|pahla|doosra|dusra|doosri|dusri|teesra|tisra|chautha|paanchva|[1-9]) (?:one|wala|wali|vaala|waala)(?: (?:bajao|chalao|chala do|play karo|please))?$/,
    ))
  ) {
    const index =
      [
        'first pehla pahla',
        'second doosra dusra doosri dusri',
        'third teesra tisra',
        'fourth chautha',
        'fifth paanchva',
      ].findIndex((row) => row.split(' ').includes(m[1])) + 1 || +m[1];
    return media('pick', 'Choose a YouTube result', { index });
  }
  if (
    (m = q.match(
      /^(?:pause|stop|turn off)(?: (?:it|the video|the music|youtube|music|video|this song))? (?:in|after) (.+)$/,
    ))
  ) {
    const timer = parseUtility('set a timer for ' + m[1]);
    if (timer?.duration && timer.duration <= 86400000)
      return media('schedule', 'Music sleep timer', { duration: timer.duration });
    return hint('Choose a music sleep timer between one second and 24 hours.');
  }
  if (
    (m = q.match(
      /^(?:(?:gaana|music|video|isko) )?(\S+) (minute?s?|seconds?|ghante|ghanta) (?:ke )?baad (?:(?:gaana|music|video|isko) )?(?:band kar do|band kar dena|rok do|rok dena|roko|pause karo)$/,
    ))
  ) {
    const timer = parseUtility(command(m[1] + ' ' + m[2] + ' ka timer lagao'));
    if (timer?.duration && timer.duration <= 86400000)
      return media('schedule', 'Music sleep timer', { duration: timer.duration });
    return hint('Try “das minute baad rok dena”.');
  }
  if ((m = q.match(/^(?:youtube|video|player) (?:ka )?volume (\S+)(?: percent|%)? (?:kar do|karo|rakho)$/))) {
    const volume = parseDesktop(command('volume ' + m[1] + ' percent karo'));
    if (volume?.mode === 'set') return media('volume', 'Video volume', { percent: volume.value });
    return hint('Use a video volume between 0 and 100.');
  }
  if (
    (m = q.match(
      /^(?:create|make|write) (?:a )?(python|typescript|javascript|html|css) (?:file|script|program) (?:that|to|which) (.+)$/,
    ))
  ) {
    const name = {
      python: 'main.py',
      typescript: 'main.ts',
      javascript: 'main.js',
      html: 'index.html',
      css: 'style.css',
    }[m[1]];
    return {
      scope: 'workspace',
      title: 'Write code',
      action: { op: 'code', name, request: input.slice(q.indexOf(m[2])), edit: false },
    };
  }
}
function stage(raw, language) {
  const input = language === 'hinglish' ? command(raw) : raw;
  const aux = shortcut(input);
  if (aux) return aux.scope === 'browser' ? aux : null;
  const web = parseBrowser(input);
  if (
    web?.kind === 'youtube' &&
    (!web.op ||
      [
        'pick',
        'pause',
        'resume',
        'restart',
        'volume',
        'mute',
        'unmute',
        'speed',
        'captions',
        'loop',
      ].includes(web.op))
  )
    return { scope: 'browser', title: web.title, action: web };
  const desk = parseDesktop(input);
  if (desk?.op === 'volume') return { scope: 'desktop', title: desk.title, action: desk };
  const timer = parseUtility(input);
  if (timer?.kind === 'timer' && timer.duration)
    return { scope: 'utility', title: timer.title, action: timer };
}
function sequence(raw, language) {
  if (
    !/^(?:play |on youtube |youtube |pause |turn |set |volume |thoda |(?:\S+ ){1,12}(?:bajao|chalao|chala do) )/i.test(
      raw,
    )
  )
    return;
  const parts = raw.split(
    /\s+(?:and then|then|and|aur phir|aur|phir)\s+(?=(?:please )?(?:play |set |start |(?:the )?(?:video |youtube |system )?volume |pause |stop |mute\b|unmute\b|turn |volume |thoda |(?:\S+ )(?:minutes?|seconds?|ghante) (?:ke )?baad|(?:\S+ ){1,10}(?:bajao|chalao)\b))/i,
  );
  if (parts.length < 2) return;
  const retry = hint('Try up to three steps using music, volume or a timer. I left everything unchanged.');
  if (parts.length > 3) return retry;
  const steps = parts.map((x) => stage(x.replace(/^please /i, ''), language));
  if (steps.some((s) => !s)) return retry;
  // “Play X and set volume” refers to the player. “System volume” remains explicit.
  let video = false;
  for (const [i, s] of steps.entries()) {
    if (s.scope === 'browser') video = true;
    if (video && s.action.op === 'volume' && s.action.mode === 'set' && !/\bsystem\b/i.test(parts[i]))
      steps[i] = media('volume', 'Video volume', { percent: s.action.value });
  }
  return {
    scope: 'sequence',
    lines: parts.map((line, i) =>
      steps[i].action.kind === 'youtube' &&
      steps[i].action.op === 'volume' &&
      Number.isFinite(steps[i].action.percent)
        ? 'set video volume to ' + steps[i].action.percent + ' percent'
        : line,
    ),
    title: 'Run ' + steps.length + ' steps',
    steps,
  };
}
async function runSteps(item, ctx, run) {
  const steps = item.steps,
    done = [],
    proofs = [];
  for (const step of steps) {
    if (['browser', 'desktop'].includes(step.scope) && !ctx.settings[step.scope])
      throw Error(
        'Enable ' +
          (step.scope === 'browser' ? 'browser' : 'Windows') +
          ' control before starting. No steps ran.',
      );
  }
  let target;
  for (const [i, s] of steps.entries()) {
    ctx.signal.throwIfAborted();
    ctx.progress?.({ i, total: steps.length, label: s.title, done: [...done] });
    try {
      const step =
        target && s.scope === 'browser' && !s.action.query ? { ...s, action: { ...s.action, target } } : s;
      const result = await run(step, ctx);
      ctx.signal.throwIfAborted();
      if (result.failed || result.verified === false) throw Error(result.text);
      if (s.scope === 'browser' && result.verified !== true) throw Error(result.text);
      if (s.scope === 'utility' && (!result.verified || !result.evidence)) throw Error(result.text);
      if (result.target) target = result.target;
      if (result.evidence && result.verified) proofs.push(result.evidence);
      done.push(result.text);
    } catch (e) {
      ctx.signal.throwIfAborted();
      return {
        failed: true,
        text: 'Stopped at step ' + (i + 1) + ' of ' + steps.length + '. ' + e.message,
        detail: done.join('\n'),
      };
    }
  }
  return {
    ...(proofs.length === steps.length ? { verified: true, evidence: proofs.join(' · ') } : {}),
    text: done.join(' '),
    detail: done.map((t, i) => i + 1 + '. ' + t).join('\n'),
  };
}
const hasSecret = (s) =>
  /\b(?:AIza[\w-]{25,}|nvapi-[\w-]{16,}|sk-[\w-]{16,}|gh[pousr]_[\w-]{16,}|Bearer\s+[\w.-]{15,}|(?:password|passcode|api[ _-]?key|otp|secret token)\s*(?:[:=]|is\b|hai\b)\s*\S+)/i.test(
    s,
  );
const privateIntent = (s) =>
  /\b(?:notes?|notepad|reminders?|remind me|yaad (?:rakho|dila\w*)|likh lo|personal diary|private meeting|password|passcode|otp|clipboard|paste|dictate|type this|screen(?:shot)?|save (?:that|this|it|file)|file (?:banao|likho|save)|my (?:files?|memory|memories)|memories dikhao)\b/i.test(
    s,
  );
// A follow-up without another wake word may control existing playback or
// perform simple local utilities. New disclosures or writes get a review.
function handsFree(item) {
  if (item.scope === 'sequence') return item.steps.every(handsFree);
  if (item.scope === 'browser') return !item.question && item.action.kind === 'youtube' && !!item.action.op;
  if (item.scope === 'desktop')
    return item.action.op === 'volume' && ['down', 'get', 'mute'].includes(item.action.mode);
  if (item.scope === 'utility') return ['clock', 'date', 'calculate', 'timer'].includes(item.action.kind);
  return ['end', 'hint', 'mute'].includes(item.scope);
}
module.exports = { handsFree, shortcut, sequence, runSteps, hasSecret, privateIntent, hint };
