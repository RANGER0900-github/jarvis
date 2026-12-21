'use strict';
// Point at any Jarvis checkout. A deterministic, offline transport replaces fetch.
const path = require('node:path');
const { Models } = require(path.resolve(process.argv[2] || path.join(__dirname, '..'), 'src/models.js'));
const settings = {
  provider: 'custom',
  profiles: { custom: { base: 'http://localhost:4321/v1', id: 'custom', model: 'test' } },
};
const models = new Models({ settings, save() {} });
const notes = {};
models.library = {
  notes: () => notes,
  remember: (k, v) => {
    notes[k] = v;
  },
};
let bytes = 0,
  kept = 0,
  obsolete = 0,
  requests = 0;
global.fetch = async (url, options) => {
  const payload = JSON.parse(options.body);
  const data = JSON.stringify(payload.messages);
  bytes += Buffer.byteLength(data);
  if (data.includes('65000')) kept++;
  if (data.includes('80000') && requests > 10) obsolete++;
  requests++;
  return Response.json({
    choices: [
      {
        message: {
          content: 'Checked step ' + requests + '. ' + 'Source details and comparisons. '.repeat(60),
        },
      },
    ],
  });
};
(async () => {
  await models.ask('My budget is 80000');
  await models.ask('My budget is 65000');
  for (let i = 0; i < 98; i++) await models.ask('What about option ' + i + '?');
  console.log(JSON.stringify({ bytes, kept, obsolete, requests }));
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
