#!/usr/bin/env node
// Slice 113 (B7, P7, P9): what the report-only `windows` job of ci.yml runs. Install, typecheck, build, then the tests with a JSON report;
// the failed test files are printed as a block that tests/windows-known-failures.txt is written from (B9).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { latestBuildExe } from './lib/windowsBuilds.mjs'
import { failedFilesFromReport, formatKnownFailuresBlock } from './lib/windowsKnownFailures.mjs'

export function ciSteps(reportPath) {
  return [
    [process.execPath, ['scripts/install-windows.mjs']],
    ['npm', ['run', 'typecheck']],
    ['npm', ['run', 'build']],
    // Three quarters of the cores: with all of them, a loaded runner spawns 526 workers at ~6 s each, and vitest's own fixed 60 s / 90 s start
    // timeouts (WORKER_START_TIMEOUT) fired twice (CI Windows run 46149422533: "Timeout starting forks runner") although every test passed.
    ['npm', ['test', '--', '--maxWorkers=75%', '--reporter=default', '--reporter=json', `--outputFile.json=${reportPath}`]],
    // Slice 117b (B9): report only. `latest` is the newest builds\<stamp> folder, so no step has to know the stamp.
    [process.execPath, ['scripts/build-windows.mjs']],
    [process.execPath, ['scripts/smoke-windows.mjs', 'latest', '9400']],
    // Slice 118a (B3): report only. Steps 4-7 of the release packaging on the real build: the version resource, tar.exe and the zip layout.
    [process.execPath, ['scripts/package-windows-release.mjs', '--from', 'latest', '--out', 'dist-windows']]
  ]
}

function run([command, args]) {
  // The arguments are fixed literals; a shell only for npm (npm.cmd on Windows), so a node path with spaces
  // (C:\Program Files\nodejs\node.exe) is not split.
  return spawnSync(command, args, { stdio: 'inherit', shell: command === 'npm' }).status ?? 1
}

// B6 probe, report only: the exe's icon (from resources/icon.png) must differ from Electron's own; both hashes go to the log.
function iconProbe() {
  const exe = latestBuildExe(process.cwd())
  if (!exe) return
  const script = `Add-Type -AssemblyName System.Drawing; foreach ($f in @('${exe.replaceAll("'", "''")}', 'node_modules\\electron\\dist\\electron.exe')) { $ms = New-Object IO.MemoryStream; [System.Drawing.Icon]::ExtractAssociatedIcon($f).ToBitmap().Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $h = [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($ms.ToArray())); Write-Output ('icon-probe ' + $f + ' ' + $h) }`
  spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { stdio: 'inherit' })
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reportPath = join(process.env.RUNNER_TEMP || tmpdir(), 'vitest-windows.json')
  const steps = ciSteps(reportPath)
  for (const step of steps.slice(0, 3)) {
    const status = run(step)
    if (status !== 0) process.exit(status)
  }
  const status = run(steps[3])
  if (!existsSync(reportPath)) {
    console.log('windows-known-failures: no report')
    process.exit(1)
  }
  const report = JSON.parse(readFileSync(reportPath, 'utf8'))
  process.stdout.write(formatKnownFailuresBlock(failedFilesFromReport(report, process.cwd())))
  // Package and smoke after the test report; a failed build skips the smoke. Both run with a scratch CLAUNES_HOME (B9).
  const buildStatus = run(steps[4])
  let smokeStatus = 0
  let packageStatus = 0
  if (buildStatus === 0) {
    process.env.CLAUNES_HOME = join(process.env.RUNNER_TEMP || tmpdir(), 'claunes-smoke')
    iconProbe()
    smokeStatus = run(steps[5])
    packageStatus = run(steps[6])
  }
  process.exit(status || buildStatus || smokeStatus || packageStatus)
}
