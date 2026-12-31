import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

// The import step of release.yml, run in bash with fake `security` and `curl`: Apple's intermediate may already be installed on the
// signing Mac (waldomacmini2 has it in its System keychain), and then `security import` says it already exists. Never the real `security`.
const read = (name: string): string => readFileSync(resolve(__dirname, '..', '.github/workflows', name), 'utf8').replace(/\r\n/g, '\n')
const step = (text: string, name: string): string => {
  const start = text.indexOf(`- name: ${name}`)
  expect(start, name).toBeGreaterThan(-1)
  const rest = text.slice(start)
  const next = rest.indexOf('\n      - ')
  return (next < 0 ? rest : rest.slice(0, next)).trimEnd()
}
const script = (stepText: string): string =>
  stepText.slice(stepText.indexOf('run: |\n') + 'run: |\n'.length).split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n')

const IMPORT = 'Import signing certificate'

describe.skipIf(process.platform === 'win32')('the certificate import with a fake security', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'dozer-signing-'))
    mkdirSync(join(dir, 'bin'))
    const fake = (name: string, body: string): void => {
      writeFileSync(join(dir, 'bin', name), `#!/bin/bash\n${body}\n`)
      chmodSync(join(dir, 'bin', name), 0o755)
    }
    fake('security', [
      'echo "$*" >> "$RUNNER_TEMP/calls"',
      'case "$1 $2" in',
      '  "import "*.cer) if [ -n "$FAKE_CER_ERROR" ]; then echo "$FAKE_CER_ERROR" >&2; exit 1; fi ;;',
      '  "import "*.p12) if [ -n "$FAKE_P12_ERROR" ]; then echo "$FAKE_P12_ERROR" >&2; exit 1; fi ;;',
      '  "find-identity "*) echo \'  1) ABC "Developer ID Application: Test (TEAM)"\' ;;',
      'esac',
    ].join('\n'))
    fake('curl', 'while [ $# -gt 0 ]; do [ "$1" = "-o" ] && echo cert > "$2"; shift; done')
    fake('shasum', 'cat >/dev/null')
    fake('uuidgen', 'echo pw')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const run = (env: Record<string, string>) => {
    const path = `${join(dir, 'bin')}:/usr/bin:/bin`
    expect(execFileSync('/bin/bash', ['-c', 'command -v security'], { env: { PATH: path }, encoding: 'utf8' }).trim()).toBe(join(dir, 'bin', 'security'))
    const r = spawnSync('/bin/bash', ['-e', '-c', script(step(read('release.yml'), IMPORT))], {
      encoding: 'utf8',
      env: { PATH: path, RUNNER_TEMP: dir, GITHUB_ENV: join(dir, 'env'), MACOS_CERT_P12: 'eA==', MACOS_CERT_PASSWORD: 'x', ...env },
    })
    return { ...r, env: existsSync(join(dir, 'env')) ? readFileSync(join(dir, 'env'), 'utf8') : '' }
  }
  const DUPLICATE = 'security: SecKeychainItemImport: The specified item already exists in the keychain.'

  it('imports both intermediates and sets the identity', () => {
    const r = run({})
    expect(r.status, r.stderr).toBe(0)
    expect(readFileSync(join(dir, 'calls'), 'utf8').match(/^import .*\.cer /gm)).toHaveLength(2)
    expect(r.env).toContain('IDENTITY=Developer ID Application: Test (TEAM)')
  })

  it('goes on when an intermediate is already installed on the Mac', () => {
    const r = run({ FAKE_CER_ERROR: DUPLICATE })
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout).toContain('DeveloperIDG2CA.cer is already installed on this Mac')
    expect(r.env).toContain('IDENTITY=Developer ID Application: Test (TEAM)')
  })

  it('stops on any other import error of an intermediate and prints it', () => {
    const r = run({ FAKE_CER_ERROR: 'security: SecKeychainItemImport: Unknown format in import.' })
    expect(r.status).toBe(1)
    expect(r.stdout + r.stderr).toContain('Unknown format in import')
    expect(r.env).not.toContain('IDENTITY=')
  })

  it('stops when the signing certificate itself fails to import, and the cleanup step knows the keychain', () => {
    const r = run({ FAKE_P12_ERROR: DUPLICATE })
    expect(r.status).not.toBe(0)
    expect(r.env).toContain(`KEYCHAIN=${join(dir, 'signing.keychain-db')}`)
  })
})

describe('sign-check.yml', () => {
  const check = read('sign-check.yml')
  const code = check.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')

  it('imports the certificate and cleans up exactly like publish', () => {
    expect(step(check, IMPORT)).toBe(step(read('release.yml'), IMPORT))
    const cleanup = step(check, 'Clean up keychain')
    expect(cleanup).toContain('if: always()')
    expect(cleanup).toContain('security delete-keychain "$KEYCHAIN"')
  })

  it('starts by hand only, in the environment release, with read-only access and no notary secret', () => {
    expect(code).toMatch(/\non:\n {2}workflow_dispatch:\n\n/)
    expect(code).toContain('    environment: release\n')
    expect(code).toContain('permissions: {}\n')
    expect(code).not.toContain('NOTARY_')
    expect(code).not.toContain('gh release')
    expect(code).not.toContain('uses:')
  })
})
