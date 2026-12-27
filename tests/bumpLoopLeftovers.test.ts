import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 245 (decisions 2691, 2692): the last check before a merge also looks at the Codex protocol check, and no text sends waldo to
// live probes that no longer exist (slice 242). The files are read as text, so this runs on every platform.
const ROOT = resolve(__dirname, '..')
const read = (path: string): string => readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n')
/** A text on one line, so a phrase that the file wraps still matches. */
const flat = (text: string): string => text.replace(/\s+/g, ' ')

const WATCH = '.claude/skills/github-watch'
const LIVE = /live probes? |live checks?|do the checklist in its body/

describe('the last check before a merge (slice 245, rules 1 and 2)', () => {
  it('step 6 of dozer-coder waits for codex-protocol too and no longer calls the CI wait the only gate', () => {
    const agent = read('.claude/agents/dozer-coder.md')
    const step6 = agent.slice(agent.indexOf('6. **Land**'), agent.indexOf('## Hard rules'))
    expect(step6).toContain('codex-protocol')
    expect(flat(agent)).not.toContain('is the only CI gate')
  })

  it('the ready-to-merge row of dev-loop looks at codex-protocol before it merges', () => {
    const row = read('.claude/skills/dev-loop/SKILL.md').split('\n').find((l) => l.startsWith('| coder `ready to merge')) ?? ''
    const merge = row.indexOf('gh pr merge <n>')
    expect(merge).toBeGreaterThan(-1)
    for (const needle of ['gh pr diff <n> --name-only', 'codex-protocol']) {
      expect(row, needle).toContain(needle)
      expect(row.indexOf(needle), needle).toBeLessThan(merge)
    }
  })
})

describe('no text sends waldo to live probes (slice 245, rules 3 to 7)', () => {
  it('neither the watch skill, the bump workflow nor the runner doc names a live probe, a live check or a checklist in the PR body', () => {
    const watch = readdirSync(resolve(ROOT, WATCH)).map((name) => `${WATCH}/${name}`)
    expect(watch.length).toBeGreaterThan(0)
    for (const path of [...watch, '.github/workflows/agents-bump.yml', 'docs/ci-runner.md']) {
      let text = flat(read(path))
      // The workflow also says what it never does; that sentence stays.
      if (path.endsWith('agents-bump.yml')) text = text.replace('never runs a live probe', '')
      expect(text.match(LIVE)?.[0], path).toBeUndefined()
    }
  })

  it('the READY row of pr-flow.md names why the autopilot left the bump and keeps the merge command', () => {
    const flow = read(`${WATCH}/pr-flow.md`)
    const row = flow.split('\n').find((l) => l.startsWith('| `READY` |')) ?? ''
    expect(row).toContain('read why the autopilot left it: <reason>')
    expect(row).toContain('gh pr merge <n>')
    expect(flow).toContain('the autopilot has not judged it')
  })
})

describe('the runner doc after 2026-12-27 (slice 248, rule 3)', () => {
  it('has the steps after an upgrade of node@22 and says that a conflicting bump needs a person', () => {
    const doc = read('docs/ci-runner.md')
    for (const needle of ['## After an upgrade of node@22', 'launchctl bootstrap gui/$(id -u)', 'unless it conflicts with main']) expect(doc, needle).toContain(needle)
  })
})
