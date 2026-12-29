'use strict';
const { Library, enabled } = require('./library');
const { randomUUID } = require('node:crypto');
function parse(q) {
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
        !/\b(?:reports?|checklist|guide|planner|plan|table|dashboard|calculator|app|chart|budget|timeline|worksheet|document|itinerary|comparison|brief)\b/i.test(
          s,
        ),
    )
  )
    return;
  return parts.map((s) => s.replace(/^(?:create |make |build )?(?:a |an |the )?/i, '').trim());
}
async function run(batch, ctx, approve) {
  enabled(ctx.settings, 'projectTools');
  const { library, signal } = ctx,
    group = randomUUID(),
    saved = [],
    failed = [];
  if (!library || ctx.workspace.private) throw Error('Open a non-private project to save a collection.');
  const project = library.workspace.active;
  for (const [i, name] of batch.entries()) {
    signal.throwIfAborted();
    ctx.stage('Creating ' + name, i + 1, batch.length);
    const branch = new Library(library.workspace);
    const save = branch.save.bind(branch);
    branch.save = (a) => {
      signal.throwIfAborted();
      enabled(ctx.settings, 'projectTools');
      if (project !== library.workspace.active || ctx.workspace.private) throw Error('Project changed.');
      ctx.beforeWrite?.();
      const x = save({ ...a, group, title: name });
      saved.push(x);
      return x;
    };
    try {
      const query = 'Create a ' + name;
      const flows = require('./flows');
      const item = flows.identify(query, branch) || { query, op: 'report' };
      if (
        ['checklist', 'budget', 'timeline'].some((s) => name.toLowerCase().includes(s)) &&
        ctx.settings.provider === 'offline' &&
        !ctx.settings.auto
      ) {
        const head = /budget/i.test(name)
          ? ['Item', 'Estimated', 'Actual']
          : /timeline/i.test(name)
            ? ['Date', 'Milestone']
            : ['Task', 'Status'];
        branch.save({
          kind: 'table',
          table: [head, ...['01', '02', '03'].map((n) => head.map((_, j) => (j ? '' : name + ' ' + n)))],
          method: 'Blank working template',
        });
      } else await flows.run(item, { ...ctx, library: branch, show: async () => {} }, approve);
    } catch (e) {
      signal.throwIfAborted();
      if (/declined|cancelled|disabled|project changed/i.test(e.message)) throw e;
      failed.push(name);
    }
  }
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
      (failed.length ? ' Could not finish ' + failed.join(', ') + '. Check the selected model.' : ''),
  };
}
module.exports = { parse, run };
