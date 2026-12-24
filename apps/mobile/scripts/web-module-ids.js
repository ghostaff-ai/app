// The number each module has in the web build served at ghostaff.ai/app. Metro counts them in the order it finds
// them, so one new file renumbered every module after it and the packages' code changed on each deploy. Here a number
// comes from the file's path, and its range says whether a module is a package's (metro.config.js, and
// finish-web-build.mjs, which puts the packages in a file of their own).

const { createHash } = require('node:crypto');
const path = require('node:path');

const RANGE = 1e9;

// expo-constants carries the app's own config (app.config.ts), so it changes as our code does.
const isPackage = (file) => file.includes('node_modules/') && !file.includes('node_modules/expo-constants/');

/** A module's number, from its path in the repo («apps/mobile/app/_layout.tsx»): a package's comes after ours. */
function moduleId(file) {
  return (createHash('sha1').update(file).digest().readUIntBE(0, 6) % RANGE) + (isPackage(file) ? RANGE : 0);
}

const isPackageId = (id) => id >= RANGE;

/** Metro's `createModuleIdFactory`. Two files with one number fail the build: handing out another would depend on their order. */
function moduleIdFactory(repoRoot, idOf = moduleId) {
  return () => {
    const files = new Map();
    return (file) => {
      // Metro's own modules («\0polyfill:…») have a name instead of a path.
      const name = path.isAbsolute(file) ? path.relative(repoRoot, file).split(path.sep).join('/') : file;
      const id = idOf(name);
      const other = files.get(id);
      if (other !== undefined && other !== name) {
        throw new Error(`web-module-ids: ${other} and ${name} get the same number (${id}). Rename one, or hash with another algorithm in scripts/web-module-ids.js.`);
      }
      files.set(id, name);
      return id;
    };
  };
}

module.exports = { isPackageId, moduleId, moduleIdFactory };
