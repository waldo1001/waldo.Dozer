import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  claimStatus,
  isStaleClaim,
  loadRepo,
  nextParts,
  parseClaim,
  parseStatus,
  releaseStatus
} from '../scripts/lib/sliceQueue.mjs'

const FIXTURE = resolve(__dirname, 'fixtures/slices/basic')
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const CLAIM = 'in progress (since 2026-12-01, waldo@MacMini1, branch feat/loop-131)'
const row = (cell: string) => parseStatus(`| 30a Alpha one | ${cell} | note |\n`)[0]!

const STATUS = [
  '# Slice status',
  '',
  '| Slice | State | Notes |',
  '|---|---|---|',
  '| 29 Base | done (abc1234) | already landed |',
  '| 30a Alpha one | todo | first part |',
  '| 30b Alpha two | todo | second part é |',
  '| 31 Beta | ready (M1 done) | single part |',
  '| 32 Gamma | done (x) | single part |',
  `| 33 Held | ${CLAIM} | claimed |`,
  ''
].join('\n')

describe('parseClaim', () => {
  it('T1: reads since, who and branch of a claim line, null for anything else', () => {
    expect(parseClaim(CLAIM)).toEqual({ since: '2026-12-01', who: 'waldo@MacMini1', branch: 'feat/loop-131' })
    expect(parseClaim('in progress (old session)')).toBeNull()
    expect(parseClaim('todo')).toBeNull()
  })
})

describe('isStaleClaim', () => {
  it('T2: a claim is stale from 2 calendar days after since; undated and blocked rows never are', () => {
    const r = row(CLAIM)
    expect(isStaleClaim(r, '2026-12-01')).toBe(false)
    expect(isStaleClaim(r, '2026-12-02')).toBe(false)
    expect(isStaleClaim(r, '2026-12-03')).toBe(true)
    expect(isStaleClaim(r, '2027-01-01')).toBe(true)
    expect(isStaleClaim(row('in progress (x)'), '2030-01-01')).toBe(false)
    expect(isStaleClaim(row('blocked (x)'), '2030-01-01')).toBe(false)
    expect(isStaleClaim(row('todo'), '2030-01-01')).toBe(false)
  })
})

describe('nextParts with claims', () => {
  it('T3: a claim 2 days old is a candidate and listed as stale, a fresh one is not', () => {
    const d = mkdtempSync(join(tmpdir(), 'claunes-cq-fx-'))
    dirs.push(d)
    cpSync(FIXTURE, d, { recursive: true })
    const file = join(d, 'STATUS.md')
    writeFileSync(file, readFileSync(file, 'utf8').replace('| 30a Alpha one | todo |', `| 30a Alpha one | ${CLAIM.replace('feat/loop-131', 'feat/loop-30a')} |`))
    const repo = loadRepo(d)
    const fresh = nextParts(repo, { limit: 4, today: '2026-12-02' })
    expect(fresh.start).not.toContain('30a')
    expect(fresh.stale).toEqual([])
    const stale = nextParts(repo, { limit: 4, today: '2026-12-03' })
    expect(stale.start).toContain('30a')
    expect(stale.stale).toEqual([{ id: '30a', who: 'waldo@MacMini1', since: '2026-12-01' }])
  })
})

describe('claimStatus', () => {
  const opts = { who: 'a@A', branch: 'feat/a', today: '2026-12-01' }

  it('T4: a todo row gets the claim line as its state cell, nothing else changes', () => {
    const r = claimStatus(STATUS, '30a', opts)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const line = 'in progress (since 2026-12-01, a@A, branch feat/a)'
    expect(r.line).toBe(line)
    const before = STATUS.split('\n')
    const after = r.markdown.split('\n')
    expect(after).toHaveLength(before.length)
    const changed = after.map((l, i) => (l === before[i] ? -1 : i)).filter((i) => i >= 0)
    expect(changed).toEqual([5])
    expect(after[5]).toBe(`| 30a Alpha one | ${line} | first part |`)
    expect(parseStatus(r.markdown).find((x) => x.id === '30a')?.raw).toBe(line)
  })

  it('T5: a done row and a fresh claim of someone else are taken, the same who and branch re-claims', () => {
    const done = claimStatus(STATUS, '32', opts)
    expect(done).toMatchObject({ ok: false, reason: 'taken', cell: 'done (x)' })
    const other = claimStatus(STATUS, '33', { ...opts, who: 'jan@PC', today: '2026-12-02' })
    expect(other).toMatchObject({ ok: false, reason: 'taken', cell: CLAIM })
    const sameBranch = claimStatus(STATUS, '33', { who: 'waldo@MacMini1', branch: 'feat/loop-131', today: '2026-12-02' })
    expect(sameBranch.ok).toBe(true)
    if (sameBranch.ok) expect(sameBranch.line).toBe('in progress (since 2026-12-02, waldo@MacMini1, branch feat/loop-131)')
    const otherBranch = claimStatus(STATUS, '33', { who: 'waldo@MacMini1', branch: 'feat/other', today: '2026-12-02' })
    expect(otherBranch.ok).toBe(false)
    const stale = claimStatus(STATUS, '33', { ...opts, who: 'jan@PC', today: '2026-12-03' })
    expect(stale.ok).toBe(true)
  })

  it('T6: an unknown id is reported as unknown', () => {
    expect(claimStatus(STATUS, '77', opts)).toMatchObject({ ok: false, reason: 'unknown' })
  })
})

describe('releaseStatus', () => {
  const claimed = STATUS.replace('| 30a Alpha one | todo |', `| 30a Alpha one | ${CLAIM} |`)

  it('T7: the owner releases to todo or blocked, others need force, an unclaimed row is not claimed', () => {
    const plain = releaseStatus(claimed, '30a', { who: 'waldo@MacMini1' })
    expect(plain.ok).toBe(true)
    if (plain.ok) {
      expect(plain.cell).toBe('todo')
      expect(plain.markdown).toBe(STATUS)
    }
    const blocked = releaseStatus(claimed, '30a', { who: 'waldo@MacMini1', blocked: 'needs waldo' })
    expect(blocked.ok).toBe(true)
    if (blocked.ok) {
      expect(blocked.cell).toBe('blocked (needs waldo)')
      expect(blocked.markdown).toContain('| 30a Alpha one | blocked (needs waldo) | first part |')
    }
    expect(releaseStatus(claimed, '30a', { who: 'jan@PC' })).toMatchObject({ ok: false, reason: 'not-owner', who: 'waldo@MacMini1' })
    expect(releaseStatus(claimed, '30a', { who: 'jan@PC', force: true }).ok).toBe(true)
    expect(releaseStatus(STATUS, '30a', { who: 'waldo@MacMini1' })).toMatchObject({ ok: false, reason: 'not-claimed', cell: 'todo' })
    expect(releaseStatus(STATUS, '77', { who: 'x' })).toMatchObject({ ok: false, reason: 'unknown' })
  })
})
