import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  SHARED_FILES,
  globsOverlap,
  loadRepo,
  nextParts,
  parseFrontmatter,
  parseStatus,
  reserveNumber,
  validate,
  type Repo,
  type SliceSpec,
  type StatusRow
} from '../scripts/lib/sliceQueue.mjs'

const FIXTURE = resolve(__dirname, 'fixtures/slices/basic')
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

const FULL = `---
slice: 17
title: Right panel
parts: 17a, 17b, 17c
depends: 14c, 20
notWith: 21, 25
owns.17a: scripts/probe-17.ts
owns.17b: src/main/files/**, tests/files*.test.ts, src/{a,b}/x.ts
edits.17b: src/renderer/src/Layout.tsx

owns.17c: src/renderer/src/panel/**
---

# Slice 17
`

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

// rows('17a=todo', '19=done (abc)') → StatusRow[] through the real parser
function rows(...defs: string[]): StatusRow[] {
  return parseStatus(
    defs
      .map((d) => {
        const i = d.indexOf('=')
        return `| ${d.slice(0, i)} Name | ${d.slice(i + 1)} | notes |`
      })
      .join('\n')
  )
}

function repo(specs: SliceSpec[], status: StatusRow[], extra: Partial<Repo> = {}): Repo {
  return { specs, status, claims: [], noFrontmatter: [], errors: [], ...extra }
}

describe('parseFrontmatter', () => {
  it('parses a full valid block', () => {
    const { spec, errors } = parseFrontmatter(FULL, '17-right-panel.md')
    expect(errors).toEqual([])
    expect(spec).toEqual({
      slice: '17',
      title: 'Right panel',
      parts: ['17a', '17b', '17c'],
      depends: ['14c', '20'],
      notWith: ['21', '25'],
      owns: {
        '17a': ['scripts/probe-17.ts'],
        '17b': ['src/main/files/**', 'tests/files*.test.ts', 'src/{a,b}/x.ts'],
        '17c': ['src/renderer/src/panel/**']
      },
      edits: { '17b': ['src/renderer/src/Layout.tsx'] },
      file: '17-right-panel.md'
    })
  })

  it('defaults parts to the slice id and allows an empty depends', () => {
    const { spec, errors } = parseFrontmatter(
      '---\nslice: 20\ntitle: T: with colon\ndepends:\nowns.20: a/**\n---\nbody',
      '20-x.md'
    )
    expect(errors).toEqual([])
    expect(spec?.parts).toEqual(['20'])
    expect(spec?.depends).toEqual([])
    expect(spec?.notWith).toEqual([])
    expect(spec?.title).toBe('T: with colon')
  })

  it('parses the real frontmatter of spec 26 (empty notWith, two parts)', () => {
    const text = `---
slice: 26
title: Dev loop
parts: 26a, 26b
depends: 18a, 18b
notWith:
owns.26a: scripts/slice-queue.mjs, tests/fixtures/slices/**
edits.26a: CLAUDE.md, README.md, docs/slices/STATUS.md
owns.26b: .claude/skills/dev-loop/**
---
`
    const { spec, errors } = parseFrontmatter(text, '26-dev-loop.md')
    expect(errors).toEqual([])
    expect(spec?.parts).toEqual(['26a', '26b'])
    expect(spec?.depends).toEqual(['18a', '18b'])
    expect(spec?.edits['26a']).toEqual(['CLAUDE.md', 'README.md', 'docs/slices/STATUS.md'])
  })

  const base = (extra: string, head = 'slice: 17\ntitle: T\n') => `---\n${head}${extra}\n---\n`
  it('reports an unknown key', () => {
    const { errors } = parseFrontmatter(base('owns.17: a\nfoo: bar'), '17-x.md')
    expect(errors).toEqual([expect.stringContaining('17-x.md: ')])
    expect(errors[0]).toContain('unknown key "foo"')
  })
  it('reports a duplicate key', () => {
    const { errors } = parseFrontmatter(base('owns.17: a\ndepends: 14a\ndepends: 14b'), '17-x.md')
    expect(errors.join('\n')).toContain('duplicate key "depends"')
  })
  it('reports a malformed id', () => {
    const { errors } = parseFrontmatter(base('owns.17: a\ndepends: 7x'), '17-x.md')
    expect(errors.join('\n')).toContain('malformed id "7x"')
  })
  it('accepts a three-digit slice with parts and a dependency on a two-digit slice (decision 118, slice 100+)', () => {
    const text = `---\nslice: 100\ntitle: Three digits\nparts: 100a, 100b\ndepends: 98\nowns.100a: a\nowns.100b: b\n---\n`
    const { spec: parsed, errors } = parseFrontmatter(text, '100-three.md')
    expect(errors).toEqual([])
    expect(parsed?.slice).toBe('100')
    expect(parsed?.parts).toEqual(['100a', '100b'])
    expect(parsed?.depends).toEqual(['98'])
  })
  it('a three-digit slice that does not match its file name is an error; four digits are malformed', () => {
    expect(parseFrontmatter(`---\nslice: 101\ntitle: x\nowns.101: a\n---\n`, '100-x.md').errors.join('\n')).toContain('slice 101 does not match file name 100-x.md')
    expect(parseFrontmatter(`---\nslice: 1000\ntitle: x\n---\n`, '1000-x.md').errors.join('\n')).toContain('malformed id "1000"')
  })
  it('reports a missing owns.<part>', () => {
    const { errors } = parseFrontmatter(base('parts: 17a, 17b\nowns.17a: a'), '17-x.md')
    expect(errors.join('\n')).toContain('missing owns.17b')
  })
  it('reports owns for a part that is not in parts', () => {
    const { errors } = parseFrontmatter(base('owns.17: a\nowns.17z: b'), '17-x.md')
    expect(errors.join('\n')).toContain('owns.17z: 17z is not in parts')
  })
  it('reports edits for a part that is not in parts', () => {
    const { errors } = parseFrontmatter(base('owns.17: a\nedits.18: b'), '17-x.md')
    expect(errors.join('\n')).toContain('edits.18: 18 is not in parts')
  })
  it('reports a slice that differs from the file name', () => {
    const { spec, errors } = parseFrontmatter(base('owns.18: a', 'slice: 18\ntitle: T\n'), '17-x.md')
    expect(spec).toBeNull()
    expect(errors.join('\n')).toContain('slice 18 does not match file name 17-x.md')
  })
  it('reports missing slice and title', () => {
    const { errors } = parseFrontmatter('---\nowns.17: a\n---\n', '17-x.md')
    expect(errors.join('\n')).toContain('missing required key "slice"')
    expect(errors.join('\n')).toContain('missing required key "title"')
  })
  it('reports an unclosed block', () => {
    const { errors } = parseFrontmatter('---\nslice: 17\ntitle: T\n', '17-x.md')
    expect(errors.join('\n')).toContain('frontmatter is not closed')
  })
  it('returns a null spec and no error when the file has no frontmatter', () => {
    expect(parseFrontmatter('# Slice 17\n\ntext', '17-x.md')).toEqual({ spec: null, errors: [] })
    // Nothing may precede the block.
    expect(parseFrontmatter('\n---\nslice: 17\n---\n', '17-x.md')).toEqual({ spec: null, errors: [] })
  })
})

describe('parseStatus', () => {
  const md = `# Slice status

Update your own row only.

| Slice | State | Notes |
|---|---|---|
| 01 Database | done (5e99de6) | notes with | a pipe |
| 03 Auth | done | x |
| 14a Accounts store and auth | done (see git log: Slice 14a) | y |
| 17 Right panel | ready (M1 done) | z |
| 19 Account extensions | todo | z |
| 21a Tabs | blocked (not approved yet) | z |
| 22 Account handover | done (22a: see git log: Slice 22a; 22b: see git log: Slice 22b) | z |
| 26c Foo | in progress (dozer-coder) | z |
| 26d Foo | review (branch feat/x) | z |
| 26e Foo | Wonky | z |
| not an id | todo | z |
Some prose | todo | after the table
`
  it('reads one row per id row, ignoring other lines', () => {
    const got = parseStatus(md)
    expect(got.map((r) => r.id)).toEqual(['01', '03', '14a', '17', '19', '21a', '22', '26c', '26d', '26e'])
  })
  it('maps the first word of the state to a state', () => {
    const got = parseStatus(md)
    expect(got.map((r) => r.state)).toEqual([
      'done', 'done', 'done', 'ready', 'todo', 'blocked', 'done', 'in_progress', 'review', 'other'
    ])
  })
  it('keeps the raw state cell', () => {
    const got = parseStatus(md)
    expect(got.find((r) => r.id === '17')?.raw).toBe('ready (M1 done)')
    expect(got.find((r) => r.id === '14a')?.raw).toBe('done (see git log: Slice 14a)')
    expect(got.find((r) => r.id === '21a')?.raw).toBe('blocked (not approved yet)')
  })
})

describe('globsOverlap', () => {
  it('a glob overlaps a file below it', () => expect(globsOverlap('src/main/files/**', 'src/main/files/git.ts')).toBe(true))
  it('a star in a name overlaps a name with the same start', () =>
    expect(globsOverlap('tests/files*.test.ts', 'tests/filesX.test.ts')).toBe(true))
  it('accepts the sibling false positive (prefix without the slash)', () =>
    expect(globsOverlap('src/main/files/**', 'src/main/filesystem.ts')).toBe(true))
  it('different directories do not overlap', () =>
    expect(globsOverlap('src/renderer/src/panel/**', 'src/main/files/**')).toBe(false))
  it('uses the prefix before a brace group', () => {
    expect(globsOverlap('src/{a,b}/x.ts', 'src/c/y.ts')).toBe(true)
    expect(globsOverlap('docs/{a,b}/x.md', 'src/c/y.ts')).toBe(false)
  })
  it('is symmetric and a bare ** overlaps everything', () => {
    expect(globsOverlap('src/main/files/git.ts', 'src/main/files/**')).toBe(true)
    expect(globsOverlap('**', 'anything/at/all.ts')).toBe(true)
  })
  it('two different literal files in one folder do not overlap', () =>
    expect(globsOverlap('src/a/one.ts', 'src/a/two.ts')).toBe(false))
})

describe('nextParts', () => {
  it('a dependency that is not done keeps the part waiting', () => {
    const r = repo([spec('19', { depends: ['14c'] })], rows('14c=todo', '19=todo'))
    expect(nextParts(r, { limit: 4 })).toEqual({ start: [], waiting: [{ id: '19', reason: 'depends on 14c (todo)' }], stale: [] })
  })

  it('a done dependency lets the part start', () => {
    const r = repo([spec('19', { depends: ['14c'] })], rows('14c=done (abc)', '19=todo'))
    expect(nextParts(r, { limit: 4 }).start).toEqual(['19'])
  })

  it('parts of a slice run in order', () => {
    const s = spec('17', { parts: ['17a', '17b'] })
    const waiting = nextParts(repo([s], rows('17a=todo', '17b=todo')), { limit: 4 })
    expect(waiting).toEqual({ start: ['17a'], waiting: [{ id: '17b', reason: 'after 17a (todo)' }], stale: [] })
    const after = nextParts(repo([s], rows('17a=done', '17b=todo')), { limit: 4 })
    expect(after).toEqual({ start: ['17b'], waiting: [], stale: [] })
  })

  it('a slice id dependency is done only when every row of that slice is done', () => {
    const s = spec('20', { depends: ['14'] })
    const notYet = nextParts(repo([s], rows('14a=done', '14b=done', '14c=todo', '20=todo')), { limit: 4 })
    expect(notYet.waiting).toEqual([{ id: '20', reason: 'depends on 14 (todo)' }])
    const all = nextParts(repo([s], rows('14a=done', '14b=done', '14c=done', '20=todo')), { limit: 4 })
    expect(all.start).toEqual(['20'])
  })

  it('notWith declared by the waiting part holds against a running part', () => {
    const a = spec('17', { notWith: ['20'] })
    const b = spec('20')
    expect(nextParts(repo([a, b], rows('17=todo', '20=todo')), { running: ['20'], limit: 4 }).waiting).toEqual([
      { id: '17', reason: 'not with 20 (running)' }
    ])
  })

  it('notWith declared by the running part holds against the waiting part (reverse direction)', () => {
    const a = spec('17', { notWith: ['20'] })
    const b = spec('20')
    expect(nextParts(repo([a, b], rows('17=todo', '20=todo')), { running: ['17'], limit: 4 }).waiting).toEqual([
      { id: '20', reason: 'not with 17 (running)' }
    ])
  })

  it('notWith declared by a part chosen earlier in the same call holds against the next one (reverse direction)', () => {
    const a = spec('17', { notWith: ['20'] })
    const b = spec('20')
    expect(nextParts(repo([a, b], rows('17=todo', '20=todo')), { limit: 2 })).toEqual({
      start: ['17'],
      waiting: [{ id: '20', reason: 'not with 17 (running)' }],
      stale: []
    })
  })

  it('a running id without a loaded spec still honours the candidate notWith (part id and slice id)', () => {
    const status = rows('20=todo', '21a=ready')
    // spec 21 has no frontmatter, so nothing is known about 21a except its id
    const byPart = spec('20', { notWith: ['21a'] })
    expect(nextParts(repo([byPart], status), { running: ['21a'], limit: 4 }).waiting).toEqual([
      { id: '20', reason: 'not with 21a (running)' }
    ])
    const bySlice = spec('20', { notWith: ['21'] })
    expect(nextParts(repo([bySlice], status), { running: ['21a'], limit: 4 }).waiting).toEqual([
      { id: '20', reason: 'not with 21a (running)' }
    ])
  })

  it('a slice id in notWith matches every part of that slice', () => {
    const a = spec('21', { parts: ['21a'], notWith: ['17'] })
    const b = spec('17', { parts: ['17a', '17b'] })
    const out = nextParts(repo([a, b], rows('21a=todo', '17a=ready', '17b=todo')), { running: ['17a'], limit: 4 })
    expect(out.waiting).toContainEqual({ id: '21a', reason: 'not with 17a (running)' })
  })

  it('overlap against a running part keeps the second part waiting', () => {
    const running = spec('17', { parts: ['17a'], owns: { '17a': ['src/main/files/**'] } })
    const second = spec('19', { parts: ['19a'], owns: { '19a': ['src/main/files/git.ts'] } })
    const out = nextParts(repo([running, second], rows('17a=todo', '19a=todo')), { running: ['17a'], limit: 4 })
    expect(out).toEqual({ start: [], waiting: [{ id: '19a', reason: 'overlaps 17a on src/main/files/**' }], stale: [] })
  })

  it('a three-digit slice waits on a two-digit slice and starts once it is done', () => {
    const old = spec('98', { parts: ['98a', '98b'], owns: { '98a': ['src/x/**'], '98b': ['src/y/**'] } })
    const next = spec('100', { parts: ['100a', '100b'], depends: ['98'], owns: { '100a': ['src/z/**'], '100b': ['src/w/**'] } })
    expect(nextParts(repo([old, next], rows('98a=done (a)', '98b=todo', '100a=todo', '100b=todo')), { limit: 4 }).start).toEqual(['98b'])
    expect(nextParts(repo([old, next], rows('98a=done (a)', '98b=done (b)', '100a=todo', '100b=todo')), { limit: 4 })).toEqual({
      start: ['100a'],
      waiting: [{ id: '100b', reason: expect.stringContaining('100a') }],
      stale: []
    })
  })

  it('edits count as touched files for the overlap', () => {
    const running = spec('17', { owns: { '17': ['src/a/**'] } })
    const second = spec('19', { owns: { '19': ['src/z/**'] }, edits: { '19': ['src/a/b.ts'] } })
    const out = nextParts(repo([running, second], rows('17=todo', '19=todo')), { running: ['17'], limit: 4 })
    expect(out.waiting).toEqual([{ id: '19', reason: 'overlaps 17 on src/a/**' }])
  })

  it('overlap against a part already chosen in the same call', () => {
    const a = spec('17', { owns: { '17': ['src/a/**'] } })
    const b = spec('19', { owns: { '19': ['src/a/x.ts'] } })
    const out = nextParts(repo([a, b], rows('17=todo', '19=todo')), { limit: 2 })
    expect(out).toEqual({ start: ['17'], waiting: [{ id: '19', reason: 'overlaps 17 on src/a/**' }], stale: [] })
  })

  it('notWith applies against a part chosen in the same call', () => {
    const a = spec('17')
    const b = spec('19', { notWith: ['17'] })
    const out = nextParts(repo([a, b], rows('17=todo', '19=todo')), { limit: 2 })
    expect(out).toEqual({ start: ['17'], waiting: [{ id: '19', reason: 'not with 17 (running)' }], stale: [] })
  })

  it('shared files never count as an overlap', () => {
    expect(SHARED_FILES).toEqual([
      'src/shared/contracts.ts',
      'src/main/ipc/index.ts',
      'src/shared/ipc.ts',
      'docs/slices/STATUS.md',
      'DECISIONS.md',
      'docs/SDK-FACTS.md',
      'README.md',
      'docs/DEVELOPMENT.md',
      'CLAUDE.md',
      'docs/HANDOFF.md',
      'docs/slices/README.md'
    ])
    const a = spec('17', { edits: { '17': ['README.md', 'CLAUDE.md', 'docs/slices/STATUS.md'] } })
    const b = spec('19', { edits: { '19': ['README.md', 'CLAUDE.md', 'docs/slices/STATUS.md'] } })
    expect(nextParts(repo([a, b], rows('17=todo', '19=todo')), { limit: 2 }).start).toEqual(['17', '19'])
  })

  it('orders by slice number, then part letter', () => {
    const s21 = spec('21', { parts: ['21a'] })
    const s17 = spec('17', { parts: ['17a', '17b'] })
    const s19 = spec('19', { parts: ['19a'] })
    const out = nextParts(repo([s21, s19, s17], rows('21a=todo', '19a=todo', '17a=todo', '17b=todo')), { limit: 4 })
    expect(out.start).toEqual(['17a', '19a', '21a'])
    expect(out.waiting).toEqual([{ id: '17b', reason: 'after 17a (todo)' }])
  })

  it('limit 3 with four eligible parts starts three and parks one as limit reached', () => {
    const specs = ['17', '19', '21', '25'].map((s) => spec(s))
    const out = nextParts(repo(specs, rows('17=todo', '19=todo', '21=ready', '25=todo')), { limit: 3 })
    expect(out).toEqual({ start: ['17', '19', '21'], waiting: [{ id: '25', reason: 'limit reached' }], stale: [] })
  })

  it('running parts count against the limit and are never started again', () => {
    const specs = ['17', '19', '21'].map((s) => spec(s))
    const out = nextParts(repo(specs, rows('17=todo', '19=todo', '21=todo')), { running: ['17'], limit: 2 })
    expect(out).toEqual({ start: ['19'], waiting: [{ id: '21', reason: 'limit reached' }], stale: [] })
  })

  it('a blocked, review or done part is neither started nor waiting', () => {
    const specs = ['17', '19', '21', '25'].map((s) => spec(s))
    const out = nextParts(repo(specs, rows('17=blocked (not approved yet)', '19=review (branch x)', '21=done', '25=in progress (s)')), {
      limit: 4
    })
    expect(out).toEqual({ start: [], waiting: [], stale: [] })
  })

  it('the default limit is 1', () => {
    const specs = ['17', '19'].map((s) => spec(s))
    expect(nextParts(repo(specs, rows('17=todo', '19=todo'))).start).toEqual(['17'])
  })

  it('a part with a single-part slice may use the slice id row', () => {
    const out = nextParts(repo([spec('20', { parts: ['20a'] })], rows('20=todo')), { limit: 4 })
    expect(out.start).toEqual(['20a'])
  })

  // Decision 2752: `/dev-loop <slice>` runs one slice; another slice of the queue may neither start nor hold it back.
  it('with a slice, only its parts are candidates and a free slice before it does not hold it back', () => {
    const first = spec('17', { owns: { '17': ['src/a/**'] } })
    const mine = spec('19', { parts: ['19a', '19b'], owns: { '19a': ['src/a/x.ts'], '19b': ['src/b/**'] } })
    const r = repo([first, mine], rows('17=todo', '19a=todo', '19b=todo'))
    expect(nextParts(r, { limit: 4 }).start).toEqual(['17'])
    expect(nextParts(r, { limit: 4, slice: '19' })).toEqual({
      start: ['19a'],
      waiting: [{ id: '19b', reason: 'after 19a (todo)' }],
      stale: []
    })
  })

  it('with a slice, a running part of another slice still holds it back', () => {
    const other = spec('17', { owns: { '17': ['src/a/**'] } })
    const mine = spec('19', { owns: { '19': ['src/a/x.ts'] } })
    const out = nextParts(repo([other, mine], rows('17=todo', '19=todo')), { running: ['17'], limit: 4, slice: '19' })
    expect(out).toEqual({ start: [], waiting: [{ id: '19', reason: 'overlaps 17 on src/a/**' }], stale: [] })
  })
})

describe('validate', () => {
  it('passes a consistent repo', () => {
    const r = repo([spec('17', { parts: ['17a', '17b'], depends: ['14'] })], rows('14a=done', '14b=done', '17a=todo', '17b=todo'))
    expect(validate(r)).toEqual([])
  })

  it('reports a dependency cycle through part order, with its path', () => {
    // 17a depends on 19b, 19b runs after 19a, 19a depends on 17a
    const a = spec('17', { parts: ['17a'], depends: ['19b'], file: '17-x.md' })
    const b = spec('19', { parts: ['19a', '19b'], depends: ['17a'], file: '19-x.md' })
    const errs = validate(repo([a, b], rows('17a=todo', '19a=todo', '19b=todo')))
    expect(errs).toEqual(['17-x.md: dependency cycle 17a → 19b → 19a → 17a'])
  })

  it('reports a two part cycle as 17a → 19a → 17a', () => {
    const a = spec('17', { parts: ['17a'], depends: ['19a'], file: '17-x.md' })
    const b = spec('19', { parts: ['19a'], depends: ['17a'], file: '19-x.md' })
    const errs = validate(repo([a, b], rows('17a=todo', '19a=todo')))
    expect(errs).toEqual(['17-x.md: dependency cycle 17a → 19a → 17a'])
  })

  it('reports an unknown dependency and an unknown notWith', () => {
    const errs = validate(repo([spec('17', { depends: ['99z'], notWith: ['98'], file: '17-x.md' })], rows('17=todo')))
    expect(errs).toContain('17-x.md: depends on unknown id 99z')
    expect(errs).toContain('17-x.md: notWith unknown id 98')
  })

  it('accepts a dependency on a STATUS row without a spec and on a slice with rows', () => {
    const errs = validate(repo([spec('17', { depends: ['14c', '02'] })], rows('14c=done', '02=done', '17=todo')))
    expect(errs).toEqual([])
  })

  it('reports a part without a STATUS row', () => {
    const errs = validate(repo([spec('17', { parts: ['17a', '17b'], file: '17-x.md' })], rows('17a=todo')))
    expect(errs).toEqual(['17-x.md: part 17b has no STATUS row'])
  })

  it('reports grammar errors from the repo', () => {
    const errs = validate(repo([], rows('17=todo'), { errors: ['17-x.md: unknown key "foo"'] }))
    expect(errs).toEqual(['17-x.md: unknown key "foo"'])
  })

  it('an open spec without frontmatter and a runnable row is an error', () => {
    const errs = validate(repo([], rows('17=ready (M1 done)'), { noFrontmatter: ['17-right-panel.md'] }))
    expect(errs).toEqual(['17-right-panel.md: open spec without frontmatter has a runnable row'])
  })

  it('an open spec without frontmatter and only a blocked row is no error', () => {
    const errs = validate(repo([], rows('21a=blocked (not approved yet)'), { noFrontmatter: ['21-session-tabs.md'] }))
    expect(errs).toEqual([])
  })

  it('a runnable sub-part row (19b) of a spec without frontmatter is an error too', () => {
    const errs = validate(repo([], rows('19a=done', '19b=todo'), { noFrontmatter: ['19-x.md'] }))
    expect(errs).toHaveLength(1)
  })
})

describe('loadRepo', () => {
  function copyFixture(): string {
    const d = mkdtempSync(join(tmpdir(), 'dozer-queue-'))
    dirs.push(d)
    cpSync(FIXTURE, d, { recursive: true })
    return d
  }

  it('loads the basic fixture: three specs, six rows, nothing skipped', () => {
    const r = loadRepo(FIXTURE)
    expect(r.errors).toEqual([])
    expect(r.specs.map((s) => s.slice)).toEqual(['30', '31', '32'])
    expect(r.status.map((s) => s.id)).toEqual(['29', '30a', '30b', '31', '32', '33'])
    expect(r.noFrontmatter).toEqual([])
    expect(validate(r)).toEqual([])
  })

  it('lists open specs without frontmatter, ignores README, STATUS, TEMPLATE, 99-* and done slices', () => {
    const d = copyFixture()
    writeFileSync(join(d, '33-held.md'), '# Slice 33\n')
    writeFileSync(join(d, '29-base.md'), '# Slice 29 (done)\n')
    writeFileSync(join(d, '99-after-mvp.md'), '# later\n')
    writeFileSync(join(d, 'README.md'), '# r\n')
    writeFileSync(join(d, 'TEMPLATE.md'), '# t\n')
    const r = loadRepo(d)
    expect(r.noFrontmatter).toEqual(['33-held.md'])
    expect(r.specs).toHaveLength(3)
  })

  it('an open spec with no row at all counts as open', () => {
    const d = copyFixture()
    writeFileSync(join(d, '40-new.md'), '# Slice 40\n')
    expect(loadRepo(d).noFrontmatter).toEqual(['40-new.md'])
  })

  it('collects grammar errors with the file name', () => {
    const d = copyFixture()
    writeFileSync(join(d, '30-alpha.md'), '---\nslice: 30\ntitle: A\nbogus: 1\nowns.30: x\n---\n')
    const r = loadRepo(d)
    expect(r.errors.join('\n')).toContain('30-alpha.md: ')
    expect(r.errors.join('\n')).toContain('unknown key "bogus"')
  })

  it('reports a missing STATUS.md as an error', () => {
    const d = mkdtempSync(join(tmpdir(), 'dozer-queue-'))
    dirs.push(d)
    expect(loadRepo(d).errors.join('\n')).toContain('STATUS.md')
  })
})

function copyFixture(): string {
  const d = mkdtempSync(join(tmpdir(), 'dozer-queue-'))
  dirs.push(d)
  cpSync(FIXTURE, d, { recursive: true })
  return d
}

describe('duplicate ids (decision 118)', () => {
  it('loadRepo reports two spec files with one number, frontmatter or not', () => {
    const d = copyFixture()
    writeFileSync(join(d, '31-other.md'), '# Slice 31\n')
    expect(validate(loadRepo(d))).toContain('31-beta.md: slice number 31 is also used by 31-other.md')
  })

  it('validate reports a part id claimed by two specs', () => {
    const repo: Repo = { specs: [spec('40', { file: '40-a.md' }), spec('41', { parts: ['40'], file: '41-b.md' })], status: rows('40=todo', '41=todo'), claims: [], noFrontmatter: [], errors: [] }
    expect(validate(repo)).toContain('41-b.md: part 40 is also in 40-a.md')
  })

  it('validate reports a STATUS id with two rows', () => {
    const repo: Repo = { specs: [], status: rows('40=todo', '40=done'), claims: [], noFrontmatter: [], errors: [] }
    expect(validate(repo)).toContain('STATUS.md: id 40 has 2 rows')
  })
})

describe('reserveNumber (decision 118)', () => {
  const registry = (): string => {
    const d = mkdtempSync(join(tmpdir(), 'dozer-queue-reg-'))
    dirs.push(d)
    return join(d, 'numbers')
  }

  it('takes the number after the highest spec file or STATUS row and records the title', () => {
    const reg = registry()
    // The fixture's highest id is STATUS row 33, which has no spec file.
    expect(reserveNumber({ slicesDir: FIXTURE, registryDir: reg, title: 'First' })).toBe('34')
    expect(readFileSync(join(reg, '34'), 'utf8')).toBe('First\n')
  })

  it('never hands out a number twice, also when the spec was abandoned', () => {
    const reg = registry()
    expect(reserveNumber({ slicesDir: FIXTURE, registryDir: reg, title: 'A' })).toBe('34')
    expect(reserveNumber({ slicesDir: FIXTURE, registryDir: reg, title: 'B' })).toBe('35')
  })

  it('counts numbers a stale checkout cannot see', () => {
    expect(reserveNumber({ slicesDir: FIXTURE, registryDir: registry(), title: 'A', otherNames: ['50-on-main.md'] })).toBe('51')
  })

  it('ignores 99-after-mvp and skips 99: after 98 comes 100, then 101', () => {
    const d = copyFixture()
    writeFileSync(join(d, '99-after-mvp.md'), '# later\n')
    expect(reserveNumber({ slicesDir: d, registryDir: registry(), title: 'A' })).toBe('34')
    writeFileSync(join(d, '98-last.md'), '# last\n')
    const reg = registry()
    expect(reserveNumber({ slicesDir: d, registryDir: reg, title: 'A' })).toBe('100')
    expect(reserveNumber({ slicesDir: d, registryDir: reg, title: 'B' })).toBe('101')
    writeFileSync(join(d, '101-on-disk.md'), '# three digits\n')
    expect(reserveNumber({ slicesDir: d, registryDir: registry(), title: 'C' })).toBe('102')
  })

  it('refuses to go past 999', () => {
    const d = copyFixture()
    writeFileSync(join(d, '999-last.md'), '# last\n')
    expect(() => reserveNumber({ slicesDir: d, registryDir: registry(), title: 'A' })).toThrow('no free slice number below 1000')
  })
})
