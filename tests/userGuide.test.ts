import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The user guide (slice 152a): 27 pages (slice 210c added operators), one shape, written for users and not for developers.
const DIR = resolve(__dirname, '../docs/user')

const IDS = [
  'getting-started', 'accounts', 'profiles', 'sessions', 'chats', 'assistant', 'spaces', 'tabs-and-panes',
  'needs-me', 'right-panel', 'connectors', 'linking-sessions', 'schedules', 'browser', 'archive',
  'continue-on-another-account', 'usage', 'themes', 'remote', 'codex', 'copilot', 'local-models', 'updates', 'shortcuts', 'settings', 'agents', 'operators'
]

const page = (id: string): string => readFileSync(join(DIR, `${id}.md`), 'utf8')

describe('docs/user', () => {
  it('holds exactly the 27 pages of the spec', () => {
    expect(existsSync(DIR)).toBe(true)
    expect(readdirSync(DIR).sort()).toEqual(IDS.map((i) => `${i}.md`).sort())
    expect(IDS).toHaveLength(27)
  })

  describe.each(IDS)('%s.md', (id) => {
    it('starts with a title and has the four headings in order', () => {
      const text = page(id)
      expect(text.split('\n')[0]).toMatch(/^# \S/)
      const headings = text.split('\n').filter((l) => /^## /.test(l)).map((l) => l.slice(3).trim())
      expect(headings).toEqual(['What it is', 'How to use it', 'Limits', 'Tips'])
    })

    it('has a size in range and no developer words', () => {
      const text = page(id)
      expect(text.length).toBeGreaterThanOrEqual(400)
      expect(text.length).toBeLessThanOrEqual(12000)
      expect(text).not.toMatch(/\b(slice|decision)s?\s+\d/i)
      expect(text).not.toMatch(/DOZER_/)
      expect(text).not.toMatch(/fake SDK/i)
      expect(text).not.toMatch(/test copy/i)
      expect(text).not.toMatch(/\bsrc\//)
    })
  })

  it.each(['linking-sessions', 'schedules'])('%s.md has at least two fenced code blocks under Tips', (id) => {
    const text = page(id)
    const tips = text.slice(text.indexOf('\n## Tips'))
    const fences = tips.split('\n').filter((l) => /^```/.test(l)).length
    expect(fences).toBeGreaterThanOrEqual(4)
  })
})
