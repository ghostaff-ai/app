const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const path = require('node:path');
const { moduleIdFactory } = require('./scripts/web-module-ids');

// pnpm monorepo: watch the shared packages and resolve from the hoisted root
// node_modules (.npmrc shamefully-hoist). Same setup as cultuvilla/app.
const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);
config.watchFolders = [path.resolve(workspaceRoot, 'packages'), path.resolve(workspaceRoot, 'node_modules')];
// The ghosts' 3D models (assets/ghosts/*.glb).
config.resolver.assetExts.push('glb');
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];
config.resolver.disableHierarchicalLookup = true;

// three's CommonJS build (what a `require('three')` gets, as @react-three/fiber's
// native build does) calls Node's process.emitWarning, which React Native lacks:
// hand every `three` import its ES module build instead (SDK 58, 2026-11-16).
const threeModule = path.join(path.dirname(require.resolve('three')), 'three.module.js');
const resolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'three') return { type: 'sourceFile', filePath: threeModule };
  return (resolveRequest ?? context.resolveRequest)(context, moduleName, platform);
};

// Only the web build served at ghostaff.ai/app (`pnpm export:web:hosted`): a package keeps its number from one deploy to
// the next, so what a browser has of it still serves. Phones and development keep Metro's.
if (process.env.WEB_BASE_URL) config.serializer.createModuleIdFactory = moduleIdFactory(workspaceRoot);

// A rem is 16 points on a phone, as in the browser. NativeWind's default is 14, which drew
// every rem-based size about an eighth smaller than designed on iPhone and Android (and only
// there): a 44-point tap target (h-11) came out at 38.5, the body's 16-point text at 14.
module.exports = withNativeWind(config, { input: './global.css', inlineRem: 16 });
