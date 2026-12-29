import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { NEO_LINE } from '../scripts/lib/fixMerge.mjs'

// Slice 251c (rules 7, 11, 12 and 13, decisions 2722-2744): the skill Neo's sessions follow from a proven bug to the merge, and the texts
// that tell people about it. These tests pin the commands the skill may use and the sentences the safety rules rest on.
const ROOT = resolve(__dirname, '..')
const read = (path: string): string => (existsSync(resolve(ROOT, path)) ? readFileSync(resolve(ROOT, path), 'utf8').replace(/\r\n/g, '\n') : '')
const flatten = (text: string): string => text.replace(/\s+/g, ' ')

const skill = read('.claude/skills/issue-fix/SKILL.md')
const flat = flatten(skill)

/** The numbered parts of the skill, by their number. */
const part = (n: number): string => {
  const from = flat.indexOf(`## ${n}. `)
  const to = flat.indexOf(`## ${n + 1}. `)
  return from === -1 ? '' : flat.slice(from, to === -1 ? undefined : to)
}

describe('the issue-fix skill', () => {
  it('has the frontmatter of rule 7', () => {
    const frontmatter = /^---\n([\s\S]*?)\n---/.exec(skill)?.[1]?.split('\n')
    expect(frontmatter).toEqual([
      'name: issue-fix',
      'description: Neo\'s way from a proven bug of a waldo.Dozer issue to a merged fix - a small fix PR on fix/<issue>-<slug>, an independent review, the mark and the fix merge workflow. Use for "fix issue NN", "land the fix PR", or when an issue is proven to be a small bug.'
    ])
  })

  it('has the twelve parts of rule 7 in order', () => {
    expect([...skill.matchAll(/^## (\d+)\. /gm)].map((m) => Number(m[1]))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  })

  it("holds Neo's line and asks for it on everything Neo posts", () => {
    expect(skill).toContain(NEO_LINE)
    expect(flat).toContain(`Everything Neo posts (comment, review, PR body) ends with the line \`${NEO_LINE}\``)
  })

  it('holds the literal commands of rule 7', () => {
    const commands: [number, string][] = [
      [6, 'node scripts/fix-merge.mjs mark <pr> <sha> --verdict <verdict>'],
      [7, 'git fetch origin'],
      [8, 'gh workflow run fix-merge.yml -f pr=<n>'],
      [8, 'gh pr view <n> --json state,mergedBy,comments'],
      [10, 'node scripts/fix-merge.mjs verdict --pr <n>'],
      [12, 'gh issue list --state all --label "waits: pr" --json number,state,closedByPullRequestsReferences'],
      [12, 'gh release view --json tagName,isPrerelease'],
      [12, 'git merge-base --is-ancestor <commit> <tag>']
    ]
    for (const [n, command] of commands) expect(part(n), command).toContain(`\`${command}\``)
    expect(part(7)).toContain('merge `refs/remotes/origin/main` into the branch (never a rebase, never force)')
  })

  it('says before the first edit what stops a second fixer (decision 2739)', () => {
    expect(part(1)).toContain('No open PR closes the issue')
    expect(part(1)).toContain('`fix/watch-issue-<n>` does not exist on origin')
    expect(part(1)).toContain('The issue has no `waits: owner`')
    expect(part(1)).toContain('After the PR is open, the issue gets the label `waits: pr`')
  })

  it('keeps the writer apart from the triage and the text of outsiders away from it (decision 2261)', () => {
    expect(part(2)).toContain('A subagent that did not triage the issue')
    expect(part(2)).toContain("For an outsider's issue his text stays out too: only the reproduction goes in.")
    expect(part(2)).toContain("comments only of people with write access")
    expect(part(2)).toContain('Comments of outsiders do not stop the fix and are named in the report')
  })

  it('names the branch, title and body that the gate takes', () => {
    expect(part(3)).toContain('`fix/<n>-<slug>`')
    expect(part(3)).toContain('`Fix #<n>: <what>`')
    expect(part(3)).toContain('`Fixes #<n>` is the first line')
    expect(part(3)).toContain('one line under `## Unreleased` in `CHANGELOG.md`')
    expect(part(3)).toContain('`Nothing visible to the user.`')
    expect(part(3)).toContain('a new try needs a new slug')
  })

  it('reviews and marks only our own commits', () => {
    expect(part(4)).toContain('Neo reviews and marks only a commit that it pushed itself, by its own record of the push.')
    expect(part(4)).toContain('no checkout, no run, `waits: owner` on the issue')
  })

  it('has an independent review of at most 3 rounds, each a comment on the PR', () => {
    expect(part(5)).toContain('`dozer-reviewer`')
    expect(part(5)).toContain('at most 3 rounds, over all sessions')
    expect(part(5)).toContain('`Review round <k> of <sha7>: <verdict>`')
    expect(part(5)).toContain('takes the fix out, runs the test and puts it back')
    expect(part(6)).toContain("with the reviewer's verdict only")
    expect(part(6)).toContain("never the writer's own")
  })

  it('starts the workflow once more after a cancelled run, never a third time', () => {
    expect(part(8)).toContain('When the checks are done and no `fix-merge.yml` run is unfinished')
    expect(part(8)).toContain('start it once more, and after a second time report it')
  })

  it('looks at CI of main after a merge and closes the issue', () => {
    expect(part(9)).toContain('a `cancelled` one was replaced by a newer push')
    expect(part(9)).toContain('At most 60 minutes. Red: tell waldo at once, start no other fix.')
    expect(part(9)).toContain('close it if not')
    expect(part(9)).toContain('`waits: pr` becomes `waits: release`')
    // Neo's `neo-*` worktrees keep decision 2673 (2745): a plain remove, which git refuses when work could be lost.
    expect(part(9)).toContain('`git worktree remove ../waldo.Dozer-wt/neo-<n>-<slug>` (decision 2673, never with `--force`)')
    expect(part(9)).toContain('`git branch -D fix/<n>-<slug>`')
  })

  it('takes no brake off by itself after a refusal', () => {
    expect(part(10)).toContain('at most one per run of Neo')
    expect(part(10)).toContain('the reasons of now, not those of the comment')
    expect(part(10)).toContain('the `failed` marker')
    expect(part(10)).toContain('`waldo merges this one` or `he merges this one`')
    expect(part(10)).toContain('Neo never takes `waits: owner` off before waldo answered.')
    expect(part(10)).toContain('It never marks a draft ready and never dismisses a review')
  })

  it('does nothing more after a dry run, and never changes the mode', () => {
    expect(part(11)).toContain('`dry run: every gate holds, waldo merges`')
    expect(part(11)).toContain('no new start, no `waits: owner` (that is a brake), no merge')
    expect(part(11)).toContain('Neo never changes `FIX_MERGE`, and never merges a PR that changes `HIGHEST_MODE`.')
  })

  it('tells the reporter the version at the start of a session (decision 2738)', () => {
    expect(part(12)).toContain('At the start of every session')
    expect(part(12)).toContain('`In version <X.Y.Z>.`')
    expect(part(12)).toContain("with Neo's line")
  })

  it('holds no command that approves, merges, readies or changes a setting', () => {
    expect(skill).not.toBe('')
    for (const banned of ['--admin', '--auto', 'gh pr merge', 'gh pr review', 'gh pr ready', '/dismissals', 'gh variable']) expect(skill).not.toContain(banned)
  })
})

describe('the release skill (rule 11, decision 2738)', () => {
  const release = read('.claude/skills/dozer-release/SKILL.md')

  it('stops while a pull request or an issue is open, before anything else (decision 2754)', () => {
    const preconditions = release.slice(release.indexOf('## 1. Preconditions'), release.indexOf('## 2. Version'))
    const point = preconditions.indexOf('- No pull request and no issue is open, a draft included (decision 2754): `node scripts/operator-release.mjs open-work` exits 0.')
    expect(point).toBeGreaterThan(0)
    expect(point).toBeLessThan(preconditions.indexOf('- `npm test'))
    expect(preconditions).toContain('Never close, merge or change one to make a release possible.')
  })

  it('lists the fixes that landed without waldo among the preconditions, after decision 1999 and before the version', () => {
    const preconditions = release.slice(release.indexOf('## 1. Preconditions'), release.indexOf('## 2. Version'))
    const point = preconditions.indexOf('- Fixes that landed without waldo since the last tag (decision 2738). `<seconds>` is what the first command prints:')
    expect(point).toBeGreaterThan(preconditions.indexOf('(decision 1999)'))
    expect(preconditions.indexOf('- Latest CI on `main` green')).toBeGreaterThan(point)
    expect(preconditions).toContain(
      [
        '  ```',
        "  git log -1 --format=%ct \"$(git describe --tags --abbrev=0 --match 'v[0-9]*')\"",
        '  gh pr list -R waldo1001/waldo.Dozer --state merged --limit 1000 --json number,title,url,headRefName,mergedAt,mergedBy --jq \'.[] | select(.mergedBy.login=="app/dozer-for-waldo-dozer" and (.headRefName|startswith("fix/")) and (.mergedAt|fromdateiso8601) > <seconds>) | "#\\(.number) \\(.title) \\(.url)"\'',
        '  ```'
      ].join('\n')
    )
    expect(preconditions).toContain('No line: go on. Otherwise show the lines to waldo as "landed without you", and go on only after his word.')
    expect(preconditions).toContain('landed without you')
    expect(preconditions).toContain("--match 'v[0-9]*'")
  })
})

describe('the texts about who lands without waldo (rules 12 and 13)', () => {
  it('CLAUDE.md names the fix merge and that it starts as dry', () => {
    const claude = read('CLAUDE.md')
    expect(claude).toContain("HIGHEST_MODE there starts as 'dry'")
    expect(flatten(claude)).toContain(
      "Neo's fix PRs (slice 251, decisions 2722-2744): the skill issue-fix takes a proven bug from an issue to a PR on fix/<issue>-<slug>. .github/workflows/fix-merge.yml merges it with the Dozer App only when every gate of scripts/lib/fixMerge.mjs holds on the exact head; everything else waits for waldo. HIGHEST_MODE there starts as 'dry' (judge, never merge): only waldo merges a PR that widens it, himself, and only he changes the variable FIX_MERGE."
    )
  })

  it('CONTRIBUTING.md says who answers, before the licence, and which changes land without waldo', () => {
    const contributing = read('CONTRIBUTING.md')
    const section = [
      '## Who answers',
      '',
      "waldo's AI agent, Neo, reads new issues and pull requests first. It answers, sets labels, closes issues and opens pull requests that fix reported",
      'bugs. It posts from waldo\'s account, and everything it posts ends with the line "Generated by waldo\'s AI agent (Neo)." If you think it got',
      'something wrong, say so in the same issue or pull request. waldo has the last word.',
      '',
      '## Licence'
    ].join('\n')
    expect(contributing).toContain(section)
    expect(contributing).toContain(
      "- A change lands on main only with waldo's approval, and nobody merges their own pull request. Two kinds land without him, when all their\n  automatic checks pass: version updates of the agent SDKs, and small fixes of reported bugs by waldo's agent.\n"
    )
    expect(contributing).not.toContain('Every change to main needs waldo')
  })

  it('CODEOWNERS says the same and still names waldo for every file', () => {
    expect(read('.github/CODEOWNERS')).toBe(
      "# A change to main needs waldo's approval (decision 2030). Two kinds land without it through a workflow with gates: a bump (decision 2600) and a\n# small fix of waldo's agent (decision 2722). His own PRs bypass the ruleset as admin.\n* @waldo1001\n"
    )
  })
})
