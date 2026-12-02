#!/usr/bin/env node
// Slice 137 (P1): makes sure node_modules/electron/dist exists before packaging. Electron 45 has no install script: the binary is
// downloaded on the first require('electron'), so the `intel` release job (no tests before packaging) must trigger it itself.
import { existsSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Slice 137 (P1): makes sure node_modules/electron/dist exists before packaging; Electron 45 downloads it on the first require. */
export function ensureElectron({ load, exists, distDir }) {
  let path
  try {
    path = load()
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, message: `Electron binary missing and could not be downloaded: ${reason}` }
  }
  if (!exists(distDir)) return { ok: false, message: `Electron binary missing: ${distDir}` }
  return { ok: true, path }
}

// realpath on argv[1]: a symlinked start path (/var -> /private/var) must not skip this part silently.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const result = ensureElectron({
    load: () => createRequire(join(root, 'package.json'))('electron'),
    exists: existsSync,
    distDir: join(root, 'node_modules', 'electron', 'dist')
  })
  if (result.ok) {
    console.log(`Electron binary: ${result.path}`)
  } else {
    console.error(result.message)
    process.exit(1)
  }
}
