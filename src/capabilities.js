'use strict';
// Authoritative policy for queue adapters. Scoped commands retain their own
// checks immediately before dispatch, including dynamic MCP grants.
const definitions = {
  plan: [[], 'read', 'validated graph'],
  synthesis: [['projectTools'], 'write', 'saved revision'],
  monitor: [['research', 'background', 'projectTools'], 'write', 'persisted schedule'],
  mcp: [['mcp'], 'dynamic', 'server response'],
  launch: [['browser'], 'write', 'owned window'],
  research: [['research', 'projectTools'], 'read', 'sources'],
  shop: [['research', 'projectTools'], 'read', 'listings'],
  verify: [['research'], 'read', 'fresh URL'],
  recipient: [[], 'read', 'contact ID'],
  send: [['messaging', 'cloud'], 'write', 'receipt'],
  cleanup: [['browser'], 'write', 'owned tabs'],
  command: [[], 'dynamic', 'adapter'],
  ask: [[], 'dynamic', 'response'],
  clarify: [[], 'local', 'answer'],
  download: [['downloads', 'research', 'projectTools', 'files'], 'write', 'saved file'],
};
const registry = Object.fromEntries(Object.entries(definitions).map(([k, v]) => [k, v[0]]));
function safeRead(s) {
  return (
    (definitions[s.tool]?.[1] === 'read' && s.tool !== 'plan') ||
    (s.tool === 'mcp' && s.data.candidates?.length > 0 && s.data.candidates.every((r) => r.effect === 'read'))
  );
}
function locks(s, j) {
  const d = s.data,
    type = d.scope;
  if (type === 'calendar' || type === 'condition') return ['calendar', 'project'];
  if (type === 'collection') return ['project'];
  if (s.tool === 'send') return ['messaging'];
  if (s.tool === 'mcp' && !safeRead(s)) return ['mcp-write'];
  if (s.tool === 'synthesis' || s.tool === 'monitor') return ['project'];
  if (['shop', 'research'].includes(s.tool) && d.launch !== undefined)
    return ['search/' + j.id + '/' + s.group];
  if (['launch', 'cleanup'].includes(s.tool) || ['browser', 'sequence', 'routine'].includes(type))
    return ['browser', 'input'];
  if (['desktop', 'vision'].includes(type)) return ['input'];
  if (['studio', 'workspace', 'saveNote'].includes(type) || d.source !== undefined || d.format)
    return ['project'];
  return [];
}
module.exports = { definitions, registry, safeRead, locks };
