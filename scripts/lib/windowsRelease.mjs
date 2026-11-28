// Slice 118a (B2): pure helpers of scripts/package-windows-release.mjs, the Windows release zip.

export function windowsZipName(version) {
  return `waldo.Claunes.Agents-${version}-win.zip`
}

export function checkTag(tag, version) {
  return tag === `v${version}`
}

// The same line `shasum -a 256` writes for the Mac assets.
export function shaLine(hex, name) {
  return `${hex}  ${name}\n`
}

export function tarCreateArgs(zip, stage) {
  return ['-a', '-c', '-f', zip, '-C', stage, 'Claunes Agents']
}

// PowerShell single-quoted literal: `'` and the typographic single quotes PowerShell also treats as quotes are doubled.
function quote(text) {
  return `'${text.replace(/['\u2018\u2019\u201a\u201b]/g, (c) => c + c)}'`
}

export function versionProbeScript(exe) {
  return `(Get-Item -LiteralPath ${quote(exe)}).VersionInfo | ConvertTo-Json -Compress`
}

// ProductVersion is what the spec wants; a FileVersion that matches is accepted too.
export function judgeVersion(info, version) {
  return info.ProductVersion === version || info.FileVersion === version
}
