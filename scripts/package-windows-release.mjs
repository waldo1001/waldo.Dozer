#!/usr/bin/env node
// Slice 118a (B2): builds waldo.Claunes.Agents-<X>-win.zip (+ .sha256) from the Windows build. Windows only.
//   node scripts/package-windows-release.mjs <tag>                                   full: check tag, build, then steps 4-7
//   node scripts/package-windows-release.mjs --from <win-unpacked folder | latest> --out <dir>   steps 4-7 only
// Exit codes: 2 wrong platform, usage or tag; 3 build failed, no build found or no `Claunes Agents.exe` in the folder; 4 version mismatch;
// 5 tar.exe could not write the zip or a stale stage/check folder could not be recycled; 6 tar.exe could not read the zip back.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { builderArgs, latestBuildExe, recycleCommand } from './lib/windowsBuilds.mjs'
import { checkTag, judgeVersion, probeCommand, recycleStale, shaLine, tarCreateArgs, windowsZipName } from './lib/windowsRelease.mjs'

const NAME = 'package-windows-release'

if (process.platform !== 'win32') {
  console.error(`${NAME}: Windows only`)
  process.exit(2)
}

const root = resolve(import.meta.dirname, '..')
const argv = process.argv.slice(2)
const flag = (name) => {
  const i = argv.indexOf(name)
  return i >= 0 ? argv[i + 1] : undefined
}
const from = flag('--from')
const outArg = flag('--out')
const tag = from === undefined ? argv.find((a) => !a.startsWith('--')) : undefined
if (from === undefined && !tag) {
  console.error(`usage: node scripts/package-windows-release.mjs <tag> | --from <win-unpacked folder | latest> --out <dir>`)
  process.exit(2)
}

const fileVersion = readFileSync(join(root, 'VERSION'), 'utf8').trim()
// The test seam is honoured only together with --from.
const version = from !== undefined && process.env.CLAUNES_RELEASE_TEST_VERSION ? process.env.CLAUNES_RELEASE_TEST_VERSION : fileVersion

function run(file, args, opts = {}) {
  return spawnSync(file, args, { cwd: root, encoding: 'utf8', ...opts })
}

function stop(message, code) {
  console.error(`${NAME}: ${message}`)
  process.exit(code)
}

let unpacked
if (from === undefined) {
  // 1. tag and versions
  const pkgVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
  if (!checkTag(tag, fileVersion) || pkgVersion !== fileVersion) stop(`tag ${tag} does not match VERSION ${fileVersion}`, 2)
  // 2. build
  for (const [cmd, args] of [['npm', ['run', 'build']], ['npx', builderArgs('release')]]) {
    const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: true })
    if ((r.status ?? 1) !== 0) stop(`${cmd} ${args[0]} failed`, 3)
  }
  unpacked = join(root, 'builds', 'release', 'win-unpacked')
} else if (from === 'latest') {
  const exe = latestBuildExe(process.cwd())
  if (!exe) stop('no build found in builds\\ (run scripts/build-windows.mjs first)', 3)
  unpacked = dirname(exe)
} else {
  unpacked = resolve(from)
}

// 3. output folder
const out = resolve(outArg ?? join(root, 'dist-windows'))
mkdirSync(out, { recursive: true })

const exe = join(unpacked, 'Claunes Agents.exe')
if (!existsSync(exe)) stop(`${exe} not found`, 3)

// 4. version probe
const pc = probeCommand(exe, process.env)
const probe = run(pc.file, pc.args, { timeout: 120_000 })
let info = {}
try {
  info = JSON.parse(probe.stdout)
} catch {
  /* judged below */
}
console.log(`version probe: ProductVersion=${info.ProductVersion} FileVersion=${info.FileVersion}`)
if (!judgeVersion(info, version)) stop(`the exe says ${info.ProductVersion ?? info.FileVersion ?? 'nothing'}, expected ${version}`, 4)

// Folders of an earlier run go to the Recycle Bin first (never a hard delete). One that stays would merge old files into the zip: stop.
function recycle(path) {
  const c = recycleCommand(path)
  spawnSync(c.file, c.args, { stdio: 'ignore' })
}
const stage = join(out, 'stage')
const check = join(out, 'check')
const stale = recycleStale([stage, check], recycle, existsSync)
if (stale.length > 0) stop(`could not move ${stale.join(', ')} to the Recycle Bin; remove it and run again`, 5)

// 5. stage and zip
const tar = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
const zipName = windowsZipName(version)
const zip = join(out, zipName)
mkdirSync(stage, { recursive: true })
cpSync(unpacked, join(stage, 'Claunes Agents'), { recursive: true })
const made = run(tar, tarCreateArgs(zip, stage), { stdio: 'inherit' })
if (made.status !== 0 || !existsSync(zip)) stop('tar.exe could not write the zip', 5)

// 6. re-read
mkdirSync(check, { recursive: true })
const read = run(tar, ['-xf', zip, '-C', check], { stdio: 'inherit' })
if (read.status !== 0 || !existsSync(join(check, 'Claunes Agents', 'Claunes Agents.exe'))) stop('tar.exe could not read the zip back', 6)
const listing = run(tar, ['-tf', zip])
console.log(`zip entries (first 5):\n${(listing.stdout ?? '').split(/\r?\n/).slice(0, 5).join('\n')}`)
console.log(`zip size: ${statSync(zip).size}`)
for (const path of recycleStale([stage, check], recycle, existsSync)) console.log(`kept ${path}`)

// 7. sha256
const hex = createHash('sha256').update(readFileSync(zip)).digest('hex')
const sha = `${zip}.sha256`
writeFileSync(sha, shaLine(hex, zipName))
console.log(`Zip: ${zip}`)
console.log(`Sha: ${sha}`)
console.log(`VERSION=${version}`)
