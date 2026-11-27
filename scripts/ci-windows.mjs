#!/usr/bin/env node
// Slice 113 (B7, P7, P9): what the report-only `windows` job of ci.yml runs. Install, typecheck, build, then the tests with a JSON report;
// the failed test files are printed as a block that tests/windows-known-failures.txt is written from (B9).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { failedFilesFromReport, formatKnownFailuresBlock } from './lib/windowsKnownFailures.mjs'

export function ciSteps(reportPath) {
  return [
    [process.execPath, ['scripts/install-windows.mjs']],
    ['npm', ['run', 'typecheck']],
    ['npm', ['run', 'build']],
    ['npm', ['test', '--', '--reporter=default', '--reporter=json', `--outputFile.json=${reportPath}`]]
  ]
}

function run([command, args]) {
  // The arguments are fixed literals; a shell only for npm (npm.cmd on Windows), so a node path with spaces
  // (C:\Program Files\nodejs\node.exe) is not split.
  return spawnSync(command, args, { stdio: 'inherit', shell: command === 'npm' }).status ?? 1
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reportPath = join(process.env.RUNNER_TEMP || tmpdir(), 'vitest-windows.json')
  const steps = ciSteps(reportPath)
  for (const step of steps.slice(0, 3)) {
    const status = run(step)
    if (status !== 0) process.exit(status)
  }
  const status = run(steps[3])
  if (existsSync(reportPath)) {
    const report = JSON.parse(readFileSync(reportPath, 'utf8'))
    process.stdout.write(formatKnownFailuresBlock(failedFilesFromReport(report, process.cwd())))
    process.exit(status)
  }
  console.log('windows-known-failures: no report')
  process.exit(1)
}
