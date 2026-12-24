import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The bump autopilot (slice 230b, decisions 2600-2618) is a skill a scheduled session follows with waldo's `gh` login. These tests pin
// the commands it may write and the sentences the safety rules rest on.
const ROOT = resolve(__dirname, '..')
const read = (path: string): string => (existsSync(resolve(ROOT, path)) ? readFileSync(resolve(ROOT, path), 'utf8') : '')
const text = read('.claude/skills/bump-autopilot/SKILL.md')
const flat = text.replace(/\s+/g, ' ')

/** Every command of the skill: the lines of its fenced blocks and its inline code spans. */
const commands = [
  ...[...text.matchAll(/^```[a-z]*\n([\s\S]*?)^```/gm)].flatMap((m) => (m[1] ?? '').split('\n')),
  ...[...text.replace(/^```[\s\S]*?^```/gm, '').matchAll(/`([^`\n]+)`/g)].map((m) => m[1] ?? '')
].map((c) => c.trim())

const starting = (word: string): string[] => commands.filter((c) => c.startsWith(`${word} `))

describe('the bump autopilot skill', () => {
  it('has the frontmatter name', () => {
    const m = /^---\n([\s\S]*?)\n---/.exec(text)
    expect(m?.[1]).toMatch(/^name: bump-autopilot$/m)
    expect(m?.[1]).toMatch(/^description: .{40,}/m)
  })

  it('writes to GitHub with gh only by starting bump-merge.yml and operator-release.yml', () => {
    const reads = /^gh (pr (list|view|checks)|run (list|view|watch)|release view)( |$)/
    const writes = starting('gh').filter((c) => !reads.test(c))
    expect(writes.length).toBeGreaterThan(0)
    for (const c of writes) expect(c).toMatch(/^gh workflow run (bump-merge\.yml -f pr=<n>|operator-release\.yml)$/)
    expect(writes).toContain('gh workflow run bump-merge.yml -f pr=<n>')
    expect(writes).toContain('gh workflow run operator-release.yml')
  })

  it('runs only these helper commands, ci release the one write of the watch helper', () => {
    const allowed =
      /^node scripts\/(github-watch\.mjs ci release pr-<n>|bump-merge\.mjs verdict --pr <n>|operator-release\.mjs check|bump-reread\.mjs (prepare <pr>|check-push|mark))/
    const helpers = starting('node')
    expect(helpers).toContain('node scripts/github-watch.mjs ci release pr-<n>')
    for (const c of helpers) expect(c).toMatch(allowed)
    expect(flat).not.toMatch(/github-watch\.mjs (?!ci release)/)
  })

  it('never holds gh pr merge, --admin, --auto or a push of its own', () => {
    expect(text).not.toContain('gh pr merge')
    expect(text).not.toContain('--admin')
    expect(text).not.toContain('--auto')
    expect(starting('git').filter((c) => !/^git (fetch|ls-remote) /.test(c))).toEqual([])
    expect(flat).toContain('Never merge, approve, tag, rerun, close or comment, and never dispatch any other workflow')
  })

  it('takes the re-read from slice 226 with its reviewer on Opus', () => {
    expect(flat).toContain('.claude/skills/bump-reread/SKILL.md')
    expect(flat).toContain('dozer-reviewer')
    expect(flat).toContain('Opus')
  })

  it('judges the content of a bump before any of its code runs here', () => {
    const verdict = text.indexOf('node scripts/bump-merge.mjs verdict --pr <n>')
    expect(verdict).toBeGreaterThan(0)
    expect(text.indexOf('node scripts/bump-reread.mjs prepare <pr>')).toBeGreaterThan(verdict)
  })

  it('starts one merge at a time and leaves what nothing approves to waldo', () => {
    expect(flat).toContain('One PR at a time')
    expect(flat).toContain('action_required')
    expect(flat).toContain('Nothing is retried')
    expect(flat).toContain('.dozer-watch/autopilot.md')
  })

  it('the GitHub watch lists the autopilot PRs without a verdict', () => {
    const watch = read('.claude/skills/github-watch/SKILL.md').replace(/\s+/g, ' ')
    expect(watch).toContain('**Autopilot PRs**')
    expect(watch).toContain('.dozer-watch/autopilot.md')
    expect(watch).toContain('pr-<n> <link>: autopilot')
    expect(watch).toContain('no item session and no verdict')
  })
})
