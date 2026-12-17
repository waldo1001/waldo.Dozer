import { namesFor } from './appNames'

/** B2 (slice 53a, P8) and B5 (slice 118): the release zip for an arch and platform; the `.sha256` is always `<zip>.sha256`. No default: the caller names the platform. */
export function releaseZipName(version: string, arch: string, platform: NodeJS.Platform): string | undefined {
  // Slice 190b: `waldo.Dozer` from 1.0.0 on, `waldo.Claunes.Agents` before.
  const stem = namesFor(version).zipStem
  if (platform === 'darwin') {
    if (arch === 'arm64') return `${stem}-${version}.zip`
    if (arch === 'x64') return `${stem}-${version}-intel.zip`
    return undefined
  }
  if (platform === 'win32' && arch === 'x64') return `${stem}-${version}-win.zip`
  return undefined
}
