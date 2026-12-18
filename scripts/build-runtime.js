// A local Electron ZIP uses electron-builder's custom-distribution path.
// Remove the stock sample files, just as a normal online build does.
const fs = require('node:fs/promises');
const path = require('node:path');

module.exports = async ({ appOutDir, electronPlatformName }) => {
  if (electronPlatformName !== 'win32') return;
  await fs.rm(path.join(appOutDir, 'resources', 'default_app.asar'), { force: true });
  await fs.rm(path.join(appOutDir, 'version'), { force: true });
};
