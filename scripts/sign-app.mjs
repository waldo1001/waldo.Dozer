// Signs a packaged Claunes Agents.app with @electron/osx-sign, with the options electron-builder 26.18.0 passes for this
// repo's `mac` config (app-builder-lib/out/mac/MacTargetHelper.js buildSignOptions + getOptionsForFile). Needed because
// `electron-builder --prepackaged` only zips and never signs (slice 53c, P16; probe P-3 in docs/SDK-FACTS.md).
//
//   node scripts/sign-app.mjs <app> <identity>      identity "-" signs ad hoc (tests, probe P-3)
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ENTITLEMENTS = resolve(root, 'resources/entitlements.mac.plist')

export function signOptions(app, identity) {
  return {
    identityValidation: false,
    // electron-builder: kext are signed by their vendors; the PlugIns folder is not part of this app.
    ignore: (file) => file.endsWith('.kext') || file.startsWith('/Contents/PlugIns', app.length),
    identity,
    type: 'distribution',
    platform: 'darwin',
    app,
    // electron-builder passes `undefined` (osx-sign then does the entitlements automation, a no-op without
    // com.apple.security.app-sandbox, which our plist lacks); false makes that explicit.
    preAutoEntitlements: false,
    // entitlements and entitlementsInherit are the same plist in electron-builder.yml, so every file gets it.
    optionsForFile: () => ({
      entitlements: ENTITLEMENTS,
      hardenedRuntime: true,
      timestamp: undefined,
      requirements: undefined,
      additionalArguments: [],
    }),
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [app, identity] = process.argv.slice(2)
  if (!app || !identity) {
    console.error('usage: node scripts/sign-app.mjs <app> <identity>')
    process.exit(2)
  }
  try {
    const { signAsync } = await import('@electron/osx-sign')
    await signAsync(signOptions(resolve(app), identity))
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  }
}
