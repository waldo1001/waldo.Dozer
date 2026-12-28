import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 132b: the workflow text (dev-loop, dozer-slice, dozer-coder) claims first and lands through a pull request.
// These pin the sentences the claim flow rests on, so a later edit cannot quietly bring back a push to main.
const read = (p: string): string => readFileSync(resolve(__dirname, '..', p), 'utf8')
const devLoop = read('.claude/skills/dev-loop/SKILL.md')
const slice = read('.claude/skills/dozer-slice/SKILL.md')
const coder = read('.claude/agents/dozer-coder.md')
const status = read('docs/slices/STATUS.md')
const files = { 'dev-loop': devLoop, 'dozer-slice': slice, 'dozer-coder': coder }

describe('claim first, review before the PR (slice 132b)', () => {
  it('T15: dev-loop claims before it creates the worktree', () => {
    const claim = devLoop.indexOf('slice-queue.mjs claim <id> --branch feat/loop-<id>')
    const worktree = devLoop.indexOf('create the worktree `../waldo.Dozer-wt/loop-<id>`')
    expect(claim).toBeGreaterThan(-1)
    expect(worktree).toBeGreaterThan(-1)
    expect(claim).toBeLessThan(worktree)
  })

  it('T16: parking releases on slice-claims; no row that exists only on a branch', () => {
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

  it('T18: dozer-slice always claims', () => {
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
      'Rows here change only through pull requests. Claims and blocked notes live in claims.md on the branch slice-claims, written with node scripts/slice-queue.mjs claim, release and unblock. States: todo, in progress (since YYYY-MM-DD, user@host, branch b), done (commit), blocked (why). A claim older than 2 days is free.'
    )
  })

  it('FIX1 M1: after claim exit 0 the branch comes from origin/main; a STATUS conflict keeps one done line', () => {
    expect(slice).toContain('After exit `0`, `git fetch origin` and create (or rebase) your branch from `origin/main`. The command')
    expect(slice).toContain('A conflict on your own STATUS row resolves to your `done` line alone, never two rows')
  })

  it('FIX1 M2: gh cleanup hints after the merge are not run; worktree-done.mjs removes the worktree (decision 2745)', () => {
    for (const [name, text] of Object.entries(files)) {
      expect(text, name).toMatch(/hint[\s\S]{0,120}(not (to be )?run|do not run)/)
      expect(text, name).toContain('node scripts/worktree-done.mjs')
      expect(text, name).not.toContain('worktree stays for waldo')
    }
  })

  it('FIX1 L1: a pending or missing CI entry is polled again, only fail or cancel fails', () => {
    for (const [name, text] of Object.entries(files)) {
      expect(text, name).toMatch(/pending[\s\S]{0,160}(poll|wait)/)
      expect(text, name).toMatch(/only[\s\S]{0,30}`fail`[\s\S]{0,10}`cancel`/i)
    }
  })

  it('FIX1 L2: the dozer-slice description lands through a PR; the coder notes the by-hand branch name', () => {
    const description = /^description: (.*)$/m.exec(slice)?.[1] ?? ''
    expect(description).toContain('land through a PR')
    expect(description).not.toContain('commit on main')
    expect(coder).toContain('By hand (not started by the loop) use your own')
  })

  it('FIX1 L3: release exit 3 has two stdout forms', () => {
    expect(slice).toContain('`claimed by <who>`')
    expect(slice).toContain('`not claimed <id>: <cell>`')
  })
})
