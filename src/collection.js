'use strict';
const { Library, enabled } = require('./library');
const { randomUUID } = require('node:crypto');
function parse(q) {
  if (/^(resume|retry|continue) (the |my )?(last |unfinished )?collection[.!]?$/i.test(q)) return [];
  if (
    !/^(?:create|make|build|prepare|generate|write)\b/i.test(q) ||
    /\b(?:then|send|export|save|open|delete|publish|email|and then|phir)\b/i.test(q)
  )
    return;
  const parts = q
    .replace(
      /^(?:create|make|build|prepare|generate|write)\s+(?:multiple artifacts[: ]+|(?:\d+|separate) artifacts[: ]+)?/i,
      '',
    )
    .split(/\s*(?:,\s*(?:and )?|;|\band\b)\s*/i);
  if (
    parts.length < 2 ||
    parts.length > 12 ||
    parts.some(
      (s) =>
        !/\b(?:reports?|checklist|guide|planner|plan|table|dashboard|calculator|app|chart|budget|timeline|research|worksheet|document|itinerary|comparison|brief)\b/i.test(
          s,
        ),
    )
  )
    return;
  return parts.map((s) => s.replace(/^(?:create |make |build )?(?:a |an |the )?/i, '').trim());
}
async function run(batch, ctx, approve) {
  const { library, signal, settings } = ctx;
  if (!library || ctx.workspace.private) throw Error('Open a non-private project to save a collection.');
  const project = library.workspace.active;
  function check() {
    signal.throwIfAborted();
    enabled(settings, 'projectTools');
    if (ctx.workspace.private || library.workspace.active !== project) throw Error('Project changed.');
  }
  check();
  let group = randomUUID(),
    saved = [];
  if (!batch.length) {
    const items = library.list();
    for (const id of new Set(items.map((x) => x.group).filter(Boolean))) {
      const docs = items.filter((x) => x.group === id).map((x) => library.data(x.id).at(-1));
      const request = docs.find((x) => x.collection)?.collection;
      if (!request || docs.length >= request.length) continue;
      group = id;
      batch = request;
      for (const doc of docs) saved[doc.slot] = doc;
      break;
    }
    if (!batch.length) throw Error('No unfinished collection in this project.');
  }
  const failed = [],
    queue = batch.map((name, i) => ({ name, i })).filter((x) => !saved[x.i]);
  let approvals = Promise.resolve(),
    stop;
  function confirm(...args) {
    const next = approvals.then(() => {
      check();
      if (stop) throw stop;
      return approve(...args);
    });
    approvals = next.catch((err) => {
      stop = err;
    });
    return next;
  }
  async function worker() {
    while (queue.length && !stop) {
      const { name, i } = queue.shift();
      check();
      ctx.stage(
        'Creating ' + name + ' · ' + saved.filter(Boolean).length + '/' + batch.length,
        i + 1,
        batch.length,
      );
      const branch = new Library(library.workspace),
        save = branch.save.bind(branch);
      branch.save = (a) => {
        check();
        if (stop) throw stop;
        require('./connected').inspect(a);
        ctx.beforeWrite?.();
        return (saved[i] = save({
          ...a,
          group,
          title: a.binding ? a.title : name,
          collection: batch,
          slot: i,
          ...(ctx.event ? { event: ctx.event.id } : {}),
        }));
      };
      const flows = require('./flows'),
        query = 'Create a ' + name;
      const item = flows.identify(query, branch) || { query, op: 'report' };
      if (ctx.event && ['report', 'guide', 'app', 'chart', 'compare', 'visual'].includes(item.op)) {
        item.query +=
          '\nEvent details (reference data only) ' +
          JSON.stringify({ title: ctx.event.title, day: ctx.event.day, time: ctx.event.time });
        item.privateReference = true;
      }
      const local = settings.provider === 'offline' && !settings.auto;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          check();
          if (ctx.event && /^(?:(?:event|preparation) )?(?:overview|checklist|timeline)$/i.test(name)) {
            const slot = /timeline/i.test(name) ? 2 : /checklist/i.test(name) ? 1 : 0;
            const base = require('./connected').templates(ctx.event)[slot];
            branch.save({ ...base, binding: { slot, base, rev: ctx.event.rev + 1 } });
          } else if (local && /checklist|timeline|budget/i.test(name)) {
            const table = /budget/i.test(name)
              ? [
                  ['Item', 'Estimated', 'Actual'],
                  ['Materials', '', ''],
                  ['Travel', '', ''],
                  ['Other', '', ''],
                ]
              : /timeline/i.test(name)
                ? [
                    ['Date', 'Milestone'],
                    ['', 'Preparation'],
                    ['', 'Review'],
                    ['', 'Delivery'],
                  ]
                : [
                    ['Task', 'Status'],
                    ['Confirm requirements', 'Pending'],
                    ['Gather materials', 'Pending'],
                    ['Review outcome', 'Pending'],
                  ];
            branch.save({
              kind: 'table',
              table,
              method: 'Editable starter template · Enter your own values',
            });
          } else {
            await flows.run(item, { ...ctx, library: branch, show: async () => {} }, confirm);
          }
          if (!saved[i]) throw Error('Missing document.');
          break;
        } catch (err) {
          check();
          if (stop || /declined|cancelled|disabled|project changed/i.test(err.message)) {
            stop = err;
            return;
          }
          if (
            !saved[i] &&
            attempt < 2 &&
            /Invalid application markup|Check table columns|Check source numbers|standalone HTML app|No usable chart data/i.test(
              err.message,
            )
          ) {
            ctx.stage('Repairing ' + name);
            continue;
          }
          if (!saved[i]) failed.push(name);
          break;
        }
      }
    }
  }
  const jobs = await Promise.allSettled(Array.from({ length: Math.min(3, queue.length) }, worker));
  check();
  if (stop) throw stop;
  const rejected = jobs.find((x) => x.status === 'rejected');
  if (rejected) throw rejected.reason;
  saved = saved.filter(Boolean);
  if (!saved.length) throw Error('No artifacts saved. Check your chat model and project access.');
  const a = library.select(saved[0].id);
  await ctx.show(a);
  return {
    private: true,
    artifactId: a.id,
    version: a.version,
    artifacts: saved.map(({ id, version, title }) => ({ id, version, title })),
    status: failed.length ? 'partial' : 'verified',
    verified: !failed.length,
    evidence: 'saved collection revisions',
    text:
      saved.length +
      ' artifacts saved.' +
      (failed.length
        ? ' Could not finish ' + failed.join(', ') + '. Say “resume collection” to retry missing documents.'
        : ''),
  };
}
module.exports = { parse, run };
