#!/usr/bin/env node
// Slice 117b (B7): the Windows build-app-copy.sh. Builds the app, packages builds\<stamp>\win-unpacked and a zip, keeps the newest 3 builds
// and moves older ones to the Recycle Bin (never a hard delete). Windows only.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildStamp, oldBuilds, recycleCommand } from './lib/windowsBuilds.mjs'

if (process.platform !== 'win32') {
  console.error('build-windows: Windows only')
  process.exit(2)
}

const root = resolve(import.meta.dirname, '..')
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const stamp = buildStamp(new Date())
const out = join(root, 'builds', stamp)

function step(command, args) {
  const status = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: true }).status ?? 1
  if (status !== 0) process.exit(status)
}

step('npm', ['run', 'build'])
step('npx', ['electron-builder', '--win', '--x64', '--publish', 'never', `-c.directories.output=builds\\${stamp}`])

const builds = join(root, 'builds')
for (const name of oldBuilds(existsSync(builds) ? readdirSync(builds) : [])) {
  const path = join(builds, name)
  const c = recycleCommand(path)
  const r = spawnSync(c.file, c.args, { stdio: 'ignore' })
  if (r.status !== 0 || existsSync(path)) console.log(`build-windows: kept ${path} (in use?)`)
}

console.log(`Built: ${join(out, 'win-unpacked', 'Claunes Agents.exe')}`)
console.log(`Zip: ${join(out, `Claunes-Agents-${version}-win-x64.zip`)}`)
