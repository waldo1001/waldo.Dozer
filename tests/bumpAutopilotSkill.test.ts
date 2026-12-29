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

// Slice 237, rule 5: the one push of the skill, and the git commands of 3c. Beside `git fetch` and `git ls-remote` there is no other.
const PIN_PUSH = 'git -C <wt> -c core.hooksPath=/dev/null push --force-with-lease=refs/heads/<branch>:<sha> origin HEAD:refs/heads/<branch>'
const PIN_GIT = [
  'git worktree add --track -b pin-<to>-<sha7> <wt> origin/<branch>',
  'git -C <wt> rev-parse HEAD',
  'git -C <wt> add docs/codex-protocol',
  'git -C <wt> status --porcelain',
  'git -C <wt> commit -m "Codex protocol pin <to>"',
  PIN_PUSH
]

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
      /^node (scripts\/(github-watch\.mjs ci release pr-<n>|bump-merge\.mjs verdict --pr <n>|operator-release\.mjs check|bump-reread\.mjs (prepare <pr>|check-push|mark))|<wt>\/scripts\/codex-protocol\.mjs pin$)/
    const helpers = starting('node')
    expect(helpers).toContain('node scripts/github-watch.mjs ci release pr-<n>')
    expect(helpers).toContain('node <wt>/scripts/codex-protocol.mjs pin')
    for (const c of helpers) expect(c).toMatch(allowed)
    // The only install: of the bump branch's worktree (the other `npm ci` is the sentence that forbids it before the content gate).
    expect(starting('npm').filter((c) => c !== 'npm ci')).toEqual(['npm ci --prefix <wt>'])
    expect(flat).not.toMatch(/github-watch\.mjs (?!ci release)/)
  })

  it('never holds gh pr merge, --admin or --auto, and pushes only the pin commit, with a lease', () => {
    expect(text).not.toContain('gh pr merge')
    expect(text).not.toContain('--admin')
    expect(text).not.toContain('--auto')
    expect(starting('git').filter((c) => !/^git (fetch|ls-remote) /.test(c))).toEqual(PIN_GIT)
    expect(text.split('\n').filter((l) => /\bgit\b.*\bpush\b/.test(l)).map((l) => l.trim())).toEqual([PIN_PUSH])
    expect(text).not.toMatch(/--force(?!-with-lease)/)
    expect(flat).toContain('Never merge, approve, tag, rerun, close or comment, and never dispatch any other workflow')
  })

  it('takes the re-read from slice 226 with its reviewer on Opus', () => {
    expect(flat).toContain('.claude/skills/bump-reread/SKILL.md')
    expect(flat).toContain('dozer-reviewer')
    expect(flat).toContain('Opus')
  })

  it('judges the content of a bump before any of its code runs here', () => {
    const verdict = text.indexOf('node scripts/bump-merge.mjs verdict --pr <n>', text.indexOf('### 3a.'))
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

  /** The text from one heading to the next, on one line. */
  const between = (from: string, to: string): string => flat.slice(flat.indexOf(from), flat.indexOf(to))

  it('runs the re-read only on the commit the content gate passed, judged again after the wait', () => {
    const reread = between('### 3a.', '### 3b.')
    expect(reread.match(/node scripts\/bump-merge\.mjs verdict --pr <n>/g)).toHaveLength(2)
    expect(reread).toContain('Keep its `sha`')
    expect(reread).toContain('the same `sha`')
    expect(reread).toContain('`head` in `versions.json` equals that `sha`')
    expect(reread).toContain('No `npm ci` and no probe runs here on a commit the content gate has not passed')
  })

  it('the watch takes a PR as the autopilot\'s only with the autopilot\'s own filter', () => {
    const watch = read('.claude/skills/github-watch/SKILL.md').split('\n').find((l) => l.includes('**Autopilot PRs**')) ?? ''
    expect(watch).toContain('`bump: true`')
    expect(watch).toContain('^agents/(claude|codex|copilot)-')
    expect(watch).toContain('isCrossRepository')
    expect(watch).toContain('keeps its need')
    expect(text).toContain('test("^agents/(claude|codex|copilot)-")')
  })

  it('follows the release run it started, not an older one', () => {
    const release = between('## 4. Release', '## 5. Report')
    const keep = release.indexOf('Keep the highest id')
    expect(keep).toBeGreaterThan(0)
    expect(release.indexOf('gh workflow run operator-release.yml')).toBeGreaterThan(keep)
    expect(release).toContain('a higher id')
  })

  it('pins only the Codex diff waldo approved, the one exception to a refused head', () => {
    expect(between('## 1. Start', '## 2.')).toContain('The one exception is the Codex PR of 3c.')
    expect(between('## 2.', '## 3.')).toContain('a Codex PR whose head holds the pin')
    const pin = between('### 3c.', '## 4. Release')
    expect(pin).toContain('exactly one reason, `bump-codex-protocol not green on <sha>`')
    expect(pin).toContain('gh pr view <n> --json headRefOid,reviews')
    expect(pin).toContain('the newest review of `waldo1001` that is not `COMMENTED` or `PENDING` is `APPROVED` with `commit.oid` equal to that `<sha>`')
    expect(pin).toContain('`rev-parse` must print `<sha>`')
    expect(pin).toContain('A Codex PR that waldo did not approve stays `left`')
    expect(between('## Hard rules', '## 1. Start')).toContain('the one commit of 3c on a Codex bump branch, only in `docs/codex-protocol/`, after waldo\'s approval (decision 2656)')
  })

  it('stops before npm ci when the worktree is not on the judged commit (decision 2637)', () => {
    const pin = between('### 3c.', '## 4. Release')
    const head = pin.indexOf('git -C <wt> rev-parse HEAD')
    const stop = pin.indexOf('`rev-parse` must print `<sha>`; if not, the PR is `left` and this step stops here, with no `npm ci`, no pin and no push')
    expect(head).toBeGreaterThan(0)
    expect(stop).toBeGreaterThan(head)
    expect(pin.indexOf('npm ci --prefix <wt>')).toBeGreaterThan(stop)
  })

  it('tells waldo that he need not approve again after the pin push', () => {
    expect(between('### 3c.', '## 4. Release')).toContain(
      'After the pin push the report tells waldo that his approval now shows as dismissed, that this is expected, and that he need not approve again (an approval of the pin commit counts too).'
    )
  })

  // Slice 244 (decision 2689).
  it('names the branch and the worktree of a pin after the judged commit, and leaves a second attempt on it to waldo', () => {
    const pin = between('### 3c.', '## 4. Release')
    expect(pin).toContain('`<sha7>` is the first 7 characters of `<sha>`')
    expect(pin).toContain('`<wt>` is `../waldo.Dozer-wt/pin-<to>-<sha7>` and the branch `pin-<to>-<sha7>`')
    expect(pin).toContain('When that command fails because the branch or the folder exists, an earlier run stopped on this same commit: `left`, with that reason.')
  })

  // Slice 244 (decision 2690), amended by slice 249 (decision 2717).
  it('sends a refused head without a reason left to the merge again, from step 1', () => {
    const start = between('## 1. Start', '## 2.')
    expect(start).toContain(
      '- Only `<!-- dozer-bump-merge <sha> -->`: that head was refused before. Ask what holds now: `node scripts/bump-merge.mjs verdict --pr <n>` (it only reads).'
    )
    expect(start).toContain('- `ok` true: nothing refuses that head any more. The PR goes to 3b in its turn, without 3a and 3c (decision 2717).')
    expect(between('## Hard rules', '## 1. Start')).toContain(
      '- Nothing is retried in the same run: a workflow run that failed, a refused gate or a stop leaves the matter to waldo, with the reason in the report. A later run takes a refused PR up again only as step 1 says.'
    )
  })

  // Slice 247 (decision 2707).
  it('makes no exception to a refused head that has a failed comment', () => {
    expect(between('## 1. Start', '## 2.')).toContain(
      '- `<!-- dozer-bump-merge <sha> failed -->`: the verdict run of that head did not finish. It counts as handled, also when that head was refused too: that `sha` is not dispatched again, the PR is `left` to waldo, and the report says that the run failed, with its link from the comment. Start nothing for it, also not 3c (decision 2707).'
    )
  })

  // Slice 247 (decision 2705).
  it('reports the reasons of now when the comment on a refused head was there before the run', () => {
    expect(between('### 3b.', '### 3c.')).toContain(
      "still open with the workflow's comment: `left`, with the reasons of the comment. When that comment was there before this run (step 1 sent the PR here), the workflow writes no second one: `left` with the `reasons` that `node scripts/bump-merge.mjs verdict --pr <n>` gives now and the run url. When it gives `ok` true, the merge itself failed: `left` with `the merge run failed` and the run url, and start no further merge in this run."
    )
  })

  // Slice 247, review round 1 (decision 2707).
  it('takes 3c only for a head without a failed comment of the workflow', () => {
    const pin = between('### 3c.', '## 4. Release')
    const conditions = pin.slice(pin.indexOf('when all of this holds:'), pin.indexOf('Then, `<to>`'))
    expect(conditions).toContain('; - the head has no `failed` comment of the workflow (step 1, decision 2707).')
  })

  // Slice 249 (decisions 2716, 2717).
  it('asks what holds now for a refused head, and nothing for one with a failed comment', () => {
    const start = between('## 1. Start', '## 2.')
    expect(start).toContain('- `ok` false: `left`, with the `reasons` it gives now, not those of the comment (decision 2716). The one exception is the Codex PR of 3c.')
    expect(start).toContain('The PR goes to 3b in its turn, without 3a and 3c')
    expect(start).toContain('- exit 1 or 2: `left`, with the reasons of the comment and `could not be judged again`.')
    expect(start).toContain('- its `sha` is another one: the head moved, so read the comments again for the new head.')
    const failed = start.slice(start.indexOf('- `<!-- dozer-bump-merge <sha> failed -->`'), start.indexOf('- Only `<!-- dozer-bump-merge <sha> -->`'))
    expect(failed).toContain('also not 3c')
    expect(between('### 3c.', '## 4. Release').trim().endsWith('A Codex PR that waldo did not approve stays `left`.')).toBe(true)
  })

  it('never dispatches again for a head whose verdict run failed', () => {
    const start = between('## 1. Start', '## 2.')
    expect(start).toContain('<!-- dozer-bump-merge <sha> failed -->')
    expect(start).toContain('not dispatched again')
  })

  it('does not release while a pull request or an issue is open (decision 2754)', () => {
    const release = between('## 4. Release', '## 5. Report').replace(/\s+/g, ' ')
    expect(release).toContain('the pull requests and issues that are still open: waldo releases only when none is, a draft included (decision 2754)')
    expect(release).toContain('Never close, merge or change one to make a release possible.')
  })

  // Slice 251c (rule 8): a fix merge is a code push to main too, so no release starts beside one.
  it('waits for an unfinished fix merge before it releases', () => {
    expect(between('## 4. Release', '## 5. Report')).toContain('no `bump-merge.yml`, `fix-merge.yml` or `operator-release.yml` run is unfinished')
  })
})
