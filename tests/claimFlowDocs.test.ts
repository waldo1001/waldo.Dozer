import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 132b: the workflow text (dev-loop, claunes-slice, claunes-coder) claims first and lands through a pull request.
// These pin the sentences the claim flow rests on, so a later edit cannot quietly bring back a push to main.
const read = (p: string): string => readFileSync(resolve(__dirname, '..', p), 'utf8')
const devLoop = read('.claude/skills/dev-loop/SKILL.md')
const slice = read('.claude/skills/claunes-slice/SKILL.md')
const coder = read('.claude/agents/claunes-coder.md')
const status = read('docs/slices/STATUS.md')
const files = { 'dev-loop': devLoop, 'claunes-slice': slice, 'claunes-coder': coder }

describe('claim first, review before the PR (slice 132b)', () => {
  it('T15: dev-loop claims before it creates the worktree', () => {
    const claim = devLoop.indexOf('slice-queue.mjs claim <id> --branch feat/loop-<id>')
    const worktree = devLoop.indexOf('create the worktree `../waldo.Claunes.Agents-wt/loop-<id>`')
    expect(claim).toBeGreaterThan(-1)
    expect(worktree).toBeGreaterThan(-1)
    expect(claim).toBeLessThan(worktree)
  })

  it('T16: parking releases on main; no row that exists only on a branch', () => {
    expect(devLoop).toContain('release <id> --blocked')
    expect(devLoop).not.toContain('exists only on its own branch')
  })

  it('T17: every route lands through a PR gated on the CI workflow, never a push to main', () => {
    for (const [name, text] of Object.entries(files)) {
      expect(text, name).toContain('gh pr merge')
      expect(text, name).toContain('--rebase --delete-branch')
      expect(text, name).toMatch(/workflow[\s\S]{0,200}`CI`|`CI`[\s\S]{0,200}workflow/)
      expect(text, name).toContain('bucket')
      expect(text, name).not.toContain('git push origin HEAD:main')
    }
  })

  it('T18: claunes-slice always claims', () => {
    expect(slice).not.toContain('If you picked it yourself')
    expect(slice).toContain('slice-queue.mjs claim')
  })

  it('T19: the coder never sets a review row', () => {
    expect(coder).not.toContain('review (branch')
  })

  it('T20: --force-with-lease only on the own branch, never on main', () => {
    let seen = 0
    for (const [name, text] of Object.entries(files)) {
      for (const line of text.split('\n').filter((l) => l.includes('--force-with-lease'))) {
        seen++
        expect(line, name).toMatch(/feat\/loop-<id>|own branch/)
        expect(line, name).not.toMatch(/\bmain\b/)
      }
    }
    expect(seen).toBeGreaterThan(0)
  })

  it('T21: STATUS.md line 3 is the claim-format header', () => {
    expect(status.split('\n')[2]).toBe(
      'Update your own row only, with node scripts/slice-queue.mjs claim and release. States: todo, in progress (since YYYY-MM-DD, user@host, branch b), done (commit), blocked (why). A claim older than 2 days is free.'
    )
  })
})
