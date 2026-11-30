#!/usr/bin/env node
// Slice 113 (P6): `npm test`. Vitest runs under Electron's Node so the native modules match; every extra argument goes to vitest.
// On Windows the drive letter is uppercased: from a c:\ working directory vitest loaded its runner twice and every file had no tests (slice 124).
// A Node script instead of `ELECTRON_RUN_AS_NODE=1 electron ...` because npm runs scripts through cmd.exe on Windows.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

export function testCommand(electronPath, argv, env, cwd = process.cwd(), platform = process.platform) {
  return {
    command: electronPath,
    args: ['node_modules/vitest/vitest.mjs', 'run', ...argv],
    env: { ...env, ELECTRON_RUN_AS_NODE: '1' },
    cwd: platform === 'win32' ? cwd.replace(/^[a-z]:/, (d) => d.toUpperCase()) : cwd
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const electronPath = createRequire(import.meta.url)('electron')
  const { command, args, env, cwd } = testCommand(electronPath, process.argv.slice(2), process.env)
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  process.exit(result.status ?? 1)
}
