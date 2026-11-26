#!/usr/bin/env node
// Slice 113 (P6, P16): the npm `postinstall`. Mac: rebuild native modules for Electron and make node-pty's spawn-helper executable.
// Windows: nothing; better-sqlite3 and node-pty ship N-API binaries for win32-x64, and install-app-deps would need Visual Studio.
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export function postinstallSteps(platform) {
  if (platform === 'win32') return []
  return platform === 'darwin' ? ['install-app-deps', 'chmod spawn-helper'] : ['install-app-deps']
}

function spawnHelpers() {
  const prebuilds = 'node_modules/node-pty/prebuilds'
  const found = existsSync(prebuilds)
    ? readdirSync(prebuilds).filter((d) => d.startsWith('darwin-')).map((d) => join(prebuilds, d, 'spawn-helper'))
    : []
  return [...found, 'node_modules/node-pty/build/Release/spawn-helper'].filter((f) => existsSync(f))
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const steps = postinstallSteps(process.platform)
  if (steps.length === 0) {
    console.log('postinstall: nothing to do on Windows (prebuilt binaries)')
  }
  for (const step of steps) {
    if (step === 'install-app-deps') {
      const result = spawnSync(process.execPath, ['node_modules/electron-builder/cli.js', 'install-app-deps'], { stdio: 'inherit' })
      if (result.status !== 0) process.exit(result.status ?? 1)
    } else {
      for (const file of spawnHelpers()) {
        try {
          chmodSync(file, 0o755)
        } catch {
          /* same as the `|| true` it replaces */
        }
      }
    }
  }
}
