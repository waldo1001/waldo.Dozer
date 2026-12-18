import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 136 (decisions 1579-1587): the Intel zip is signed, notarized and stapled on the Mac Mini by the sign-intel job; the
// Intel Mac only builds. Read from the workflow text (the `yaml` package is not a dependency), like tests/ciWorkflow.test.ts.
const root = resolve(__dirname, '..')
const release = readFileSync(resolve(root, '.github/workflows/release.yml'), 'utf8')
const code = (text: string): string => text.split('\n').filter((l) => !l.trim().startsWith('#')).join('\n')

/** The text of one job: from its key to the next job key (or the end). */
const job = (name: string): string => {
  const start = release.indexOf(`\n  ${name}:`)
  expect(start, name).toBeGreaterThan(-1)
  const rest = release.slice(start + 1)
  const next = rest.slice(1).search(/\n  [a-z0-9-]+:\n/)
  return next < 0 ? rest : rest.slice(0, next + 1)
}

/** The text of one step: from `- name: <name>` to the next step (or the end of the job text). */
const step = (jobText: string, name: string): string => {
  const start = jobText.indexOf(`- name: ${name}`)
  expect(start, name).toBeGreaterThan(-1)
  const rest = jobText.slice(start)
  const next = rest.indexOf('\n      - ')
  return next < 0 ? rest : rest.slice(0, next)
}

describe('release.yml sign-intel (slice 136)', () => {
  it('sign-intel runs on the Mac Mini after intel', () => {
    const s = job('sign-intel')
    expect(s).toContain('needs: intel\n')
    expect(s).toContain('runs-on: [self-hosted, claunes]') // old name: the runner labels stay (slice 191 reworks the runners)
    expect(s).not.toContain('claunes-x64') // old name: the runner labels stay (slice 191 reworks the runners)
  })

  it('nothing needs sign-intel, and only sign-intel needs intel', () => {
    expect(release).not.toMatch(/needs:\s*\[?[^\n]*\bsign-intel\b/)
    expect(release.replace(job('sign-intel'), '')).not.toMatch(/needs:\s*\[?[^\n]*\bintel\b/)
    expect(job('publish')).not.toMatch(/^\s+needs:/m)
  })

  it('intel uploads only the unsigned pair', () => {
    const intel = job('intel')
    const upload = intel.split('\n').find((l) => l.includes('gh release upload')) ?? ''
    expect(upload).toContain('-intel-unsigned.zip"')
    expect(upload).toContain('-intel-unsigned.zip.sha256"')
    expect(intel).not.toMatch(/-intel\.zip/)
    expect(intel).not.toContain('secrets.')
  })

  it('sign-intel checks Rosetta before anything else', () => {
    const s = job('sign-intel')
    expect(s).toContain('arch -x86_64 /usr/bin/true')
    expect(s).toContain('Rosetta is not installed on the Mac Mini; run softwareupdate --install-rosetta --agree-to-license')
    const at = (x: string): number => s.indexOf(x)
    expect(at('name: Check Rosetta')).toBeGreaterThan(-1)
    expect(at('name: Check Rosetta')).toBeLessThan(at('npm ci'))
    expect(at('npm ci')).toBeLessThan(at('name: Import signing certificate'))
  })

  it('sign-intel downloads from the release and checks the sha before signing', () => {
    const s = job('sign-intel')
    expect(s).toContain('gh release download "$TAG" -p "$U" -p "$U.sha256"')
    expect(s).toContain('shasum -a 256 -c "$U.sha256"')
    expect(s.indexOf('name: Download the unsigned Intel zip')).toBeGreaterThan(-1)
    expect(s.indexOf('name: Download the unsigned Intel zip')).toBeLessThan(s.indexOf('name: Import signing certificate'))
  })

  it('the certificate import is the same in publish and sign-intel', () => {
    const a = step(job('publish'), 'Import signing certificate')
    const b = step(job('sign-intel'), 'Import signing certificate')
    expect(a).toContain('security import')
    expect(b).toBe(a)
  })

  it('sign-intel signs the prepackaged app, verifies and publishes the signed pair', () => {
    const s = job('sign-intel')
    for (const x of [
      'scripts/release.sh "$IDENTITY" --prepackaged "$RUNNER_TEMP/in/Dozer.app"',
      'xcrun stapler validate "$APP"',
      'spctl -a -vv -t exec "$APP"',
      'scripts/check-bundle-arch.sh "$APP" x86_64',
      '-intel.zip"',
      '--clobber',
    ]) expect(s).toContain(x)
  })

  it('the unsigned pair is deleted only after the signed upload', () => {
    const s = job('sign-intel')
    const p = step(s, 'Publish the signed Intel zip')
    expect(p.indexOf('gh release upload')).toBeGreaterThan(-1)
    expect(p.indexOf('gh release upload')).toBeLessThan(p.indexOf('gh release delete-asset'))
    expect(p).toContain('delete-asset "$TAG" "$U" --yes')
    expect(p).toContain('delete-asset "$TAG" "$U.sha256" --yes')
    expect(s.indexOf('name: Verify')).toBeGreaterThan(-1)
    expect(s.indexOf('name: Verify')).toBeLessThan(s.indexOf('name: Publish the signed Intel zip'))
    expect(s.indexOf('name: Publish the signed Intel zip')).toBeLessThan(s.indexOf('name: Clean up keychain'))
  })

  it('sign-intel always removes its keychain and the downloaded app', () => {
    const c = step(job('sign-intel'), 'Clean up keychain')
    expect(c).toContain('if: always()')
    expect(c).toContain('security delete-keychain "$KEYCHAIN"')
    expect(c).toContain('rm -rf "$RUNNER_TEMP/in"')
  })

  it('release.yml moves nothing through Actions artifacts or caches', () => {
    const c = code(release)
    for (const x of ['upload-artifact', 'download-artifact', 'actions/cache']) expect(c).not.toContain(x)
    expect(c).not.toMatch(/^\s+cache:/m)
  })
})
