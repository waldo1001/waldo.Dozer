#!/usr/bin/env node
// Slice 113 (P17, B4b): the documented way to install on Windows x64, without Visual Studio. The lockfile makes a plain `npm ci` run
// `node-gyp rebuild` for better-sqlite3; the shipped N-API binaries are enough, so install scripts are skipped and the two that matter run by hand.
import { spawnSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

export function installSteps() {
  return [
    ['npm', ['ci', '--ignore-scripts']],
    [process.execPath, ['node_modules/electron/install.js']],
    [process.execPath, ['node_modules/node-pty/scripts/post-install.js']]
  ]
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.platform !== 'win32') {
    process.stderr.write('install-windows: Windows only; use npm ci\n')
    process.exit(2)
  }
  for (const [command, args] of installSteps()) {
    const result = spawnSync(command, args, { stdio: 'inherit', shell: command === 'npm' })
    if (result.status !== 0) process.exit(result.status ?? 1)
  }
}
