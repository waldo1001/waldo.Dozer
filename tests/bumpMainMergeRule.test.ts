import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { conflictCandidates, emptyState, lockNpmRefusal, type WatchState } from '../scripts/lib/githubWatch.mjs'

// Slice 235 (decisions 2683-2686): nothing merges main into a Claude bump by itself, the autopilot reports a conflicting one without a re-read,
// and the watch rebuilds package-lock.json only with npm 11 or newer. Pure: the two rules and the sentences of the three skills, on every platform.

const HEAD = 'a'.repeat(40)
const OTHER = 'b'.repeat(40)
const MAIN = 'd'.repeat(40)
const everyone = () => true

const row = (over: Record<string, unknown> = {}) => ({
  number: 5,
  author: { login: 'app/github-actions' },
  baseRefName: 'main',
  isDraft: false,
  isCrossRepository: false,
  headRefName: 'agents/claude-0.3.400',
  headRefOid: HEAD,
  mergeStateStatus: 'DIRTY',
  ...over
})

const candidates = (over: Record<string, unknown>, state: WatchState = emptyState()) => conflictCandidates([row(over)] as never, state, everyone, MAIN)

describe('conflictCandidates and a Claude bump (rule 1, decision 2683)', () => {
  it('passes a conflicting Claude bump of the bump bot over, ready or draft: no candidate and no skipped entry', () => {
    expect(candidates({ isDraft: false })).toEqual({ candidates: [], skipped: [] })
    expect(candidates({ isDraft: true })).toEqual({ candidates: [], skipped: [] })
  })

  it('still takes a Codex bump of the bump bot, and a branch of that name by another author', () => {
    expect(candidates({ headRefName: 'agents/codex-0.181.0' })).toEqual({ candidates: [5], skipped: [] })
    expect(candidates({ author: { login: 'PunkyGP' } })).toEqual({ candidates: [5], skipped: [] })
  })

  it('has no skipped entry for a Claude bump the watch once merged main into, at the same head and main', () => {
    const state: WatchState = { ...emptyState(), items: { 'pr-5': { mainMerge: { from: OTHER, to: HEAD, main: MAIN } } } }
    expect(candidates({}, state)).toEqual({ candidates: [], skipped: [] })
  })
})

describe('lockNpmRefusal (rule 2, decision 2685)', () => {
  const why = (found: string) => `npm 11 or newer is needed to rebuild package-lock.json (found ${found}; install Node 24)`

  it('refuses npm 10 with the version it found, takes 11 and newer, and says so when there is no version', () => {
    expect(lockNpmRefusal('10.9.9\n')).toBe(why('10.9.9'))
    expect(lockNpmRefusal('11.0.0')).toBeNull()
    expect(lockNpmRefusal('24.1.0')).toBeNull()
    expect(lockNpmRefusal('')).toBe(why('no version'))
  })
})

describe('the skills (rules 5 to 10)', () => {
  const flat = (path: string): string => readFileSync(resolve(__dirname, '..', path), 'utf8').replace(/\s+/g, ' ')
  const autopilot = flat('.claude/skills/bump-autopilot/SKILL.md')
  const between = (from: string, to: string): string => autopilot.slice(autopilot.indexOf(from), autopilot.indexOf(to))

  it('the autopilot reports a conflicting Claude bump before the content gate and the re-read (3a)', () => {
    const part = between('### 3a.', '### 3b.')
    const reason = part.indexOf('`conflicts with main: merge main into it, or wait for the PR of the next SDK version`')
    expect(reason).toBeGreaterThan(part.indexOf('Skip to 3b when'))
    expect(part.indexOf('node scripts/bump-merge.mjs verdict --pr <n>')).toBeGreaterThan(reason)
    expect(part).toContain('Then `gh pr view <n> --json mergeable`. `UNKNOWN`: ask again after a minute, at most 5 times, then go on. `CONFLICTING`: the PR is `waiting`')
    expect(part).toContain('Nothing merges `main` into a Claude bump by itself.')
  })

  it('3b says who merges main into a conflicting bump, and the hard rules forbid the skill to', () => {
    const part = between('### 3b.', '### 3c.')
    expect(part).toContain('`gh pr view <n> --json headRefOid,mergeable,isDraft`')
    expect(part).toContain(
      '`mergeable` `CONFLICTING`: start no merge, the PR is `waiting`. A Claude PR has the reason of 3a. A Codex or Copilot PR gets `main` from the GitHub watch, unless it is a draft: then the reason is `conflicts with main and is a draft: merge main into it, or wait for the PR of the next version`.'
    )
    expect(autopilot).not.toContain('`waiting` (the GitHub watch merges `main` into it)')
    const hard = between('## Hard rules', '## 1. Start')
    const rule = hard.indexOf('- Never merge `main` into an `agents/` branch. The GitHub watch does that for a conflicting Codex or Copilot bump, only a person for a Claude bump.')
    expect(rule).toBeGreaterThan(hard.indexOf('- Never merge, approve, tag'))
    expect(hard).toContain('the status that `mark` or `remark` posts')
    expect(between('## 5. Report', '## Setting the schedule up')).toContain('PRs waiting, each with its link and why;')
  })

  it('reads mergeable again after the wait, so a bump that conflicts by then gets no re-read (review round 1)', () => {
    const part = between('### 3a.', '### 3b.')
    const verdict = 'node scripts/bump-merge.mjs verdict --pr <n>'
    const second = part.indexOf(verdict, part.indexOf(verdict) + 1)
    const sentence = part.indexOf('Read `mergeable` again too: `CONFLICTING` is `waiting` with the reason above, and no re-read runs.')
    expect(second).toBeGreaterThan(part.indexOf(verdict))
    expect(sentence).toBeGreaterThan(second)
    expect(part.indexOf('node scripts/bump-reread.mjs prepare <pr>')).toBeGreaterThan(sentence)
  })

  it('the watch keeps the conflict question of an autopilot PR (slice 235 review round 1, decisions 2487, 2714)', () => {
    const line = readFileSync(resolve(__dirname, '../.claude/skills/github-watch/SKILL.md'), 'utf8').split('\n').find((l) => l.includes('**Autopilot PRs**')) ?? ''
    expect(line).toContain(
      '`node scripts/github-watch.mjs ledger needs pr-<n> --clear`, unless its need (`node scripts/github-watch.mjs ledger get pr-<n>`) is a conflict question of step 1: that one stays, `conflicts` clears it itself (decisions 2487, 2714)'
    )
  })

  it('the watch skill and step 7 of the re-read say that only a person merges main into a Claude bump', () => {
    expect(flat('.claude/skills/github-watch/SKILL.md')).toContain("(the bump bot's Codex and Copilot PRs too, never a Claude bump)")
    const step = flat('.claude/skills/bump-reread/SKILL.md').split('## 7. Main moved')[1] ?? ''
    expect(step).toContain('(a person merged main into the bump after the re-read; nothing else does)')
    expect(step).toContain('the full re-read from step 1 (on a branch that already holds one, `prepare` stops with exit 3 and the PR waits for waldo).')
  })
})
