// The share extension (docs/plans/ongoing/share-sheet.md): «Compartir → Ghostaff»
// from any app sends to Dirección. Added to the iOS project at prebuild by
// @bacons/apple-targets; the `ios/` folder is generated and never committed.

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'share',
  name: 'share',
  // The name under the icon in the share sheet: the app's own («Beta», «Ghostaff»).
  displayName: config.name,
  bundleIdentifier: '.share',
  deploymentTarget: '16.4',
  frameworks: ['SwiftUI', 'UniformTypeIdentifiers'],
  entitlements: {
    // The same App Group as the app: the session in the keychain, the spaces in its defaults, the uploads in its container.
    'com.apple.security.application-groups': config.ios.entitlements['com.apple.security.application-groups'],
  },
});
