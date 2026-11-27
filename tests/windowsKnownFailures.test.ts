import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  failedFilesFromReport,
  formatKnownFailuresBlock,
  knownFailureExcludes,
  parseKnownFailures
} from '../scripts/lib/windowsKnownFailures.mjs'

// Slice 113 (P5, B5): the list of test files that do not pass on Windows yet, and the helpers around it.
const root = resolve(__dirname, '..')

describe('parseKnownFailures', () => {
  it('skips comments and blank lines and trims whitespace and a trailing CR', () => {
    expect(parseKnownFailures('# c\n\ntests/a.test.ts\r\n  tests/b.test.ts  \n')).toEqual(['tests/a.test.ts', 'tests/b.test.ts'])
  })

  it('names the line of anything that is not a test file', () => {
    expect(() => parseKnownFailures('# c\ntests/a.test.ts\nsrc/x.ts\n')).toThrow('windows-known-failures.txt line 3: not a test file: src/x.ts')
  })
})

describe('knownFailureExcludes', () => {
  it('excludes nothing outside Windows', () => {
    expect(knownFailureExcludes('darwin', 'tests/a.test.ts')).toEqual([])
    expect(knownFailureExcludes('win32', 'tests/a.test.ts')).toEqual(['tests/a.test.ts'])
  })
})

describe('failedFilesFromReport', () => {
  it('returns the failed files relative to the root, with forward slashes, sorted', () => {
    const report = {
      testResults: [
        { name: 'C:\\r\\tests\\b.test.ts', status: 'failed' },
        { name: 'C:\\r\\tests\\a.test.ts', status: 'failed' },
        { name: 'C:\\r\\tests\\c.test.ts', status: 'passed' }
      ]
    }
    expect(failedFilesFromReport(report, 'C:\\r')).toEqual(['tests/a.test.ts', 'tests/b.test.ts'])
  })
})

describe('formatKnownFailuresBlock', () => {
  it('wraps the files in two marker lines', () => {
    expect(formatKnownFailuresBlock(['tests/a.test.ts'])).toBe('windows-known-failures: begin (1 files)\ntests/a.test.ts\nwindows-known-failures: end\n')
    expect(formatKnownFailuresBlock([])).toBe('windows-known-failures: begin (0 files)\nwindows-known-failures: end\n')
  })
})

describe('the committed list and the vitest config', () => {
  const text = readFileSync(resolve(root, 'tests/windows-known-failures.txt'), 'utf8')

  it('parses, starts with the header, is sorted and names existing files', () => {
    const lines = text.split('\n')
    expect(lines[0]).toBe('# Test files that do not pass on Windows yet (slice 113, P5). Skipped on win32 only; the Mac runs them all.')
    expect(lines[1]).toBe('# Only ever remove a line (when its file passes on Windows); never add one. docs/WINDOWS-ROADMAP.md names the slice that fixes each group.')
    const files = parseKnownFailures(text)
    expect(files).toEqual([...files].sort())
    for (const f of files) expect(existsSync(resolve(root, f)), f).toBe(true)
  })

  it('is wired into vitest.config.mts', () => {
    const config = readFileSync(resolve(root, 'vitest.config.mts'), 'utf8')
    expect(config).toContain('knownFailureExcludes(process.platform')
    expect(config).toContain('configDefaults.exclude')
  })
})
