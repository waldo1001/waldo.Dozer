import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { toUnpackedPath } from '../platform/bundledBinary'

const require = createRequire(__filename)

/** The pinned GitHub Copilot SDK (slice 69, decision 705). A bump reruns scripts/probe-copilot.ts. */
export const PINNED_COPILOT_SDK_VERSION = '1.0.34'
/** The runtime the SDK was built for (`copilotCliVersion` in its package.json); it has no --version, so it is asked over the protocol. */
export const PINNED_COPILOT_RUNTIME_VERSION = '1.0.112'

/** The runtime packages the SDK ships, one per Mac arch (slice 53, decision 1101): `process.arch` picks the one npm installed. */
export function copilotRuntimePackage(platform: string, arch: string): string {
  if (platform !== 'darwin' || (arch !== 'arm64' && arch !== 'x64')) {
    throw new Error(`Unsupported platform: ${platform}-${arch}. Claunes Agents runs on Macs (Apple Silicon or Intel) only.`)
  }
  return `@github/copilot-sdk-darwin-${arch}`
}

/** `<package>/prebuilds/darwin-<arm64|x64>/copilot-runtime`, taken from the unpacked copy (an executable cannot run from inside an asar). */
export function resolveCopilotRuntime(
  resolve: (request: string) => string,
  platform: string = process.platform,
  arch: string = process.arch
): string {
  const packageJson = resolve(`${copilotRuntimePackage(platform, arch)}/package.json`)
  return toUnpackedPath(join(dirname(packageJson), 'prebuilds', `darwin-${arch}`, 'copilot-runtime'))
}

export function bundledCopilotRuntimePath(): string {
  return resolveCopilotRuntime((request) => require.resolve(request))
}
