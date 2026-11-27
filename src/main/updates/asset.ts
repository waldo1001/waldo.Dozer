/** B2 (slice 53a, P8). The release zip for an arch; the `.sha256` is always `<zip>.sha256`. */
export function releaseZipName(version: string, arch: string): string | undefined {
  if (arch === 'arm64') return `waldo.Claunes.Agents-${version}.zip`
  if (arch === 'x64') return `waldo.Claunes.Agents-${version}-intel.zip`
  return undefined
}
