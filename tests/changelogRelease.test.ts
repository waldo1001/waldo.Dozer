import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const SCRIPT = resolve(__dirname, '../scripts/changelog-release.mjs')
const dirs: string[] = []

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const FIXTURE = [
  '# What is new in Claunes Agents',
  '',
  '## Unreleased',
  '',
  '- First change.',
  '- Second change.',
  '',
  '## 1.2.2 (2026-01-01)',
  '',
  '- Older change.',
  '',
  '## Earlier versions',
  '',
  'Before that, many things.',
  ''
].join('\n')

type Release = (text: string, version: string, date: string) => { ok: true; text: string } | { ok: false; error: string }
async function load(): Promise<Release> {
  const mod = (await import(SCRIPT)) as { releaseChangelog: Release }
  return mod.releaseChangelog
}

describe('releaseChangelog', () => {
  it('moves the Unreleased lines into a new version section and leaves the rest byte-identical', async () => {
    const releaseChangelog = await load()
    const r = releaseChangelog(FIXTURE, '1.2.3', '2026-01-02')
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const expected = FIXTURE.replace(
      '## Unreleased\n\n- First change.\n- Second change.\n\n',
      '## Unreleased\n\n## 1.2.3 (2026-01-02)\n\n- First change.\n- Second change.\n\n'
    )
    expect(r.text).toBe(expected)
    expect(r.text).toContain('## Unreleased\n\n## 1.2.3 (2026-01-02)\n')
  })

  it('an empty Unreleased returns the error', async () => {
    const releaseChangelog = await load()
    const empty = FIXTURE.replace('- First change.\n- Second change.\n', '')
    expect(releaseChangelog(empty, '1.2.3', '2026-01-02')).toEqual({
      ok: false,
      error: 'refusing: CHANGELOG.md has nothing under "## Unreleased". Add what is new for the user first.'
    })
  })

  it('a missing Unreleased and an existing version return their errors', async () => {
    const releaseChangelog = await load()
    const none = FIXTURE.replace('## Unreleased', '## Soon')
    expect(releaseChangelog(none, '1.2.3', '2026-01-02')).toEqual({ ok: false, error: 'refusing: CHANGELOG.md has no "## Unreleased" section' })
    expect(releaseChangelog(FIXTURE, '1.2.2', '2026-01-02')).toEqual({ ok: false, error: 'refusing: CHANGELOG.md already has a section for 1.2.2' })
  })
})

function run(args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env: { PATH: process.env['PATH'] ?? '', ELECTRON_RUN_AS_NODE: '1' } })
}

describe('scripts/changelog-release.mjs', () => {
  it('exits 2 with the usage line for a wrong argument count', () => {
    const r = run(['/tmp', '1.2.3'])
    expect(r.status).toBe(2)
    expect(r.stderr).toContain('usage: changelog-release.mjs <root> <X.Y.Z> <YYYY-MM-DD>')
  })

  it('exits 1 for a missing file', () => {
    const d = mkdtempSync(join(tmpdir(), 'claunes-chlog-'))
    dirs.push(d)
    const r = run([d, '1.2.3', '2026-01-02'])
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(`refusing: ${join(d, 'CHANGELOG.md')} not found`)
  })

  it('rewrites the file on the happy path and prints the line', () => {
    const d = mkdtempSync(join(tmpdir(), 'claunes-chlog-'))
    dirs.push(d)
    writeFileSync(join(d, 'CHANGELOG.md'), FIXTURE)
    const r = run([d, '1.2.3', '2026-01-02'])
    expect(r.status).toBe(0)
    expect(r.stdout.trim()).toBe('CHANGELOG.md: Unreleased is now 1.2.3')
    expect(readFileSync(join(d, 'CHANGELOG.md'), 'utf8')).toContain('## Unreleased\n\n## 1.2.3 (2026-01-02)\n\n- First change.')
  })
})
