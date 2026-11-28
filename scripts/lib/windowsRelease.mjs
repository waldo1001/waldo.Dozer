// Slice 118a (B2): pure helpers of scripts/package-windows-release.mjs, the Windows release zip.

export function windowsZipName(version) {
  return `waldo.Claunes.Agents-${version}-win.zip`
}

// The tag reaches cmd and PowerShell as an argument: only characters of a version are allowed (a ref may hold & | < >).
export function checkTag(tag, version) {
  return /^v[0-9A-Za-z.+-]+$/.test(tag) && tag === `v${version}`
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

// powershell.exe by absolute path: on Windows a bare name is looked up in the current folder (the repo root) before PATH.
export function powershellFile(env) {
  return `${env.SystemRoot || 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`
}

export function probeCommand(exe, env) {
  return { file: powershellFile(env), args: ['-NoProfile', '-NonInteractive', '-Command', versionProbeScript(exe)] }
}

// Runs `recycle` on each existing path; returns the paths that are still there afterwards (they would taint the zip).
export function recycleStale(paths, recycle, exists) {
  const left = []
  for (const path of paths) {
    if (!exists(path)) continue
    recycle(path)
    if (exists(path)) left.push(path)
  }
  return left
}
