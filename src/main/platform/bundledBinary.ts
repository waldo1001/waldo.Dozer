const ASAR_SEGMENT = /([/\\])app\.asar([/\\])/

/** Executables can't run from inside an asar archive, so point at the unpacked copy. */
export function toUnpackedPath(path: string): string {
  return path.replace(ASAR_SEGMENT, '$1app.asar.unpacked$2')
}

export function bundledBinaryPackage(platform: string, arch: string): string {
  if (platform === 'darwin' && arch === 'arm64') return '@anthropic-ai/claude-agent-sdk-darwin-arm64'
  if (platform === 'darwin' && arch === 'x64') return '@anthropic-ai/claude-agent-sdk-darwin-x64'
  throw new Error(`Unsupported platform: ${platform}-${arch}. Claunes Agents runs on Macs (Apple Silicon or Intel) only.`)
}

export function resolveBundledBinary(
  resolve: (request: string) => string,
  platform: string = process.platform,
  arch: string = process.arch
): string {
  return toUnpackedPath(resolve(`${bundledBinaryPackage(platform, arch)}/claude`))
}
