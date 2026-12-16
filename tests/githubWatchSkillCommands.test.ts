import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The unattended GitHub watch must never write a command that Claude Code sends to the permission check (slice 185, decisions 2081 and
// 2083): one gh command per Bash call, nothing in front of it, no backslash escape, and every read command matches an allow rule of the
// repo's .claude/settings.json.
const ROOT = resolve(__dirname, '..')
const FILES = ['SKILL.md', 'issue-flow.md', 'pr-flow.md', 'posting.md']
const skill = (name: string): string => readFileSync(resolve(ROOT, '.claude/skills/github-watch', name), 'utf8')
const allow: string[] = JSON.parse(readFileSync(resolve(ROOT, '.claude/settings.json'), 'utf8')).permissions.allow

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
const NOT_READ = new Set(['issue comment', 'issue edit', 'issue close', 'pr review', 'pr create', 'pr merge', 'api'])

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
})
