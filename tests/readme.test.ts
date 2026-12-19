import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Slice 197: the README is for people who want to try Dozer; the developer log it used to be lives in docs/DEVELOPMENT.md.
// The pinned SHARED_FILES list is checked in tests/sliceQueue.test.ts.

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path: string): string => readFileSync(join(ROOT, path), 'utf8')
const readme = (): string => read('README.md')

const HEADINGS = [
  '## Why "Dozer"?',
  '## What it does',
  '## Requirements',
  '## Install',
  '## Your data',
  '## Status and contributing',
  '## How it is built',
  '## License and trademarks'
]

describe('README.md', () => {
  it('starts with the title', () => {
    expect(readme().startsWith('# Dozer\n')).toBe(true)
  })

  it('has the headings of the spec, in order', () => {
    const text = readme()
    const found = HEADINGS.map((h) => text.indexOf(`\n${h}\n`))
    expect(found.every((i) => i >= 0)).toBe(true)
    expect([...found].sort((a, b) => a - b)).toEqual(found)
  })

  it('has the crew paragraph, the contributing paragraph and the not-affiliated line, word for word', () => {
    const text = readme()
    expect(text).toContain(
      'Dozer is one of the crew of the Nebuchadnezzar in The Matrix, the people on the ship who keep watch while the others are jacked in. This app does the same for your Claude sessions: one window, many sessions running, and you keep watch over all of them.'
    )
    expect(text).toContain('A personal project, shared as is, with no support promised. Issues are welcome; open an issue before a pull request, so we can agree on it first.')
    expect(text).toContain('Dozer is not made, endorsed or supported by Anthropic, OpenAI or GitHub.')
  })

  it('has no private wording and no em or en dash', () => {
    const text = readme()
    for (const word of ['Private and not for distribution', 'iFacto', 'Dynex']) expect(text).not.toContain(word)
    expect(text).not.toContain('\u2014')
    expect(text).not.toContain('\u2013')
  })

  it('links only to files that exist', () => {
    const targets = [...readme().matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]!).filter((t) => !/^(https?:|mailto:|#)/.test(t))
    expect(targets.length).toBeGreaterThan(5)
    const missing = targets.map((t) => t.split('#')[0]!).filter((t) => t !== '' && !existsSync(join(ROOT, t)))
    expect(missing).toEqual([])
  })

  it('embeds three screenshots that exist and are at most 600 KB', () => {
    const images = [...readme().matchAll(/!\[[^\]]*\]\((docs\/images\/[^)\s]+\.png)\)/g)].map((m) => m[1]!)
    expect(images).toEqual(['docs/images/chat.png', 'docs/images/needs-me.png', 'docs/images/accounts.png'])
    for (const image of images) {
      expect(existsSync(join(ROOT, image)), image).toBe(true)
      expect(statSync(join(ROOT, image)).size, image).toBeLessThanOrEqual(600 * 1024)
    }
  })
})

describe('docs/DEVELOPMENT.md', () => {
  it('is the moved development log', () => {
    expect(existsSync(join(ROOT, 'docs/DEVELOPMENT.md'))).toBe(true)
    const log = read('docs/DEVELOPMENT.md')
    expect(log.startsWith('# Dozer: development log\n')).toBe(true)
    expect(log).toContain('## Setup injection and the session manager (slice 14b, decisions 62-64)')
  })
})
