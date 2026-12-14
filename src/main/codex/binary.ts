import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { toUnpackedPath } from '../platform/bundledBinary'

const require = createRequire(__filename)

/** The pinned Codex release (decisions 6, 623, P26). A bump reruns scripts/probe-codex.ts. */
export const PINNED_CODEX_VERSION = '0.177.4'

/** The vendor folder inside each Codex package: Rust target triples, not the npm arch names. */
const CODEX_TARGET = { arm64: 'aarch64-apple-darwin', x64: 'x86_64-apple-darwin' } as const

/** One Codex package per Mac arch (slice 53, decision 1404): `process.arch` picks the one npm installed. */
export function codexBinaryPackage(platform: string, arch: string): string {
  if (platform !== 'darwin' || (arch !== 'arm64' && arch !== 'x64')) {
    throw new Error(`Unsupported platform: ${platform}-${arch}. Claunes Agents runs on Macs (Apple Silicon or Intel) only.`)
  }
  return `@openai/codex-darwin-${arch}`
}

/** `<package>/vendor/<aarch64|x86_64>-apple-darwin/bin/codex`, taken from the unpacked copy (an executable cannot run from inside an asar). */
export function resolveCodexBinary(
  resolve: (request: string) => string,
  platform: string = process.platform,
  arch: string = process.arch
): string {
  const packageJson = resolve(`${codexBinaryPackage(platform, arch)}/package.json`)
  return toUnpackedPath(join(dirname(packageJson), 'vendor', CODEX_TARGET[arch as keyof typeof CODEX_TARGET], 'bin', 'codex'))
}

export function bundledCodexPath(): string {
  return resolveCodexBinary((request) => require.resolve(request))
}
