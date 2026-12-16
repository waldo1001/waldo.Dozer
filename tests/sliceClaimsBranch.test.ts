import { describe, expect, it } from 'vitest'
import {
  claimInClaims,
  claimsFromStatus,
  comparePartIds,
  effectiveRow,
  nextParts,
  parseClaims,
  parseStatus,
  releaseInClaims,
  renderClaims,
  unblockInClaims,
  validate,
  type Repo,
  type SliceSpec
} from '../scripts/lib/sliceQueue.mjs'

// Slice 181a: claims live in claims.md on the branch slice-claims; the pure functions work on strings in memory.

const HEADER = [
  '# Slice claims',
  '',
  'Written only by node scripts/slice-queue.mjs claim, release, unblock and claims-init (slice 181). A part\'s state is its row in docs/slices/STATUS.md on main, unless that row is todo or ready and a line here names the part.',
  '',
  '| Part | State |',
  '|---|---|',
  ''
].join('\n')

function spec(slice: string, o: Partial<SliceSpec> = {}): SliceSpec {
  const parts = o.parts ?? [slice]
  return {
    slice,
    title: `t${slice}`,
    parts,
    depends: [],
    notWith: [],
    owns: Object.fromEntries(parts.map((p) => [p, [`src/p-${p}-end/**`]])),
    edits: {},
    file: `${slice}-x.md`,
    ...o
  }
}

const statusMd = (...defs: string[]): string =>
  ['# Slice status', '', '| Slice | State | Notes |', '|---|---|---|', ...defs.map((d) => {
    const i = d.indexOf('=')
    return `| ${d.slice(0, i)} Name | ${d.slice(i + 1)} | notes |`
  }), ''].join('\n')

const claimsMd = (...defs: string[]): string => renderClaims(defs.map((d) => {
  const i = d.indexOf('=')
  return { id: d.slice(0, i), raw: d.slice(i + 1) }
}))

const OLD = 'in progress (since 2026-12-01, a@h, branch feat/loop-39a)'
const rowsOf = (md: string) => parseClaims(md).map((r) => `${r.id}=${r.raw}`)

function repoOf(specs: SliceSpec[], status: string, claims: string | null): Repo {
  return { specs, status: parseStatus(status), claims: claims ? parseClaims(claims) : [], noFrontmatter: [], errors: [] }
}

describe('comparePartIds', () => {
  it('sorts by the number, then by the letter', () => {
    expect(['180a', '99', '151b', '151', '154c', '151a'].sort(comparePartIds)).toEqual(['99', '151', '151a', '151b', '154c', '180a'])
  })
})

describe('renderClaims and parseClaims', () => {
  it('writes the exact text with an empty table', () => {
    expect(renderClaims([])).toBe(HEADER)
  })

  it('writes rows sorted by part id', () => {
    const out = renderClaims([
      { id: '154c', raw: 'blocked (z)' },
      { id: '151b', raw: 'blocked (y)' }
    ])
    expect(out).toBe(`${HEADER}| 151b | blocked (y) |\n| 154c | blocked (z) |\n`)
  })

  it('throws on a duplicate id', () => {
    expect(() =>
      renderClaims([
        { id: '151b', raw: 'blocked (a)' },
        { id: '151b', raw: 'blocked (b)' }
      ])
    ).toThrow('duplicate part 151b')
  })

  it('round trips ids and raws, also with commas and a colon in a blocked reason', () => {
    const rows = [
      { id: '151b', raw: 'blocked (a, b: c)' },
      { id: '39a', raw: OLD }
    ]
    const back = parseClaims(renderClaims(rows))
    expect(back.map((r) => ({ id: r.id, raw: r.raw }))).toEqual([
      { id: '39a', raw: OLD },
      { id: '151b', raw: 'blocked (a, b: c)' }
    ])
    expect(back.map((r) => r.state)).toEqual(['in_progress', 'blocked'])
  })
})

describe('effectiveRow', () => {
  const specs = [spec('39a', { parts: ['39a'] })]
  const row = (main: string, claim: string | null, id = '39a') =>
    effectiveRow(repoOf(specs, statusMd(`${id}=${main}`), claim === null ? null : claimsMd(`${id}=${claim}`)), id)

  it('a claims line lays over a todo or ready main row', () => {
    expect(row('todo', OLD)).toMatchObject({ id: '39a', state: 'in_progress', raw: OLD })
    expect(row('ready (M1 done)', 'blocked (x)')).toMatchObject({ state: 'blocked', raw: 'blocked (x)' })
  })

  it('a done main row wins over a claims line', () => {
    expect(row('done (abc)', OLD)).toMatchObject({ state: 'done', raw: 'done (abc)' })
  })

  it('a review main row wins over a claims line', () => {
    expect(row('review', OLD)).toMatchObject({ state: 'review' })
  })

  it('a todo main row without a line stays todo, an unknown part is null', () => {
    expect(row('todo', null)).toMatchObject({ state: 'todo' })
    expect(effectiveRow(repoOf(specs, statusMd('39a=todo'), null), '77')).toBeNull()
  })
})

describe('nextParts with claims', () => {
  const s1 = spec('20', { parts: ['20a'] })
  const s2 = spec('21', { parts: ['21a'] })
  const s3 = spec('22', { parts: ['22a'], depends: ['20a'] })

  it('a live claims line keeps the part out of start; a 2-day-old one starts and is listed stale; blocked never starts', () => {
    const status = statusMd('20a=todo', '21a=todo', '22a=todo')
    const claims = claimsMd(
      '20a=in progress (since 2026-12-15, a@h, branch b1)',
      '21a=in progress (since 2026-12-14, a@h, branch b2)'
    )
    const out = nextParts(repoOf([s1, s2], status, claims), { limit: 4, today: '2026-12-16' })
    expect(out.start).toEqual(['21a'])
    expect(out.stale).toEqual([{ id: '21a', who: 'a@h', since: '2026-12-14' }])
    const blocked = nextParts(repoOf([s1, s2], status, claimsMd('20a=blocked (x)')), { limit: 4, today: '2026-12-16' })
    expect(blocked.start).toEqual(['21a'])
  })

  it('a part after a done part with an old claims line starts', () => {
    const status = statusMd('20a=done (abc)', '22a=todo')
    const claims = claimsMd('20a=in progress (since 2026-12-01, a@h, branch b1)')
    const out = nextParts(repoOf([s1, s3], status, claims), { limit: 4, today: '2026-12-16' })
    expect(out.start).toEqual(['22a'])
    expect(out.stale).toEqual([])
  })

  it('a dependency whose claims line is live is not done', () => {
    const status = statusMd('20a=todo', '22a=todo')
    const claims = claimsMd('20a=in progress (since 2026-12-16, a@h, branch b1)')
    const out = nextParts(repoOf([s1, s3], status, claims), { limit: 4, today: '2026-12-16' })
    expect(out.start).toEqual([])
    expect(out.waiting).toEqual([{ id: '22a', reason: 'depends on 20a (in_progress)' }])
  })
})

describe('validate with claims', () => {
  it('reports a claims line without a STATUS row', () => {
    const r = repoOf([spec('20', { parts: ['20a'] })], statusMd('20a=todo'), claimsMd('77z=blocked (x)'))
    expect(validate(r)).toContain('claims.md: part 77z has no STATUS row')
    const ok = repoOf([spec('20', { parts: ['20a'] })], statusMd('20a=todo'), claimsMd('20a=blocked (x)'))
    expect(validate(ok)).toEqual([])
  })
})

describe('claimInClaims', () => {
  const specs = [spec('39', { parts: ['39a'] }), spec('181')]
  const o = { who: 'a@h', branch: 'feat/loop-39a', today: '2026-12-16' }
  const status = statusMd('39a=todo', '181=todo', '38a=done (abc)', '37a=review', '36a=blocked (x)')
  const LINE = 'in progress (since 2026-12-16, a@h, branch feat/loop-39a)'

  it('a free part gets the claim line', () => {
    const r = claimInClaims(claimsMd(), status, specs, '39a', o)
    expect(r).toMatchObject({ ok: true, line: LINE })
    if (r.ok) expect(rowsOf(r.markdown)).toEqual([`39a=${LINE}`])
  })

  it('the same who and branch again leaves the markdown unchanged', () => {
    const first = claimInClaims(claimsMd(), status, specs, '39a', o)
    if (!first.ok) throw new Error('claim failed')
    const again = claimInClaims(first.markdown, status, specs, '39a', o)
    expect(again).toMatchObject({ ok: true })
    if (again.ok) expect(again.markdown).toBe(first.markdown)
  })

  it('another who on a live claim is taken, with the cell', () => {
    const claims = claimsMd(`39a=${LINE}`)
    expect(claimInClaims(claims, status, specs, '39a', { ...o, who: 'b@h' })).toMatchObject({ ok: false, reason: 'taken', cell: LINE })
  })

  it('a stale claim of another is taken over', () => {
    const claims = claimsMd(`39a=${OLD}`)
    const r = claimInClaims(claims, status, specs, '39a', { ...o, who: 'b@h' })
    expect(r).toMatchObject({ ok: true })
    if (r.ok) expect(rowsOf(r.markdown)).toEqual(['39a=in progress (since 2026-12-16, b@h, branch feat/loop-39a)'])
  })

  it('a claims blocked line is taken', () => {
    expect(claimInClaims(claimsMd('39a=blocked (M1)'), status, specs, '39a', o)).toMatchObject({ ok: false, reason: 'taken', cell: 'blocked (M1)' })
  })

  it('a main row that is done, review or blocked is taken with the main cell', () => {
    expect(claimInClaims(claimsMd(), status, specs, '38a', o)).toMatchObject({ ok: false, reason: 'taken', cell: 'done (abc)' })
    expect(claimInClaims(claimsMd(), status, specs, '37a', o)).toMatchObject({ ok: false, reason: 'taken', cell: 'review' })
    expect(claimInClaims(claimsMd(), status, specs, '36a', o)).toMatchObject({ ok: false, reason: 'taken', cell: 'blocked (x)' })
  })

  it('an unknown id is unknown', () => {
    expect(claimInClaims(claimsMd(), status, specs, '77', o)).toMatchObject({ ok: false, reason: 'unknown' })
  })

  it('resolveRowId: part 181 of a single-part slice whose STATUS row is 181 writes a line 181', () => {
    const r = claimInClaims(claimsMd(), status, specs, '181', o)
    expect(r.ok).toBe(true)
    if (r.ok) expect(rowsOf(r.markdown)).toEqual([`181=${LINE}`])
    const single = [spec('34', { parts: ['34a'] })]
    const viaSlice = claimInClaims(claimsMd(), statusMd('34=todo'), single, '34a', o)
    expect(viaSlice.ok).toBe(true)
    if (viaSlice.ok) expect(rowsOf(viaSlice.markdown)).toEqual([`34=${LINE}`])
  })

  it('cleanup: a line of a part that is done on main goes on any successful write', () => {
    const claims = claimsMd(`38a=${OLD}`)
    const r = claimInClaims(claims, status, specs, '39a', o)
    expect(r.ok).toBe(true)
    if (r.ok) expect(rowsOf(r.markdown)).toEqual([`39a=${LINE}`])
  })
})

describe('releaseInClaims', () => {
  const specs = [spec('39', { parts: ['39a'] })]
  const status = statusMd('39a=todo', '38a=done (abc)')
  const claims = claimsMd(`39a=${OLD}`)

  it('the owner without --blocked removes the line', () => {
    const r = releaseInClaims(claims, status, specs, '39a', { who: 'a@h' })
    expect(r).toMatchObject({ ok: true, cell: 'todo' })
    if (r.ok) expect(r.markdown).toBe(HEADER)
  })

  it('--blocked writes blocked (why)', () => {
    const r = releaseInClaims(claims, status, specs, '39a', { who: 'a@h', blocked: 'M1' })
    expect(r).toMatchObject({ ok: true, cell: 'blocked (M1)' })
    if (r.ok) expect(rowsOf(r.markdown)).toEqual(['39a=blocked (M1)'])
  })

  it('another owner is not-owner with who, force overrides', () => {
    expect(releaseInClaims(claims, status, specs, '39a', { who: 'b@h' })).toMatchObject({ ok: false, reason: 'not-owner', who: 'a@h' })
    expect(releaseInClaims(claims, status, specs, '39a', { who: 'b@h', force: true }).ok).toBe(true)
  })

  it('no line and a blocked line are not-claimed with the effective cell', () => {
    expect(releaseInClaims(claimsMd(), status, specs, '39a', { who: 'a@h' })).toMatchObject({ ok: false, reason: 'not-claimed', cell: 'todo' })
    expect(releaseInClaims(claimsMd('39a=blocked (x)'), status, specs, '39a', { who: 'a@h' })).toMatchObject({
      ok: false,
      reason: 'not-claimed',
      cell: 'blocked (x)'
    })
  })

  it('an unknown id is unknown', () => {
    expect(releaseInClaims(claims, status, specs, '77', { who: 'a@h' })).toMatchObject({ ok: false, reason: 'unknown' })
  })
})

describe('unblockInClaims', () => {
  const specs = [spec('39', { parts: ['39a'] })]
  const status = statusMd('39a=todo')

  it('a blocked line is removed', () => {
    const r = unblockInClaims(claimsMd('39a=blocked (x)'), status, specs, '39a')
    expect(r.ok).toBe(true)
    if (r.ok) expect(r.markdown).toBe(HEADER)
  })

  it('an in progress line and no line are not-blocked, with the effective cell', () => {
    expect(unblockInClaims(claimsMd(`39a=${OLD}`), status, specs, '39a')).toMatchObject({ ok: false, reason: 'not-blocked', cell: OLD })
    expect(unblockInClaims(claimsMd(), status, specs, '39a')).toMatchObject({ ok: false, reason: 'not-blocked', cell: 'todo' })
  })

  it('an unknown id is unknown', () => {
    expect(unblockInClaims(claimsMd(), status, specs, '77')).toMatchObject({ ok: false, reason: 'unknown' })
  })
})

describe('claimsFromStatus', () => {
  it('returns only in progress and blocked rows, sorted by part id, raw as is', () => {
    const md = statusMd('154c=blocked (x, y)', '39a=todo', '38a=done (abc)', '151b=in progress (since 2026-12-01, a@h, branch b)')
    expect(claimsFromStatus(md)).toEqual([
      { id: '151b', raw: 'in progress (since 2026-12-01, a@h, branch b)' },
      { id: '154c', raw: 'blocked (x, y)' }
    ])
  })
})
