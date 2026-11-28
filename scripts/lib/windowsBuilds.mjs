// Slice 117b (B7, P8): helpers of scripts/build-windows.mjs and scripts/smoke-windows.mjs: the build stamp, the folders to recycle and the Recycle Bin command.
import { readdirSync } from 'node:fs'
import { join } from 'node:path'

const STAMP = /^\d{8}-\d{6}$/

export function buildStamp(date) {
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return `${p(date.getFullYear(), 4)}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
}

// The stamp-named folders after the newest `keep`; anything else in builds\ is never listed.
export function oldBuilds(names, keep = 3) {
  return names
    .filter((n) => STAMP.test(n))
    .sort()
    .reverse()
    .slice(keep)
}

export function recycleCommand(path) {
  const quoted = `'${path.replaceAll("'", "''")}'`
  const root = process.env.SystemRoot || 'C:\\Windows'
  return {
    file: `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
    args: [
      '-NoProfile',
      '-Command',
      `Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory(${quoted},'OnlyErrorDialogs','SendToRecycleBin')`
    ]
  }
}

// The exe of the newest build in <root>\builds (used by the smoke when it is given `latest`), or null.
export function latestBuildExe(root) {
  let names = []
  try {
    names = readdirSync(join(root, 'builds'))
  } catch {
    return null
  }
  const newest = names.filter((n) => STAMP.test(n)).sort().reverse()[0]
  return newest ? join(root, 'builds', newest, 'win-unpacked', 'Claunes Agents.exe') : null
}

// Whether the smoke may run taskkill on its child: only while the child is still the process it started. After an exit Windows can reuse the PID,
// and `taskkill /T /F` would then end an unrelated process tree.
export function mayKillChild(child) {
  return Boolean(child.pid) && child.exitCode === null && child.signalCode === null && !child.spawnFailed
}

// The electron-builder arguments. `npmRebuild=false`: better-sqlite3 and node-pty ship N-API binaries for win32-x64 (slice 113), and a rebuild
// needs Python and Visual Studio (observed in the Windows job: "Could not find any Python installation to use").
export function builderArgs(stamp) {
  return ['electron-builder', '--win', '--x64', '--publish', 'never', '-c.npmRebuild=false', `-c.directories.output=builds\\${stamp}`]
}

// True once the child is no longer a process to wait for: it exited, was killed, or never started.
export function childGone(child) {
  return child.exitCode !== null || child.signalCode !== null || Boolean(child.spawnFailed)
}
