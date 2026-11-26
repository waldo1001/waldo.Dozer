// Slice 113 (P5, B5): the list of test files skipped on Windows (tests/windows-known-failures.txt) and the report helpers of scripts/ci-windows.mjs.
import { posix, win32 } from 'node:path'

const TEST_FILE = /^tests\/[A-Za-z0-9_./-]+\.test\.ts$/

export function parseKnownFailures(text) {
  const files = []
  text.split('\n').forEach((raw, index) => {
    const line = raw.trim()
    if (line === '' || line.startsWith('#')) return
    if (!TEST_FILE.test(line)) throw new Error(`windows-known-failures.txt line ${index + 1}: not a test file: ${line}`)
    files.push(line)
  })
  return files
}

export function knownFailureExcludes(platform, text) {
  return platform === 'win32' ? parseKnownFailures(text) : []
}

/** `testResults[].name` of a vitest JSON report whose status is failed, relative to `root`, with forward slashes, unique and sorted. */
export function failedFilesFromReport(report, root) {
  const helper = /^[A-Za-z]:|\\/.test(root) ? win32 : posix
  const files = report.testResults
    .filter((result) => result.status === 'failed')
    .map((result) => helper.relative(root, result.name).replaceAll('\\', '/'))
  return [...new Set(files)].sort()
}

export function formatKnownFailuresBlock(files) {
  return `windows-known-failures: begin (${files.length} files)\n${files.map((f) => `${f}\n`).join('')}windows-known-failures: end\n`
}
