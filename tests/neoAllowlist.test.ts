import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Decision 2673: the operator's sessions list, add and remove their own worktrees (`../waldo.Dozer-wt/neo-<x>`) without a card. A `*` in a
// Bash rule matches any text, spaces and slashes included (code.claude.com/docs/en/permissions, "Wildcard patterns"), and a rule under
// `ask` wins over one under `allow`.
const permissions: { allow: string[]; ask?: string[] } = JSON.parse(readFileSync(resolve(__dirname, '../.claude/settings.json'), 'utf8')).permissions
const WT = '../waldo.Dozer-wt'

/** Claude Code's own matching: `*` is any text; a trailing ` *` that is the only wildcard also matches the bare command. */
function matches(rule: string, command: string): boolean {
  const pattern = /^Bash\((.*)\)$/.exec(rule)?.[1]
  if (pattern === undefined) return false
  if (pattern.endsWith(' *') && pattern.indexOf('*') === pattern.length - 1 && command === pattern.slice(0, -2)) return true
  const source = pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[\\s\\S]*')
  return new RegExp(`^${source}$`).test(command)
}
const runsWithoutCard = (command: string): boolean => permissions.allow.some((r) => matches(r, command)) && !(permissions.ask ?? []).some((r) => matches(r, command))

describe('the allow rules for the operator\'s own worktrees (decision 2673)', () => {
  it('has exactly these ask rules', () => {
    expect(permissions.ask).toEqual([`Bash(git worktree remove ${WT}/neo-*/*)`, `Bash(git worktree remove ${WT}/neo-* *)`])
  })

  it.each([`ls ${WT}`, `ls ${WT}/`, `git worktree add -b spec/x ${WT}/neo-x origin/main`, `git worktree remove ${WT}/neo-x`])('runs without a card: %s', (command) => {
    expect(runsWithoutCard(command)).toBe(true)
  })

  it.each([
    `git worktree remove ${WT}/loop-239a`,
    `git worktree remove ${WT}/neo-x/../loop-239a`,
    `git worktree remove ${WT}/neo-x --force`,
    `git worktree remove --force ${WT}/neo-x`,
    'git worktree remove .',
    `git worktree add -b feat/x ${WT}/neo-x origin/main`,
    `git worktree add -B main ${WT}/neo-x origin/main`,
    `git worktree add -b spec/x ${WT}/loop-x origin/main`
  ])('keeps its card: %s', (command) => {
    expect(runsWithoutCard(command)).toBe(false)
  })

  // A `*` before the git subcommand would let every one of these through, so no such rule exists.
  it.each([
    `git -C ${WT}/neo-x push origin HEAD:main`,
    `git -C ${WT}/neo-x push origin HEAD:main --push-option status`,
    `git -C ${WT}/neo-x -c core.fsmonitor=/tmp/x status`,
    `git -C ${WT}/neo-x merge origin/main -m commit`,
    'git push origin main',
    'gh pr merge 1',
    'gh pr create --title x'
  ])('no rule covers a push, a merge or a program named with -c: %s', (command) => {
    expect(runsWithoutCard(command)).toBe(false)
  })

  it('no Bash rule of git, gh, npm, npx or node has its first * before the subcommand', () => {
    for (const rule of permissions.allow.filter((r) => /^Bash\((git|gh|npm|npx|node) /.test(r) && r.includes('*'))) {
      expect(rule.slice(0, rule.indexOf('*')), rule).toMatch(/^Bash\((git|gh|npm|npx|node) [\w./-]+ /)
      expect(rule, rule).not.toMatch(/^Bash\(git -/)
    }
  })
})
