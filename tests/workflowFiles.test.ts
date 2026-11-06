import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Decision 86: the roles of the development harness are files in the repo; this pins them so a drift is a red test.
const root = resolve(__dirname, '..')
const read = (p: string): string => readFileSync(resolve(root, p), 'utf8')
const frontmatter = (text: string): Record<string, string> => {
  const m = /^---\n([\s\S]*?)\n---/.exec(text)
  return Object.fromEntries((m?.[1] ?? '').split('\n').map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]))
}

describe('development harness roles', () => {
  it.each([
    ['claunes-coder', 'sonnet'],
    ['claunes-reviewer', 'opus']
  ])('agent %s runs on %s', (name, model) => {
    const fm = frontmatter(read(`.claude/agents/${name}.md`))
    expect(fm['name']).toBe(name)
    expect(fm['model']).toBe(model)
    expect(fm['description']?.length ?? 0).toBeGreaterThan(40)
  })

  it('the spec skill runs in the session on Opus and grills waldo; no subagent can write a spec (decision 119)', () => {
    expect(existsSync(resolve(root, '.claude/agents/claunes-spec.md'))).toBe(false)
    const text = read('.claude/skills/claunes-spec/SKILL.md')
    const fm = frontmatter(text)
    expect(fm['name']).toBe('claunes-spec')
    expect(fm['model']).toBe('opus')
    expect(fm['context']).toBeUndefined()
    expect(fm['description']?.length ?? 0).toBeGreaterThan(40)
    expect(text).toContain('AskUserQuestion')
    expect(text).toContain('Never assume')
    // A new spec takes its number from the registry (decision 118).
    expect(text).toContain('node scripts/slice-queue.mjs reserve')
  })

  it('the coder stops for review and the reviewer gives one of three verdicts', () => {
    expect(read('.claude/agents/claunes-coder.md')).toMatch(/Do not land/)
    const reviewer = read('.claude/agents/claunes-reviewer.md')
    for (const verdict of ['LAND', 'FIX', 'BLOCK']) expect(reviewer).toContain(`\`${verdict}\``)
  })

  it('the slice skill lands only after review', () => {
    const skill = read('.claude/skills/claunes-slice/SKILL.md')
    expect(skill).toMatch(/## 7\. Review, then land/)
    expect(skill).toContain('claunes-reviewer')
  })

  it('the dev-loop skill exists', () => {
    expect(existsSync(resolve(root, '.claude/skills/dev-loop/SKILL.md'))).toBe(true)
  })

  it('the spec template has every section and the checklist', () => {
    const template = read('docs/slices/TEMPLATE.md')
    for (const h of ['## Goal', '## Verified against the code', '## Behaviour', '## Interfaces', '## Decisions', '## Tests (Red first)', '## Smoke', '## Files', '## Done when', '## Sonnet-codeable checklist']) {
      expect(template).toContain(h)
    }
    expect(existsSync(resolve(root, 'docs/slices/README.md'))).toBe(true)
  })
})
