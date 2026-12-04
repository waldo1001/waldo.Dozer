import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadGuide } from '../src/main/help/guide'
import { helpPaths } from '../src/main/help/paths'

// Slice 152b (B1, B3): where the guide is, and how it is read.

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-help-guide-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function fixture(): { guideDir: string; changelogFile: string } {
  const guideDir = join(dir, 'user')
  mkdirSync(guideDir)
  writeFileSync(join(guideDir, 'schedules.md'), '# Schedules\n\nRun a prompt on a timer.\n\n## What it is\n\nA schedule starts a session.\n\n## Tips\n\nTry a watch schedule.\n')
  writeFileSync(join(guideDir, 'accounts.md'), 'No title here.\n\n## What it is\n\nAn account is a login.\n')
  writeFileSync(join(guideDir, 'notes.txt'), 'not a page')
  const changelogFile = join(dir, 'CHANGELOG.md')
  writeFileSync(changelogFile, '# What is new in Claunes Agents\n\n## Unreleased\n\n- One.\n\n## 1.0.0 (2026-01-01)\n\n- First.\n')
  return { guideDir, changelogFile }
}

describe('loadGuide (B3)', () => {
  it('returns the pages sorted by file name, titles from line 1, sections split at "## ", the introduction as heading ""', () => {
    const guide = loadGuide(fixture())
    expect(guide.pages.map((p) => p.id)).toEqual(['accounts', 'schedules'])
    const schedules = guide.pages[1]!
    expect(schedules.title).toBe('Schedules')
    expect(schedules.sections.map((s) => s.heading)).toEqual(['', 'What it is', 'Tips'])
    expect(schedules.sections[0]!.text).toContain('Run a prompt on a timer.')
    expect(schedules.sections[1]!.text).toBe('A schedule starts a session.')
    expect(schedules.sections[2]!.text).toBe('Try a watch schedule.')
  })

  it('a page without "# " on line 1 takes its id as title', () => {
    const guide = loadGuide(fixture())
    expect(guide.pages[0]!.title).toBe('accounts')
  })

  it('the changelog is one more page: id changelog, title "What is new", one section per "## " heading', () => {
    const guide = loadGuide(fixture())
    expect(guide.changelog?.id).toBe('changelog')
    expect(guide.changelog?.title).toBe('What is new')
    expect(guide.changelog?.sections.map((s) => s.heading)).toEqual(['', 'Unreleased', '1.0.0 (2026-01-01)'])
  })

  it('a missing folder returns no pages and no changelog and does not throw', () => {
    expect(loadGuide({ guideDir: join(dir, 'nope'), changelogFile: join(dir, 'nope.md') })).toEqual({ pages: [], changelog: null })
  })

  it('a folder with no page returns the empty guide, whatever the changelog', () => {
    mkdirSync(join(dir, 'empty'))
    writeFileSync(join(dir, 'CHANGELOG.md'), '# x\n\n## 1.0.0 (2026-01-01)\n\n- a\n')
    expect(loadGuide({ guideDir: join(dir, 'empty'), changelogFile: join(dir, 'CHANGELOG.md') })).toEqual({ pages: [], changelog: null })
  })

  it('a guide folder with a missing changelog still has its pages', () => {
    const f = fixture()
    const guide = loadGuide({ guideDir: f.guideDir, changelogFile: join(dir, 'missing.md') })
    expect(guide.pages).toHaveLength(2)
    expect(guide.changelog).toBeNull()
  })
})

describe('helpPaths (B1)', () => {
  const base = { isPackaged: false, resourcesPath: resolve('/res'), mainDir: resolve('/app/out/main') }

  it('CLAUNES_HELP_DIR (absolute) wins: <it>/user and <it>/CHANGELOG.md', () => {
    const helpDir = resolve('/tmp/help-dir')
    expect(helpPaths({ ...base, isPackaged: true, env: { CLAUNES_HELP_DIR: helpDir } })).toEqual({ guideDir: join(helpDir, 'user'), changelogFile: join(helpDir, 'CHANGELOG.md') })
  })

  it('packaged: <resourcesPath>/help/user and <resourcesPath>/help/CHANGELOG.md', () => {
    expect(helpPaths({ ...base, isPackaged: true, env: {} })).toEqual({ guideDir: join(base.resourcesPath, 'help', 'user'), changelogFile: join(base.resourcesPath, 'help', 'CHANGELOG.md') })
  })

  it('not packaged: <mainDir>/../../docs/user and <mainDir>/../../CHANGELOG.md', () => {
    expect(helpPaths({ ...base, env: {} })).toEqual({ guideDir: resolve(base.mainDir, '../../docs/user'), changelogFile: resolve(base.mainDir, '../../CHANGELOG.md') })
  })

  it('a relative CLAUNES_HELP_DIR is ignored', () => {
    expect(helpPaths({ ...base, env: { CLAUNES_HELP_DIR: 'relative/dir' } }).guideDir).toBe(resolve(base.mainDir, '../../docs/user'))
  })
})
