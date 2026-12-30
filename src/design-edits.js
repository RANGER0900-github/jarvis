'use strict';
const D = require('../ui/design');
function parse(q) {
  const palette = q.match(
    /^(?:apply|use|switch to|set)(?: the)? (ocean|iris|ink|forest) (?:palette|theme)[.!]?$/i,
  );
  if (palette)
    return { palette: Object.keys(D.palettes).find((x) => x.toLowerCase() === palette[1].toLowerCase()) };
  const match = q.match(
    /^(?:make |move |rotate |change |set )?(?:the |is )?(heading|chart|bars|paragraph|metric|callout|block)(?: (\d+))? (?:ko |to |to the )?(larger|bigger|smaller|left|right|up|down|thoda bada karo|chhota karo|\d+ degrees|\d+ px)[.!]?$/i,
  );
  if (!match) return;
  return {
    type: match[1].toLowerCase().replace('chart', 'bars'),
    index: match[2] && Number(match[2]),
    action: match[3].toLowerCase(),
  };
}
function change(source, op) {
  const d = structuredClone(source);
  if (op.palette) d.palette = op.palette;
  else {
    const list = d.nodes.filter((n) => op.type === 'block' || op.type === n.type.toLowerCase());
    const n = op.index === undefined ? (list.length === 1 ? list[0] : null) : list[op.index - 1];
    if (!n) throw Error('Choose a component number, for example “Make heading 2 larger”.');
    if (/larger|bigger|bada/.test(op.action)) n.size += 4;
    else if (/smaller|chhota/.test(op.action)) n.size -= 4;
    else if (op.action.endsWith('px')) n.size = parseInt(op.action, 10);
    else if (d.mode !== 'Slides') throw Error('Use the Slides layout for positioning or rotation.');
    else if (op.action.endsWith('degrees')) n.rotation = parseInt(op.action, 10);
    else if (op.action === 'up' || op.action === 'down') n.y += op.action === 'up' ? -5 : 5;
    else n.x += op.action === 'left' ? -5 : 5;
  }
  return D.check(d);
}
module.exports = { parse, change };
