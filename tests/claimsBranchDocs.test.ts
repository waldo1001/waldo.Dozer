import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 181b: claims and blocked notes live in claims.md on the branch slice-claims, not in STATUS.md on main.
// These pin the texts of the loop skills and the switch-over of STATUS.md (rules 12-17, decisions 2066 and 2067).
const read = (p: string): string => readFileSync(resolve(__dirname, '..', p), 'utf8')
const devLoop = read('.claude/skills/dev-loop/SKILL.md')
const slice = read('.claude/skills/dozer-slice/SKILL.md')
const coder = read('.claude/agents/dozer-coder.md')
const spec = read('.claude/skills/dozer-spec/SKILL.md')
const status = read('docs/slices/STATUS.md')
const claudeMd = read('CLAUDE.md')
const files = { 'dev-loop': devLoop, 'dozer-slice': slice, 'dozer-coder': coder }

// A sentence ends at a full stop, question or exclamation mark followed by white space or the end of the text.
// The branch and file names (slice-claims, claims.md) are not a claim on main, so they are taken out first.
const sentences = (text: string): string[] =>
  text.replace(/\n/g, ' ').replace(/slice-claims|claims\.md/g, '<branch>').split(/[.!?](?=\s|$)/)

describe('claims on the branch slice-claims (slice 181b)', () => {
  it('dev-loop, dozer-slice and dozer-coder name the branch slice-claims', () => {
    for (const [name, text] of Object.entries(files)) expect(text, name).toContain('slice-claims')
  })

  it('no sentence of the three files puts a claim on origin/main', () => {
    for (const [name, text] of Object.entries(files)) {
      for (const s of sentences(text)) {
        if (s.includes('origin/main')) expect(s.toLowerCase(), `${name}: ${s}`).not.toContain('claim')
      }
    }
  })

  it('dev-loop frees a parked part with unblock, anyone may run it', () => {
    expect(devLoop).toContain('slice-queue.mjs unblock')
    expect(devLoop).not.toContain('a one-line STATUS commit')
  })

  it('dev-loop Never line: claims go to slice-claims, never force-push main or slice-claims', () => {
    expect(devLoop).toContain('claims go to `slice-claims`, never to main')
    expect(devLoop).toContain('never force-push main or `slice-claims`')
  })

  it('dozer-spec step 6 gives next and validate the claims file', () => {
    expect(spec).toContain('git show origin/slice-claims:claims.md > "$t/claims.md"')
    expect(spec).toContain('next --parallel 4 --json --claims "$t/claims.md"')
    expect(spec).toContain('validate --claims "$t/claims.md"')
    expect(spec).toContain('git show origin/slice-claims:claims.md > "$t/claims.md" &&')
  })

  it('dozer-spec never writes a blocked row into STATUS.md: a new spec is todo (not approved yet) until waldo releases it', () => {
    expect(spec).not.toContain('blocked (not approved yet)')
    expect(spec).toContain('`todo (not approved yet)`')
    expect(spec).toContain('never `blocked` or `in progress`')
  })

  it('STATUS.md header line 3 is the rule 13 text', () => {
    expect(status.split('\n')[2]).toBe(
      'Rows here change only through pull requests. Claims and blocked notes live in claims.md on the branch slice-claims, written with node scripts/slice-queue.mjs claim, release and unblock. States: todo, in progress (since YYYY-MM-DD, user@host, branch b), done (commit), blocked (why). A claim older than 2 days is free.'
    )
  })

  it('rows 151b, 151c, 154c and 158b are todo; no row of STATUS.md is blocked or in progress', () => {
    const state = (id: string): string | undefined =>
      status.split('\n').find((l) => l.startsWith(`| ${id} `))?.split('|')[2]?.trim()
    for (const id of ['151b', '151c', '154c', '158b']) expect(state(id), id).toMatch(/^todo\b/)
    const rows = status.split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|')[2]?.trim() ?? '')
    expect(rows.filter((s) => /^(blocked|in progress)\b/.test(s))).toEqual([])
  })

  it('CLAUDE.md names claim|release|unblock and the branch slice-claims (rule 17)', () => {
    expect(claudeMd).toContain('validate|next|reserve|claim|release|unblock')
    expect(claudeMd).toContain('claims on the branch slice-claims, slice 181')
  })
})
