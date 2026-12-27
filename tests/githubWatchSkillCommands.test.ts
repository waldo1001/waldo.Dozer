import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The unattended GitHub watch must never write a command that Claude Code sends to the permission check (slice 185, decisions 2081 and
// 2083): one gh command per Bash call, nothing in front of it, no backslash escape, and every read command matches an allow rule of the
// repo's .claude/settings.json.
const ROOT = resolve(__dirname, '..')
const FILES = ['SKILL.md', 'issue-flow.md', 'pr-flow.md', 'posting.md', 'fix-flow.md']
const skill = (name: string): string => readFileSync(resolve(ROOT, '.claude/skills/github-watch', name), 'utf8')
const allow: string[] = JSON.parse(readFileSync(resolve(ROOT, '.claude/settings.json'), 'utf8')).permissions.allow

/** A text on one line, so a phrase that the file wraps still matches. */
const flat = (text: string): string => text.replace(/\s+/g, ' ')

/** The inline code spans of a markdown text (one line each). */
function spans(text: string): string[] {
  return [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1] ?? '')
}

/** Claude Code's prefix rule: `Bash(<prefix> *)` matches a command that starts with the prefix and a space; `Bash(<text>)` only that text. */
function matchesRule(command: string): boolean {
  return allow
    .filter((r) => r.startsWith('Bash('))
    .map((r) => r.slice(5, -1))
    .some((rule) => (rule.endsWith(' *') ? command === rule.slice(0, -2) || command.startsWith(rule.slice(0, -1)) : command === rule))
}

// The writes of posting.md raise a card on purpose (that is the gate of decision 2015), and the forbidden forms are named only to forbid them.
// `run rerun` is named only to forbid it (decision 2110); `pr comment` and `pr close` are the cards of a superseded PR (decision 2113).
const NOT_READ = new Set(['issue comment', 'issue edit', 'issue close', 'pr review', 'pr create', 'pr merge', 'pr comment', 'pr close', 'run rerun', 'api'])

/** Every `gh <group> <verb>` of the files, with `view|list|diff` alternations spread into one command each. */
function ghReads(text: string): string[] {
  const out: string[] = []
  for (const span of spans(text)) {
    const m = /^gh ([a-z]+)(?: ([a-z|]+))?/.exec(span)
    if (!m) continue
    const group = m[1] ?? ''
    const verbs = m[2]
    if (group === 'search') out.push('gh search x')
    else for (const verb of (verbs ?? '').split('|')) if (!NOT_READ.has(`${group} ${verb}`) && !NOT_READ.has(group)) out.push(`gh ${group} ${verb} x`)
  }
  return out
}

describe('the GitHub watch skill commands', () => {
  it('SKILL.md carries the rule 13 sentence and the rule 14 precondition literally, and has no step 0 that calls trust-check', () => {
    const text = skill('SKILL.md')
    expect(text).toContain(
      'One gh command per Bash call, starting with gh and its group and verb (gh pr view, gh run list, ...): never a cd or another command in front, never a backslash escape; quote arguments with spaces instead. Name workflows by file (--workflow ci-windows.yml) for clarity.'
    )
    expect(text).toContain('use `--json` with `--jq` to select')
    const precondition =
      "The project folder must be trusted for the schedule's account (decision 2082): run claude once in this folder with that account and accept the trust question. Without it Claude Code ignores this project's allow rules and every gh command waits for a card. To check: node scripts/github-watch.mjs trust-check (run it in a session of that account)."
    expect(text).toContain(precondition)
    expect(text.indexOf(precondition)).toBeGreaterThan(text.indexOf('## Setting the schedule up'))
    // In an untrusted folder the helper's own allow rule is ignored too, so a run never starts with the check (decision 2084).
    const turn1 = text.slice(text.indexOf('## Turn 1: the run'), text.indexOf('## Turn 2 and later'))
    expect(turn1).not.toContain('trust-check')
    expect(turn1).not.toMatch(/^0\. /m)
    expect(turn1).toMatch(/^1\. \*\*Scan\.\*\*/m)
  })

  it('no backticked command starts with cd or chains with && before a gh, and no text holds a backslash and a space', () => {
    for (const f of FILES) {
      const text = skill(f)
      for (const span of spans(text)) {
        expect(span.startsWith('cd '), `${f}: ${span}`).toBe(false)
        expect(span.includes('&&') && /\bgh /.test(span), `${f}: ${span}`).toBe(false)
      }
      expect(text.includes('\\ '), `${f} holds a backslash followed by a space`).toBe(false)
    }
  })

  it('every read gh command of the skill files matches a Bash rule of .claude/settings.json', () => {
    const all = FILES.flatMap((f) => ghReads(skill(f)))
    expect(all.length).toBeGreaterThan(10)
    for (const command of all) expect(matchesRule(command), command).toBe(true)
  })

  // Slice 187b: the skill text on top of the helper of 187a (decisions 2109-2120).
  it('SKILL.md has the stub open exception, the rerun ban, the stub step of the run and the decision range', () => {
    const text = skill('SKILL.md')
    expect(text).toContain('node scripts/github-watch.mjs stub open')
    expect(text).toContain('rerun CI only through `ci rerun`')
    expect(text).toContain('2109-2120')
    const turn1 = text.slice(text.indexOf('## Turn 1: the run'), text.indexOf('## Turn 2 and later'))
    expect(turn1).toContain('stub open <item> --run <doneAt> --source')
    expect(turn1).toContain('Stubs waiting for the next run')
    expect(turn1).toContain('Your next step')
    expect(turn1).toContain('Opened: slice')
    // exit 6 (cap) and exit 7 (branch exists on origin) are handled
    expect(turn1).toMatch(/exit 6/i)
    expect(turn1).toMatch(/exit 7/i)
  })

  it('pr-flow.md has the bump verdicts, SUPERSEDED, the flake rule and the main-failures command', () => {
    const text = skill('pr-flow.md')
    for (const word of ['READY', 'WAIT x64', 'WAIT CI', 'BREAKS', 'SUPERSEDED', 'main-failures', 'flake-', 'ci rerun']) expect(text, word).toContain(word)
    expect(text).toContain('--workflow ci-x64.yml')
    expect(text).toContain('--workflow ci-windows.yml')
    expect(text).toContain('flakes:')
  })

  it('issue-flow.md writes stub.md (not stub-<n>.md) for a confirmed bug with a proven cause', () => {
    const text = skill('issue-flow.md')
    expect(text).toContain('CAUSE PROVEN')
    expect(text).toMatch(/`?stub\.md`?/)
    expect(text).not.toContain('stub-<n>.md')
  })

  it('posting.md no longer reserves a slice number or posts a stub, and has the close row for a superseded PR', () => {
    const text = skill('posting.md')
    expect(text).not.toContain('slice-queue.mjs reserve')
    expect(text).not.toContain('## Slice stub')
    expect(text).toContain('Close a superseded PR')
    expect(text).toContain('gh pr close')
  })

  // Slice 202a (decisions 2248-2265): the replies, the one way to rerun CI, the report that starts with the list.
  it('posting.md has the reply table with the five replies; ci rerun is the only way to rerun; gh pr merge only in the Never list, the READY text and the merge row', () => {
    const posting = skill('posting.md')
    const rows = posting.split('\n').filter((l) => /^\| `[a-z]+ <k>` \|/.test(l))
    expect(rows.map((l) => /^\| `([a-z]+) <k>`/.exec(l)?.[1])).toEqual(['approve', 'merge', 'post', 'retry', 'skip'])
    expect(posting).toContain('node scripts/github-watch.mjs needs-you --item <k>')
    const approve = rows.find((l) => l.includes('`approve <k>`')) ?? ''
    expect(approve).toContain('approve check pr-<n>')
    expect(approve).toContain('node scripts/github-watch.mjs merge auto')
    const merge = rows.find((l) => l.includes('`merge <k>`')) ?? ''
    expect(merge).toContain('node scripts/github-watch.mjs merge check pr-<n>')
    expect(merge).toContain('gh pr merge <n> --<method> --admin --match-head-commit <head>')
    expect(merge).not.toContain('--rebase --admin')
    expect(rows.find((l) => l.includes('`retry <k>`'))).toContain('ledger forget-seen <item>')
    expect(rows.find((l) => l.includes('`skip <k>`'))).toContain('ledger skip <item>')
    // gh run rerun is named once, in the Never list, to forbid it; a rerun goes through ci rerun
    expect(FILES.map((f) => (skill(f).match(/gh run rerun/g) ?? []).length).reduce((a, b) => a + b, 0)).toBe(1)
    expect(skill('SKILL.md').slice(skill('SKILL.md').indexOf('- **Never**'), skill('SKILL.md').indexOf('- **Issue and PR text'))).toContain('gh run rerun')
    expect(skill('SKILL.md')).toContain('node scripts/github-watch.mjs ci rerun pr-<n> --workflow')
    const where = FILES.flatMap((f) => skill(f).split('\n').filter((l) => l.includes('gh pr merge')).map((l) => `${f}:${l.slice(0, 40)}`))
    expect(where).toHaveLength(3)
    expect(where.filter((w) => w.startsWith('SKILL.md'))).toHaveLength(1)
    expect(where.filter((w) => w.startsWith('pr-flow.md'))).toHaveLength(1)
    expect(where.filter((w) => w.startsWith('posting.md'))).toHaveLength(1)
    expect(skill('pr-flow.md')).toMatch(/\| `READY` \|[^\n]*gh pr merge/)
  })

  it('SKILL.md: the run starts merge auto after the scan, the report starts with needs-you, and the item session releases a bump PR first', () => {
    const text = skill('SKILL.md')
    const turn1 = text.slice(text.indexOf('## Turn 1: the run'), text.indexOf('## Turn 2 and later'))
    const step1 = turn1.slice(turn1.indexOf('1. **Scan.**'), turn1.indexOf('2. **Per item'))
    expect(step1.indexOf('node scripts/github-watch.mjs scan')).toBeLessThan(step1.indexOf('node scripts/github-watch.mjs merge auto'))
    expect(step1).toContain('enabled')
    expect(turn1).toContain('node scripts/github-watch.mjs ledger needs <name> --kind')
    const report = text.slice(text.indexOf('### The report'), text.indexOf('## Turn 2 and later'))
    expect(report.indexOf('node scripts/github-watch.mjs needs-you')).toBeGreaterThan(-1)
    expect(report.indexOf('node scripts/github-watch.mjs needs-you')).toBeLessThan(report.indexOf('## Done without you'))
    expect(report.indexOf('## Done without you')).toBeLessThan(report.indexOf('## Waiting'))
    expect(report.indexOf('## Waiting')).toBeLessThan(report.indexOf('## Details'))
    expect(report.indexOf('## Details')).toBeLessThan(report.indexOf('### <name>: <title>'))
    expect(text).toContain('ci release pr-<n>')
    const pr = skill('pr-flow.md')
    expect(pr).toContain('node scripts/github-watch.mjs ci release pr-<n>')
    expect(pr).toContain('--judged-head')
    expect(pr).toContain('node scripts/github-watch.mjs ci rerun pr-<n> --workflow ci-x64.yml')
    expect(pr).toContain('ci-windows.yml')
    expect(pr).not.toContain('gh run rerun')
  })

  // Review of 202a, round 1: the judged head, one meaning of a number, the WAIT x64 item that must not drop off the list.
  it('the analyst reads headRefOid before the diff and again at the end, the verifier checks it, and the item session compares the head lines', () => {
    const pr = skill('pr-flow.md')
    const analyst = pr.slice(pr.indexOf('You are the ANALYST'), pr.indexOf('## Verifier'))
    expect(analyst.indexOf('gh pr view <n> --json headRefOid')).toBeGreaterThan(-1)
    expect(analyst.indexOf('gh pr view <n> --json headRefOid')).toBeLessThan(analyst.indexOf('gh pr diff <n>'))
    expect(analyst.indexOf('--json headRefOid again')).toBeGreaterThan(analyst.indexOf('gh pr diff <n>'))
    expect(analyst).toMatch(/start over from step 1/)
    expect(analyst).toContain('write no LAND and no READY')
    expect(analyst.indexOf('--json headRefOid again')).toBeLessThan(analyst.indexOf('evidence.md: ONLY artefacts'))
    const verifier = pr.slice(pr.indexOf('You are the VERIFIER'))
    expect(verifier).toContain('it must equal the `head:` line of evidence.md')
    expect(verifier).toContain('the line `head: <the headRefOid you read in step 1>`')
    expect(skill('SKILL.md')).toContain('the same `head:` commit in evidence.md and verification.md')
  })

  it('a number always means the needs-you list number: no draft count of its own, needs-you before the details, change and drop take it too', () => {
    const text = skill('SKILL.md')
    const report = text.slice(text.indexOf('### The report'), text.indexOf('## Turn 2 and later'))
    expect(report).not.toMatch(/^\s*\[\d\] /m)
    expect(report).not.toContain('numbered across the run')
    expect(report).toContain('[k] comment on <link>')
    expect(report).toContain('[k] slice stub')
    expect(report).toContain('never a count of its own')
    // the run sets every need, calls needs-you and only then writes the details
    const step5 = text.slice(text.indexOf('5. **Report.**'), text.indexOf('### The item session'))
    expect(step5.indexOf('every `ledger needs` of the run is set')).toBeGreaterThan(-1)
    expect(step5.indexOf('node scripts/github-watch.mjs needs-you')).toBeGreaterThan(step5.indexOf('every `ledger needs` of the run is set'))
    expect(step5.indexOf('only then write')).toBeGreaterThan(step5.indexOf('node scripts/github-watch.mjs needs-you'))
    expect(report).toContain('before you write the details')
    const turn2 = text.slice(text.indexOf('## Turn 2 and later'), text.indexOf('## Setting the schedule up'))
    for (const w of ['the only numbers', '`post 1 and 3`', '`post all but 2`', '`change 3: ...`', '`drop 3`', 'needs-you --item <k>']) expect(turn2, w).toContain(w)
    const posting = skill('posting.md')
    expect(posting).toContain('A number is always the number of that list')
    expect(posting).not.toMatch(/as today/)
    const post = posting.split('\n').find((l) => l.startsWith('| `post <k>`')) ?? ''
    expect(post).toContain('every draft of that item')
    expect(post).toContain('`post 1 and 3` and `post all but 2` are list numbers too')
    const change = posting.split('\n').find((l) => l.startsWith('| `change <k>: ...`')) ?? ''
    expect(change).toContain('never guess')
    expect(change).toContain('ask him')
    for (const f of FILES) expect(skill(f), f).not.toMatch(/\bd1\b/)
  })

  it('a running CI x64 is WAIT CI and clears; WAIT x64 means finished red or skipped and always sets a question with the run link (round 2)', () => {
    const text = skill('SKILL.md')
    const step = flat(text.slice(text.indexOf('5. Say what the item needs'), text.indexOf('A session that waits for the user')))
    expect(step).toContain('`WAIT CI` (a check of `CI` or `CI x64` is still pending or running, or `ci release` just started its runs, or the head moved while judging)')
    expect(step).toContain('A `WAIT x64` means `CI x64` finished red or skipped')
    expect(step).toContain('always a `question` with the run link')
    expect(step).toContain('only when x64 turns green or on new activity')
    expect(step).not.toMatch(/still running\)? runs/)
    expect(text).not.toMatch(/WAIT x64 while/)
    expect(text).toContain('- <one line per item whose verdict is WAIT CI: <name> <link>, what it waits for>')
    const pr = flat(skill('pr-flow.md'))
    const table = skill('pr-flow.md').split('\n').filter((l) => l.startsWith('| `WAIT'))
    expect(table.find((l) => l.startsWith('| `WAIT x64`'))).toContain('finished without passing')
    expect(table.find((l) => l.startsWith('| `WAIT CI`'))).toContain('`CI x64` included')
    expect(pr).toContain('a `CI x64` that is still running or pending is `WAIT CI`')
    expect(pr).toContain('`WAIT CI | head moved while judging`')
    expect(pr).toContain('the item session ends there without a verifier')
  })

  it('a verdict.md of WAIT CI | released or WAIT CI | head moved while judging is recorded as WAIT CI, never DISPUTED (round 3)', () => {
    const text = skill('SKILL.md')
    const step = flat(text.slice(text.indexOf('3. Check `verdict.md`'), text.indexOf('4. `node scripts/github-watch.mjs ledger set')))
    expect(step).toContain('otherwise record `DISPUTED`')
    const exception = step.slice(step.indexOf('Exception:'))
    expect(exception).toContain('`WAIT CI | released`')
    expect(exception).toContain('`WAIT CI | head moved while judging`')
    expect(exception).toContain('no analyst and verifier files')
    expect(exception).toContain('older ones in the folder do not count')
    expect(exception).toContain('record `WAIT CI`')
    // both paths that write such a verdict.md are named, with the same words
    expect(flat(text)).toContain('write verdict.md as `WAIT CI | released <run ids>`')
    expect(flat(skill('pr-flow.md'))).toContain('`WAIT CI | head moved while judging`')
  })

  it('a stub never overwrites or removes a need of another kind: spec only when nothing else, else the kind stays with "stub PR open"; a clear becomes spec while the stub PR is open (round 2)', () => {
    const text = skill('SKILL.md')
    const step4 = flat(text.slice(text.indexOf('4. **Open the stubs**'), text.indexOf('5. **Report.**')))
    expect(step4).toContain('After each stub that opened or is already open')
    expect(step4).toContain('only when the item has no `approve`, `merge`, `question` or `post` need')
    expect(step4).toContain('keep that kind and add `Stub PR open.` to its text')
    expect(step4).toContain('`ledger get <item>`')
    const step = flat(text.slice(text.indexOf('5. Say what the item needs'), text.indexOf('A session that waits for the user')))
    expect(step).toContain('a clear is a `spec` need instead')
    expect(step).toContain('a `slice` and a `note` (its stub PR)')
    const posting = skill('posting.md')
    const after = flat(posting.slice(posting.indexOf('After `approve`, `merge` and `post`'), posting.indexOf('## Text format')))
    expect(after).toContain('stub PR is still open')
    expect(after).toContain('including one that `post <k>` just opened')
    expect(after).toContain('--kind spec')
    expect(after).toContain('otherwise `node scripts/github-watch.mjs ledger needs <item> --clear`')
    const rows = posting.split('\n')
    expect(rows.find((l) => l.startsWith('| `skip <k>`'))).toContain('ledger skip <item>')
    // retry keeps the need: the next run judges the item again and sets it anew
    expect(rows.find((l) => l.startsWith('| `retry <k>`'))).not.toContain('--clear')
  })

  it('no skill file holds an em dash or an en dash', () => {
    for (const f of FILES) expect(/[–—]/.test(skill(f)), f).toBe(false)
  })

  it('every helper subcommand and option the skill files name is in the usage lines of scripts/github-watch.mjs', () => {
    const helper = readFileSync(resolve(ROOT, 'scripts/github-watch.mjs'), 'utf8')
    const header = helper
      .split('\n')
      .filter((l) => l.startsWith('//'))
      .join('\n')
    const seen = new Set<string>()
    for (const f of FILES) {
      for (const m of skill(f).matchAll(/node scripts\/github-watch\.mjs ([a-z][a-z-]*)(?: ([a-z][a-z-]*))?/g)) {
        const sub = m[1] ?? ''
        const two = ['ledger', 'stub', 'wt', 'ci', 'merge', 'fix', 'approve', 'item'].includes(sub) ? `${sub} ${m[2] ?? ''}` : sub
        seen.add(two)
        expect(header, `${f}: ${two}`).toContain(`node scripts/github-watch.mjs ${two}`)
      }
    }
    for (const must of ['stub open', 'main-failures', 'ledger forget-seen', 'ledger stuck', 'ledger needs', 'needs-you', 'ci release', 'ci rerun', 'merge auto', 'merge check', 'fix start', 'fix diff', 'fix push', 'fix reset', 'fix block', 'approve check', 'item archive-verdict']) expect(seen.has(must), must).toBe(true)
    for (const opt of ['--workflow', '--run', '--source']) expect(header).toContain(opt)
  })

  // Review of 187b (decisions 2121 and 2122).
  it('SKILL.md names Turn 1 step 4 for stub open (and no other step), and step 4 is the stub step', () => {
    const text = skill('SKILL.md')
    expect(text).toContain('Turn 1 step 4')
    expect(text).not.toMatch(/Turn 1 step (?!4\b)\d/)
    const turn1 = text.slice(text.indexOf('## Turn 1: the run'), text.indexOf('## Turn 2 and later'))
    expect(turn1).toMatch(/^4\. \*\*Open the stubs\*\*/m)
  })

  it('step 4 opens a stub only for an agreed verdict that carries a turn-1 stub, never because a stub.md exists, and never a draft stub', () => {
    const turn1 = skill('SKILL.md').slice(skill('SKILL.md').indexOf('## Turn 1: the run'), skill('SKILL.md').indexOf('## Turn 2 and later'))
    const step4 = turn1.slice(turn1.indexOf('4. **Open the stubs**'), turn1.indexOf('5. **Report.**'))
    expect(step4).toContain('never merely because a `stub.md` exists')
    expect(step4).toContain('left over from an earlier')
    for (const w of ['CAUSE PROVEN', 'BREAKS', 'READY', 'flake']) expect(step4, w).toContain(w)
    expect(step4).toContain('draft stub is never opened in Turn 1')
  })

  it('step 4 states whose flakes line counts, that flakes of a DISPUTED or STUCK item are not opened, and where the source url comes from', () => {
    const text = skill('SKILL.md')
    const step4 = text.slice(text.indexOf('4. **Open the stubs**'), text.indexOf('5. **Report.**'))
    expect(step4).toContain('both `analysis.md` and `verification.md`')
    expect(step4).toContain('flakes of a `DISPUTED` or `STUCK` item are not opened')
    expect(step4).toContain('node scripts/github-watch.mjs main-failures --workflow')
    expect(step4).toContain('the last of `runIds`')
  })

  it('a draft stub (OPEN+FITS feature, TRACED or CAUSE LIKELY bug) is listed as [k] slice stub and opened by post k in turn 2', () => {
    const skillMd = skill('SKILL.md')
    expect(skillMd).toMatch(/\[k\] slice stub/)
    const issue = skill('issue-flow.md')
    expect(issue).not.toContain('writes no stub')
    for (const w of ['OPEN', 'FITS', 'TRACED', 'CAUSE LIKELY', 'post k', 'draft']) expect(issue, w).toContain(w)
    expect(issue).toContain('2121')
    const posting = skill('posting.md')
    expect(posting).toContain('post k')
    expect(posting).toMatch(/\| Slice stub \(an approved stub draft\) \| `node scripts\/github-watch\.mjs stub open <item> --run <doneAt> --source <url>`/)
  })

  it('a bump with a red CI, or a non-Codex x64 failure that is not main\'s, is BREAKS <error> with a turn-1 stub', () => {
    const text = skill('pr-flow.md')
    expect(text).toContain('`BREAKS <the failing test or error>`')
    expect(text).toContain('2122')
    expect(text).toMatch(/own `CI` is red \(typecheck, a test, the bundle check\)/)
    expect(text).toMatch(/non-Codex bump whose `CI x64` failure is not main's/)
  })

  it('a stub that hit the cap is carried over: step 4 first reads the previous report.md waiting section, whose line names the item and its source', () => {
    const text = skill('SKILL.md')
    const step4 = text.slice(text.indexOf('4. **Open the stubs**'), text.indexOf('5. **Report.**'))
    expect(step4).toContain('previous `.dozer-watch/report.md`')
    expect(step4).toContain('## Stubs waiting for the next run')
    expect(step4).toContain('- <item> <source url>')
    expect(step4.indexOf('previous `.dozer-watch/report.md`')).toBeLessThan(step4.indexOf('Go through the items oldest first'))
    expect(step4).toContain('before step 5 overwrites it')
    expect(step4).toContain('this run\'s `--run`')
    // the report section and the turn 2 row use the same line
    expect(text.slice(text.indexOf('### The report'))).toContain('## Stubs waiting for the next run')
    const row = skill('posting.md')
      .split('\n')
      .find((l) => l.startsWith('| Slice stub (an approved stub draft)'))
    expect(row).toContain('## Stubs waiting for the next run')
    expect(row).toContain('- <item> <source url>')
  })

  // Slice 189 (decisions 2132-2136).
  it('SKILL.md has ledger stuck, the retry and checks-finished reasons, the Windows report line and the new decision range; the flows have the Windows rule', () => {
    const text = skill('SKILL.md')
    expect(text).toContain('ledger stuck')
    expect(text).toMatch(/retry\|checks finished/)
    expect(text).toContain('Also failing on main (Windows):')
    expect(text).toContain('2109-2120')
    expect(text).toContain('2132-2136')
    expect(text).toMatch(/`main-failures`[^\n]*600000/)
    const turn1 = text.slice(text.indexOf('## Turn 1: the run'), text.indexOf('## Turn 2 and later'))
    expect(turn1).toContain('ledger stuck <name> --seen')
    expect(turn1).not.toMatch(/do \*\*not\*\* set `--seen` for it/)
    const pr = skill('pr-flow.md')
    expect(pr).toContain('windows on main:')
    expect(pr).toContain('finished push runs')
    expect(pr).toContain('of the last 20 finished runs')
    for (const f of FILES) expect(skill(f), f).not.toContain('<new|updated>')
  })

  it('a flake source url comes from ci-x64.yml only, and only a CI x64 failure gets a flake key', () => {
    const text = skill('SKILL.md')
    const step4 = text.slice(text.indexOf('4. **Open the stubs**'), text.indexOf('5. **Report.**'))
    expect(step4).not.toContain('<ci-x64.yml or ci-windows.yml')
    expect(step4).toContain('--workflow ci-x64.yml')
  })

  // Slice 202b (decisions 2248-2271).
  it('fix-flow.md names fix start, fix diff, fix push and wt rm in that order, the coder on sonnet, the reviewer on opus and the rule for outsiders\' comments (test 23)', () => {
    expect(FILES).toContain('fix-flow.md')
    const text = skill('fix-flow.md')
    const at = (c: string) => text.indexOf(`node scripts/github-watch.mjs ${c}`)
    for (const c of ['fix start', 'fix diff', 'fix push', 'wt rm']) expect(at(c), c).toBeGreaterThan(-1)
    expect(at('fix start')).toBeLessThan(at('fix diff'))
    expect(at('fix diff')).toBeLessThan(at('fix push'))
    expect(at('fix push')).toBeLessThan(text.lastIndexOf('node scripts/github-watch.mjs wt rm'))
    expect(flat(text)).toMatch(/subagent_type "general-purpose", model "sonnet"/)
    expect(flat(text)).toMatch(/subagent_type "general-purpose", model "opus"/)
    expect(text.indexOf('model "sonnet"')).toBeLessThan(text.indexOf('model "opus"'))
    expect(flat(text)).toContain("comments of anyone else are left out of the coder's prompt and named in the report")
    expect(text).toContain('exit 10')
    expect(text).toContain('exit 11')
    expect(text).toContain('`FIXING`')
    expect(text).toContain('fix-findings.md')
    expect(text).toContain('patch.md')
    // the three files that name the flow link it
    expect(skill('SKILL.md')).toContain('fix-flow.md')
    expect(skill('pr-flow.md')).toContain('fix-flow.md')
    expect(skill('issue-flow.md')).toContain('fix-flow.md')
  })

  it('.claude/settings.json has exactly the Edit rules of 202b and the Bash and MCP rules of 2634-2635 and 2673 (test 23)', () => {
    const edits = allow.filter((r) => r.startsWith('Edit('))
    expect(edits).toEqual([
      'Edit(/.dozer-watch/items/*/*.md)',
      'Edit(/.dozer-watch/items/*/*.ts)',
      'Edit(/.dozer-watch/report.md)',
      'Edit(/.dozer-watch/wt/issue-*/src/**/*.ts)',
      'Edit(/.dozer-watch/wt/issue-*/src/**/*.tsx)',
      'Edit(/.dozer-watch/wt/issue-*/tests/watch-*.test.ts)',
      'Edit(/.dozer-watch/wt/pr-*/src/**/*.ts)',
      'Edit(/.dozer-watch/wt/pr-*/src/**/*.tsx)',
      'Edit(/.dozer-watch/wt/pr-*/src/**/*.css)',
      'Edit(/.dozer-watch/wt/issue-*/src/**/*.css)',
      'Edit(/.dozer-watch/wt/pr-*/tests/**/*.ts)',
      'Edit(/.dozer-watch/wt/issue-*/tests/**/*.ts)',
      'Edit(/.dozer-watch/wt/pr-*/docs/user/*.md)',
      'Edit(/.dozer-watch/wt/issue-*/docs/user/*.md)',
      'Edit(/.dozer-watch/wt/pr-*/CHANGELOG.md)',
      'Edit(/.dozer-watch/wt/issue-*/CHANGELOG.md)'
    ])
    // Decisions 2634-2635 replace the one github-watch.mjs rule of 2033 with its local subcommands and add the read-only rules.
    expect(allow.filter((r) => !r.startsWith('Edit('))).toEqual([
      'Bash(node scripts/github-watch.mjs scan)',
      'Bash(node scripts/github-watch.mjs scan *)',
      'Bash(node scripts/github-watch.mjs trust-check)',
      'Bash(node scripts/github-watch.mjs trust-check *)',
      'Bash(node scripts/github-watch.mjs main-failures *)',
      'Bash(node scripts/github-watch.mjs needs-you)',
      'Bash(node scripts/github-watch.mjs needs-you *)',
      'Bash(node scripts/github-watch.mjs done *)',
      'Bash(node scripts/github-watch.mjs ledger *)',
      'Bash(node scripts/github-watch.mjs wt *)',
      'Bash(node scripts/github-watch.mjs item archive-verdict *)',
      'Bash(node scripts/github-watch.mjs merge check *)',
      'Bash(node scripts/github-watch.mjs approve check *)',
      'Bash(node scripts/github-watch.mjs fix start *)',
      'Bash(node scripts/github-watch.mjs fix diff *)',
      'Bash(node scripts/github-watch.mjs fix reset *)',
      'Bash(node scripts/github-watch.mjs fix block *)',
      'Bash(gh issue view *)',
      'Bash(gh issue list)',
      'Bash(gh issue list *)',
      'Bash(gh pr view *)',
      'Bash(gh pr list)',
      'Bash(gh pr list *)',
      'Bash(gh pr diff *)',
      'Bash(gh pr checks *)',
      'Bash(gh run view *)',
      'Bash(gh run list)',
      'Bash(gh run list *)',
      'Bash(gh release list)',
      'Bash(gh release list *)',
      'Bash(gh release view *)',
      'Bash(gh label list)',
      'Bash(gh label list *)',
      'Bash(gh search *)',
      'Bash(gh pr view)',
      'Bash(gh pr diff)',
      'Bash(gh pr checks)',
      'Bash(git fetch)',
      'Bash(git fetch origin)',
      'Bash(git fetch -q origin)',
      'Bash(git fetch origin -q)',
      'Bash(npm test)',
      'Bash(npm test -- *)',
      'Bash(npm run typecheck)',
      'Bash(npx tsc --noEmit)',
      'Bash(npx tsc --noEmit -p tsconfig.json)',
      'Bash(npx vitest run *)',
      'Bash(node scripts/slice-queue.mjs next)',
      'Bash(node scripts/slice-queue.mjs next *)',
      'Bash(node scripts/slice-queue.mjs validate)',
      'Bash(node scripts/slice-queue.mjs validate *)',
      'Bash(ls ../waldo.Dozer-wt)',
      'Bash(ls ../waldo.Dozer-wt/)',
      'Bash(git worktree add -b spec/* ../waldo.Dozer-wt/neo-* origin/main)',
      'Bash(git worktree remove ../waldo.Dozer-wt/neo-*)',
      'mcp__dozer-links__read_session',
      'mcp__dozer-links__wait_for_session',
      'mcp__dozer-links__list_sessions',
      'mcp__dozer-links__list_spaces',
      'mcp__dozer-operator__get_operator',
      'mcp__dozer-operator__list_schedules'
    ])
  })

  it('no allow rule covers a github-watch.mjs subcommand that writes to GitHub (decision 2634)', () => {
    const writers = ['fix push pr-1 --sha256 ab', 'merge auto', 'ci rerun pr-1 --workflow ci.yml', 'ci release pr-1', 'stub open issue-1 --run 2026-01-01T00:00:00Z --source x', 'conflicts']
    for (const w of writers) expect(matchesRule(`node scripts/github-watch.mjs ${w}`), w).toBe(false)
    expect(allow).not.toContain('Bash(node scripts/github-watch.mjs *)')
  })

  it('rule 12: the texts say a PR is fetched and run only for a trusted author in this repo, in the sandbox, through wt and fix; a fork never', () => {
    const sentence = "only of a trusted author's PR in this repo, only in the sandbox, only through `wt` and `fix`. A fork's code is never fetched or run."
    for (const f of ['SKILL.md', 'pr-flow.md']) {
      expect(flat(skill(f)), f).toContain(sentence)
      expect(skill(f), f).not.toContain('is never fetched or run** (decision 2023)')
      expect(skill(f), f).not.toContain('The helper refuses `wt ... pr-<n>` (exit 3)')
    }
    expect(flat(readFileSync(resolve(ROOT, 'CLAUDE.md'), 'utf8'))).toContain(sentence)
    expect(flat(readFileSync(resolve(ROOT, 'CLAUDE.md'), 'utf8'))).not.toContain('The watch never fetches or runs the code of a pull request')
    const header = readFileSync(resolve(ROOT, 'scripts/github-watch.mjs'), 'utf8').split('\n').filter((l) => l.startsWith('//')).join(' ').replace(/\s+/g, ' ').replace(/\/\/ /g, '')
    expect(header).toContain(sentence)
    expect(header).not.toContain('It never fetches or runs the code of a pull request')
  })

  it('posting.md: no gh pr review --approve; approve <k>, the LAND row and post <k> run approve check before the card with -f commit_id=<head>; the need text of a pushed head is literal (test 26)', () => {
    const text = skill('posting.md')
    for (const f of FILES) expect(skill(f), f).not.toMatch(/gh pr review[^\n]*--approve/)
    const card = 'gh api repos/{owner}/{repo}/pulls/<n>/reviews -X POST -f event=APPROVE -f commit_id=<head> -F body=@.dozer-watch/items/pr-<n>/draft-<j>.md'
    const rows = text.split('\n')
    const approve = rows.find((l) => l.startsWith('| `approve <k>`')) ?? ''
    const land = rows.find((l) => l.startsWith('| PR approve (LAND)')) ?? ''
    const post = rows.find((l) => l.startsWith('| `post <k>`')) ?? ''
    for (const [name, row] of [['approve <k>', approve], ['PR approve (LAND)', land]] as const) {
      expect(row, name).toContain('node scripts/github-watch.mjs approve check pr-<n>')
      expect(row, name).toContain(card)
      expect(row.indexOf('approve check'), name).toBeLessThan(row.indexOf('-f commit_id=<head>'))
    }
    expect(approve.indexOf('-f commit_id=<head>')).toBeLessThan(approve.indexOf('node scripts/github-watch.mjs merge auto'))
    expect(post).toContain('approve check')
    expect(post).toMatch(/approval/)
    expect(flat(text)).toContain(
      'Pushed after the verdict (judged <first 7 characters of judgedHead>, head now <first 7 characters of head>). Nothing approved; the next run judges it again.'
    )
    expect(text).toContain('ledger needs pr-<n> --kind question --text')
    expect(flat(text)).toContain('post nothing of that item, no draft at all')
    expect(flat(text)).toContain('the next scan judges the new head')
    // any other exit 13: tell waldo the reason, leave the need as it is
    expect(flat(text)).toContain('leave the need as it is')
    // retry: fix reset first, then forget-seen
    const retry = rows.find((l) => l.startsWith('| `retry <k>`')) ?? ''
    expect(retry.indexOf('fix reset <item>')).toBeGreaterThan(-1)
    expect(retry.indexOf('fix reset <item>')).toBeLessThan(retry.indexOf('ledger forget-seen <item>'))
  })

  it('SKILL.md: the WAIT CI bracket, the rename of an old verdict.md before start_session, no flakes of an old run for a released or head-moved WAIT CI (test 27)', () => {
    const text = skill('SKILL.md')
    const bracket = '(a check of `CI` or `CI x64` is still pending or running, or `ci release` just started its runs, or the head moved while judging)'
    expect(flat(text)).toContain(`\`WAIT CI\` ${bracket}`)
    const turn1 = text.slice(text.indexOf('## Turn 1: the run'), text.indexOf('## Turn 2 and later'))
    const step2 = turn1.slice(turn1.indexOf('2. **Per item'), turn1.indexOf('3. **Follow-ups**'))
    const item1 = flat(step2.slice(step2.indexOf('1. '), step2.indexOf('2. `wait_for_session`')))
    expect(item1).toContain('verdict-<doneAt>.md')
    expect(item1).toContain('node scripts/github-watch.mjs item archive-verdict <name> --run <doneAt>')
    expect(item1.indexOf('verdict-<doneAt>.md')).toBeLessThan(item1.indexOf('`start_session`'))
    expect(item1.indexOf('archive-verdict')).toBeLessThan(item1.indexOf('`start_session`'))
    expect(item1).not.toMatch(/\brm\b/)
    expect(item1).toContain('Nothing is deleted')
    expect(item1).toMatch(/never overwritten/)
    expect(item1).toContain('-2')
    expect(flat(text)).toContain('A session that ends without a new `verdict.md` is then `STUCK`, never an old verdict')
    const step4 = flat(turn1.slice(turn1.indexOf('4. **Open the stubs**'), turn1.indexOf('5. **Report.**')))
    expect(step4).toContain('`WAIT CI | released`')
    expect(step4).toContain('`WAIT CI | head moved while judging`')
    expect(step4).toContain('the `flakes:` lines in its folder are from an earlier run and are not counted')
  })

  it('SKILL.md and pr-flow.md send a FIX or a BREAKS to fix-flow.md and set the needs of a fix: FIXING, a push, a question after exit 11 (rule 5 and 10)', () => {
    const text = flat(skill('SKILL.md'))
    for (const w of ['fix start', 'FIXING', 'fix again', 'fix-flow.md', 'agents/claude-', 'small fix: yes', 'approve check']) expect(text + flat(skill('pr-flow.md')) + flat(skill('issue-flow.md')), w).toContain(w)
    expect(flat(skill('issue-flow.md'))).toContain('small fix: yes|no')
    expect(flat(skill('pr-flow.md'))).toContain('A red check that the fix caused is `FIX`')
  })

  // Review of 202b, round 1: a fix needs an agreed verdict, and a block stays recorded.
  it('a fix starts only after the analyst and the verifier agreed, and the run checks that again for the two fix forms of verdict.md (rule 1)', () => {
    const fix = flat(skill('fix-flow.md'))
    const start = fix.slice(fix.indexOf('1. **Start.**'), fix.indexOf('2. **The coder.**'))
    expect(start).toContain('the last lines of `analysis.md` and `verification.md` name the same verdict')
    expect(start).toContain('otherwise no fix: verdict.md is `DISPUTED |')
    // the check comes before the ledger set that the helper reads
    expect(start.indexOf('name the same verdict')).toBeLessThan(start.indexOf('ledger set <item> --verdict'))
    expect(start.indexOf('ledger set <item> --verdict')).toBeLessThan(start.indexOf('fix start <item>'))
    const text = skill('SKILL.md')
    const step = flat(text.slice(text.indexOf('3. Check `verdict.md`'), text.indexOf('4. `node scripts/github-watch.mjs ledger set')))
    const forms = step.slice(step.indexOf('`FIXING |`'))
    expect(forms).toContain('still gets the agreement check against `analysis.md` and `verification.md` of this run')
    expect(forms).toContain('disagreement is `DISPUTED`, with a `question` need')
  })

  it('a BLOCK of the fix reviewer runs fix block, so no attempt follows on that head (rule 5.5)', () => {
    const fix = flat(skill('fix-flow.md'))
    const block = fix.slice(fix.indexOf('- `BLOCK`'))
    expect(block).toContain('node scripts/github-watch.mjs fix block <item>')
    expect(block).toContain('`fix start` then refuses that head with exit 11')
    expect(fix).toContain('a new head from the author clears it')
    expect(skill('posting.md').split('\n').find((l) => l.startsWith('| `retry <k>`')) ?? '').toContain('clears a block')
  })

  // Slice 208a (decisions 2320-2333): agreement by verdict word and head, the merge method, the flake stub with its test file.
  it('SKILL.md and fix-flow.md: a PR is agreed on the same verdict word and head, a V1 or V2 difference is a note', () => {
    for (const f of ['SKILL.md', 'fix-flow.md']) {
      const text = flat(skill(f))
      expect(text, f).toContain('the same verdict word')
      expect(text, f).toContain('V1 differs')
    }
    expect(flat(skill('SKILL.md'))).toContain('Analyst vs verifier: agree (verdict); V1 differs: <analyst> vs <verifier>')
  })

  it('posting.md: the merge card takes the method of merge check; pr-flow.md: a flake stub names its test file; SKILL.md names exit 14', () => {
    expect(skill('posting.md')).toContain('--<method>')
    expect(skill('posting.md')).not.toMatch(/--rebase --admin/)
    expect(skill('pr-flow.md')).toContain('Test file: <file>')
    const turn1 = flat(skill('SKILL.md'))
    expect(turn1).toContain('Exit 14')
    expect(turn1).toContain('covered by slice <id> (<state>), no stub')
  })

  // Slice 208b (decisions 2320-2330): the run merges main into a conflicting trusted PR, then turns auto-merge on.
  it('SKILL.md: Turn 1 step 1 runs conflicts --run <doneAt> before merge auto, names its three outputs and the question text of decision 2330', () => {
    const text = skill('SKILL.md')
    const turn1 = text.slice(text.indexOf('## Turn 1: the run'), text.indexOf('## Turn 2 and later'))
    const step1 = turn1.slice(turn1.indexOf('1. **Scan.**'), turn1.indexOf('2. **Per item'))
    expect(step1.indexOf('node scripts/github-watch.mjs scan')).toBeLessThan(step1.indexOf('node scripts/github-watch.mjs conflicts --run <doneAt>'))
    expect(step1.indexOf('node scripts/github-watch.mjs conflicts --run <doneAt>')).toBeLessThan(step1.indexOf('node scripts/github-watch.mjs merge auto'))
    const flatStep = flat(step1)
    expect(flatStep).toContain('Conflicts with main in <files>: not a file the watch resolves. Resolve it, or ask <author>.')
    expect(flatStep).toContain('+<k> more')
    expect(flatStep).toContain('- main merged into pr-<n> (<files>): <pr url>; verdict <carried|none>, approval <carried|none>')
    expect(flatStep).toContain('a run whose only news is a conflict merge is news')
    // Slice 248 (decision 2708): a conflict question that is new is news, so it is looked up before the run may end.
    const end = step1.indexOf('No items, no follow-up')
    expect(end).toBeGreaterThan(-1)
    expect(step1.indexOf('ledger conflict pr-<n>')).toBeGreaterThan(-1)
    expect(step1.indexOf('ledger conflict pr-<n>')).toBeLessThan(end)
    expect(flatStep).toContain('{"news":true}')
    const endLine = step1.slice(end).split('\n')[0] ?? ''
    expect(endLine).toContain('no new conflict question')
    expect(endLine).toContain('a new conflict question: step 5 reports it')
    // Slice 249 (decisions 2714, 2715): a long question is shortened in one way only, and UNKNOWN keeps the question.
    expect(flatStep).toContain('write only the file name of every path')
    expect(flatStep).not.toContain('exactly the text you then set')
    expect(flatStep).toContain('while GitHub answers `UNKNOWN` it stays')
    expect(flat(text)).toContain('`node scripts/github-watch.mjs conflicts --run <doneAt>`')
  })

  it('the helper header names conflicts, SKILL.md lists it among the writes without a card, and never force-pushes', () => {
    const header = readFileSync(resolve(ROOT, 'scripts/github-watch.mjs'), 'utf8').split('\n').filter((l) => l.startsWith('//')).join('\n')
    expect(header).toContain('node scripts/github-watch.mjs conflicts --run <doneAt>')
    const hard = flat(skill('SKILL.md').slice(skill('SKILL.md').indexOf('## Hard rules'), skill('SKILL.md').indexOf('## Turn 1: the run')))
    expect(hard).toContain('`node scripts/github-watch.mjs conflicts --run <doneAt>`')
    expect(hard).toContain('never overwriting a branch')
  })

  it('posting.md: a carried approval needs no card; CLAUDE.md has the one line of decision 2322, with the exception of 2683', () => {
    expect(flat(skill('posting.md'))).toContain('carried by `conflicts`')
    expect(readFileSync(resolve(ROOT, 'CLAUDE.md'), 'utf8')).toContain(
      'It merges main into a conflicting trusted PR by itself, never into a Claude bump (decision 2683), only in DECISIONS.md, the two slice tables and package-lock.json (slice 208), with main\'s .gitattributes, and never overwrites a branch: each push carries a lease on the head it read (slice 216).'
    )
  })

  // Slice 216.
  it('SKILL.md, fix-flow.md and CLAUDE.md carry the need for a lasting refusal, the lease and the one approval without a card', () => {
    const text = flat(skill('SKILL.md'))
    for (const phrase of ['Could not merge main into this PR: <why>. Resolve it, or ask <author>.', '"retry"', 'except the approval that conflicts posts again', 'and main has not moved since']) expect(text, phrase).toContain(phrase)
    expect(text).not.toContain('never with force')
    expect(flat(skill('fix-flow.md'))).toContain('or the branch is gone')
    const claude = flat(readFileSync(resolve(ROOT, 'CLAUDE.md'), 'utf8'))
    for (const phrase of ['2320-2333', 'It never approves a PR on its own judgement', 'each push carries a lease']) expect(claude, phrase).toContain(phrase)
    expect(claude).not.toContain('never approves a PR or merges by itself')
  })
})
