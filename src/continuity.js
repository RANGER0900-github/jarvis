'use strict';
const { hasSecret } = require('./tasks');
function intent(raw) {
  const t = raw.trim().replace(/[.!?]+$/, '');
  if (hasSecret(t)) return;
  if (/^(?:wahi continue karo|pichla project kholo|pichle project se shuru karo)$/i.test(t))
    return { op: 'resume', when: 'last' };
  if (/^(?:what do you remember about me|show my memories|meri memories dikhao)$/i.test(t))
    return { op: 'review' };
  if (/^(?:show|list|read)(?: my)?(?: unfinished| pending| open)? goals$|^mere goals dikhao$/i.test(t))
    return { op: 'goals' };
  if (/^(?:forget this conversation|don['’]?t remember this conversation|clear chat memory)$/i.test(t))
    return { op: 'forget' };
  if (/^forget (?:what i said )?yesterday(?:['’]s memories)?$/i.test(t)) return { op: 'yesterday' };
  const goal = t.match(/^(?:add (?:a )?goal|set (?:a )?goal|my goal is|remember (?:my )?goal)[: ]+(.+)$/i);
  if (goal) return { op: 'add', text: goal[1] };
  const done = t.match(/^(?:complete|finish|mark) goal (.+?)(?: as done)?$/i);
  if (done) return { op: 'done', name: done[1] };
  const project = t.match(
    /^(?:continue|resume|recap|summarize) (?:(?:my|the) )?(?:(yesterday['’]?s|last|current|this) )?(?:(.+) )?project$/i,
  );
  if (project) return { op: 'resume', name: project[2], when: project[1]?.toLowerCase() };
}
function goals(w) {
  return w.items('project').filter((x) => /^Goal · /.test(x.text));
}
function matches(names, name) {
  const t = name.trim().toLowerCase();
  const exact = names.filter((x) => x.toLowerCase() === t);
  return exact.length ? exact : names.filter((x) => x.toLowerCase().includes(t));
}
function yesterday(w, now) {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(start.getDate() - 1);
  return w.memories().filter((x) => x.at >= +start && x.at < +end);
}
async function run(a, ctx) {
  const { workspace: w, library: lib, settings: p, queue, confirm, signal } = ctx;
  const project = w.active;
  require('./library').enabled(p, 'projectTools');
  async function approve(message, preview) {
    if (!(await confirm(message, preview))) throw Error('Cancelled.');
    signal.throwIfAborted();
    if (project !== w.active || !p.projectTools) throw Error('Project or access changed.');
  }
  const local = (text, detail) => ({ text, detail, private: true });
  switch (a.op) {
    case 'review':
      ctx.open('workspace');
      return local(
        'Your editable memories are in Workspace.',
        w
          .memories()
          .map((m) => m.scope + ' · ' + m.text)
          .join('\n'),
      );
    case 'add':
      await approve('Save this project goal on this PC?', a.text);
      w.remember('project', 'Goal · ' + a.text, undefined, false, true);
      return local('Goal saved in ' + project + '.');
    case 'goals': {
      const list = goals(w);
      return local(
        list.length
          ? list.map((x, i) => i + 1 + '. ' + x.text.slice(7)).join('\n')
          : 'No unfinished goals in ' + project + '.',
      );
    }
    case 'done': {
      const all = goals(w);
      const candidates = all.filter((g) =>
        matches(
          all.map((x) => x.text.slice(7)),
          a.name,
        ).includes(g.text.slice(7)),
      );
      if (candidates.length !== 1)
        return local('Use the exact goal name.', all.map((m) => m.text).join('\n'));
      const g = candidates[0];
      await approve('Mark goal complete?', g.text);
      if (!goals(w).some((x) => x.id === g.id && x.text === g.text)) throw Error('The goal changed.');
      w.remember('project', g.text.replace('Goal · ', 'Completed · '), g.id, false, true);
      return local('Goal completed.');
    }
    case 'yesterday': {
      const rows = yesterday(w, Date.now());
      if (!rows.length)
        return local('No editable memories from yesterday in this project or your global lists.');
      await approve(
        'Remove yesterday’s editable memories from this project and global lists? Chat summaries, files and task receipts stay.',
        rows.map((x) => x.scope + ' · ' + x.text).join('\n'),
      );
      const current = w.memories();
      if (rows.some((r) => !current.some((m) => m.id === r.id && m.text === r.text && m.at === r.at)))
        throw Error('Memories changed. Please check again.');
      for (const x of rows) w.remember(x.scope, '', x.id, true);
      return local(
        'Removed ' + rows.length + ' editable memories. Chat summaries, files and task receipts remain.',
      );
    }
    case 'forget':
      if (queue?.busy) throw Error('Wait for active jobs before clearing chat memory.');
      await approve(
        'Clear local conversation summaries and disconnect active chat sessions?',
        'Saved files, goals, task receipts and remote provider records remain.',
      );
      lib.forget();
      ctx.models.switchProject();
      ctx.clearHistory();
      return local('Local chat context cleared. Saved work and remote provider records remain.');
    case 'resume': {
      const names = w.projects();
      const found = a.name
        ? matches(names, a.name)
        : a.when && !['current', 'this'].includes(a.when)
          ? names
          : [project];
      if (!found.length) return local('No matching project. Open Workspace to review your projects.');
      if (found.length > 1)
        return { private: true, text: 'Which project should we continue?', projects: found };
      const chosen = found[0];
      if (chosen !== project) {
        await approve('Continue in ' + chosen + '?', 'This starts a new chat in that project.');
        ctx.selectProject(chosen, false);
      }
      const files = w.list(),
        latest = lib.list()[0],
        pending =
          queue?.list().filter((j) => !j.saved && !['completed', 'cancelled'].includes(j.status)) || [];
      const todo = goals(w);
      const text = [
        w.active + ' · ' + files.length + ' files. ' + pending.length + ' unfinished requests.',
        latest ? 'Latest artifact: ' + latest.title + ' (version ' + latest.version + ').' : '',
        todo.length ? 'Next goal: ' + todo[0].text.slice(7) : '',
        pending.length ? 'Review the unfinished request below.' : '',
      ]
        .filter(Boolean)
        .join(' ');
      if (latest) lib.select(latest.id);
      return local(
        text,
        [
          ...todo.map((x) => x.text),
          ...pending.map((j) => j.status + ' · ' + j.query),
          ...files.slice(0, 30),
        ].join('\n'),
      );
    }
  }
}
module.exports = { intent, run, matches, goals, yesterday };
