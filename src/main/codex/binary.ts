import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { toUnpackedPath } from '../platform/bundledBinary'

const require = createRequire(__filename)

/** The pinned Codex release (decisions 6, 623, P26). A bump reruns scripts/probe-codex.ts. */
export const PINNED_CODEX_VERSION = '0.170.0'

export function codexBinaryPackage(platform: string, arch: string): string {
  if (platform !== 'darwin' || arch !== 'arm64') {
    throw new Error(`Unsupported platform: ${platform}-${arch}. Claunes Agents runs on Apple Silicon Macs only.`)
  }
  return '@openai/codex-darwin-arm64'
}

/** `<package>/vendor/aarch64-apple-darwin/bin/codex`, taken from the unpacked copy (an executable cannot run from inside an asar). */
export function resolveCodexBinary(
  resolve: (request: string) => string,
  platform: string = process.platform,
  arch: string = process.arch
): string {
  const packageJson = resolve(`${codexBinaryPackage(platform, arch)}/package.json`)
  return toUnpackedPath(join(dirname(packageJson), 'vendor', 'aarch64-apple-darwin', 'bin', 'codex'))
}

export function bundledCodexPath(): string {
  return resolveCodexBinary((request) => require.resolve(request))
}
