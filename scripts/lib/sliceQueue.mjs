// The queue engine of the dev loop (slice 26a): frontmatter, STATUS rows, validation and the next parts to start.
// Pure functions except loadRepo (reads files) and reserveNumber (claims a number). Plain Node ESM, no dependency beyond node:fs and node:path.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** @typedef {{ slice: string, title: string, parts: string[], depends: string[], notWith: string[],
 *              owns: Record<string,string[]>, edits: Record<string,string[]>, file: string }} SliceSpec */
/** @typedef {{ id: string, state: 'todo'|'ready'|'in_progress'|'review'|'done'|'blocked'|'other', raw: string }} StatusRow */
/** @typedef {{ specs: SliceSpec[], status: StatusRow[], claims: StatusRow[], noFrontmatter: string[], errors: string[] }} Repo */

/** Files every slice may touch under the README one-line rules: exempt from the parallel-overlap check. */
export const SHARED_FILES = Object.freeze([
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

const ID = /^\d{2,3}[a-z]?$/
const RUNNABLE = new Set(['todo', 'ready'])

/** The slice number of a part id, a STATUS id or a spec file name: its leading digits (2 or 3, decision 118). */
const sliceOf = (id) => /^\d+/.exec(id)?.[0] ?? ''

/** Split a comma list; commas inside {a,b} belong to the glob and do not split. Empty entries are dropped. */
function splitList(value) {
  const out = []
  let depth = 0
  let cur = ''
  for (const ch of value) {
    if (ch === '{') depth++
    else if (ch === '}') depth = Math.max(0, depth - 1)
    if (ch === ',' && depth === 0) {
      out.push(cur)
      cur = ''
    } else cur += ch
  }
  out.push(cur)
  return out.map((s) => s.trim()).filter((s) => s !== '')
}

/**
 * @param {string} text
 * @param {string} fileName e.g. `17-right-panel.md`
 * @returns {{ spec: SliceSpec|null, errors: string[] }} null spec and no error when the file has no frontmatter
 */
export function parseFrontmatter(text, fileName) {
  const lines = text.split('\n').map((l) => l.replace(/\r$/, ''))
  if (lines[0]?.trimEnd() !== '---') return { spec: null, errors: [] }
  const close = lines.findIndex((l, i) => i > 0 && l.trimEnd() === '---')
  if (close < 0) return { spec: null, errors: [`${fileName}: frontmatter is not closed (no second --- line)`] }

  /** @type {string[]} */
  const errors = []
  const err = (msg) => errors.push(`${fileName}: ${msg}`)
  /** @type {Map<string,string>} */
  const kv = new Map()
  for (let i = 1; i < close; i++) {
    const line = lines[i] ?? ''
    if (line.trim() === '') continue
    const colon = line.indexOf(':')
    if (colon < 0) {
      err(`line ${i + 1}: not a "key: value" line`)
      continue
    }
    const key = line.slice(0, colon).trim()
    const value = line.slice(colon + 1).trim()
    const known = ['slice', 'title', 'parts', 'depends', 'notWith'].includes(key) || /^(owns|edits)\.[^.]+$/.test(key)
    if (!known) {
      err(`unknown key "${key}"`)
      continue
    }
    if (kv.has(key)) {
      err(`duplicate key "${key}"`)
      continue
    }
    kv.set(key, value)
  }

  const ids = (key, value) => {
    const list = splitList(value)
    for (const id of list) if (!ID.test(id)) err(`${key}: malformed id "${id}"`)
    return list
  }

  const nn = /^(\d{2,3})-/.exec(fileName)?.[1]
  const slice = kv.get('slice')
  if (slice === undefined) err('missing required key "slice"')
  else if (!/^\d{2,3}$/.test(slice)) err(`slice: malformed id "${slice}"`)
  else if (slice !== nn) err(`slice ${slice} does not match file name ${fileName}`)
  const title = kv.get('title')
  if (!title) err('missing required key "title"')

  const parts = kv.has('parts') ? ids('parts', kv.get('parts') ?? '') : slice && /^\d{2,3}$/.test(slice) ? [slice] : []
  if (kv.has('parts') && parts.length === 0) err('parts: empty list')
  if (new Set(parts).size !== parts.length) err('parts: duplicate part id')
  const depends = ids('depends', kv.get('depends') ?? '')
  const notWith = ids('notWith', kv.get('notWith') ?? '')

  /** @type {Record<string,string[]>} */
  const owns = {}
  /** @type {Record<string,string[]>} */
  const edits = {}
  for (const [key, value] of kv) {
    const m = /^(owns|edits)\.(.+)$/.exec(key)
    if (!m) continue
    const [, kind, part] = m
    if (!part || !ID.test(part)) {
      err(`${key}: malformed id "${part}"`)
      continue
    }
    if (!parts.includes(part)) {
      err(`${key}: ${part} is not in parts`)
      continue
    }
    ;(kind === 'owns' ? owns : edits)[part] = splitList(value)
  }
  for (const part of parts) if (!(part in owns)) err(`missing owns.${part}`)

  if (errors.length > 0 || slice === undefined || title === undefined) return { spec: null, errors }
  return { spec: { slice, title, parts, depends, notWith, owns, edits, file: fileName }, errors }
}

/**
 * @param {string} markdown
 * @returns {StatusRow[]} one per table row whose first cell starts with an id
 */
export function parseStatus(markdown) {
  /** @type {StatusRow[]} */
  const rows = []
  for (const line of markdown.split('\n')) {
    if (!line.trimStart().startsWith('|')) continue
    const cells = line.trim().replace(/^\|/, '').split('|')
    const id = /^\s*(\d{2,3}[a-z]?)\b/.exec(cells[0] ?? '')?.[1]
    if (!id) continue
    const raw = (cells[1] ?? '').trim()
    const word = /^[a-z]+/.exec(raw.toLowerCase())?.[0] ?? ''
    const state =
      word === 'todo' || word === 'ready' || word === 'done' || word === 'review' || word === 'blocked'
        ? word
        : word === 'in'
          ? 'in_progress'
          : 'other'
    rows.push({ id, state, raw })
  }
  return rows
}

/** Rows of a slice (id starts with the two digits). */
const rowsOfSlice = (status, slice) => status.filter((r) => sliceOf(r.id) === slice)

/**
 * @param {string} slicesDir
 * @param {string|null} [claimsMarkdown] the text of claims.md (slice 181); null or undefined means no claims
 * @returns {Repo}
 */
export function loadRepo(slicesDir, claimsMarkdown = null) {
  /** @type {Repo} */
  const repo = { specs: [], status: [], claims: [], noFrontmatter: [], errors: [] }
  if (claimsMarkdown) repo.claims = parseStatus(claimsMarkdown)
  const statusFile = join(slicesDir, 'STATUS.md')
  if (existsSync(statusFile)) repo.status = parseStatus(readFileSync(statusFile, 'utf8'))
  else repo.errors.push(`STATUS.md: not found in ${slicesDir}`)
  let names = []
  try {
    names = readdirSync(slicesDir)
  } catch {
    repo.errors.push(`${slicesDir}: cannot read the slices folder`)
  }
  const specFiles = names.filter((n) => /^\d{2,3}-.*\.md$/.test(n) && !n.startsWith('99-')).sort()
  // Decision 118: a number is one slice. Checked on file names, so a spec without frontmatter counts too.
  for (const nn of new Set(specFiles.map(sliceOf))) {
    const [first, ...others] = specFiles.filter((n) => sliceOf(n) === nn)
    if (others.length > 0) repo.errors.push(`${first}: slice number ${nn} is also used by ${others.join(', ')}`)
  }
  for (const name of specFiles) {
    const { spec, errors } = parseFrontmatter(readFileSync(join(slicesDir, name), 'utf8'), name)
    repo.errors.push(...errors)
    if (spec) repo.specs.push(spec)
    else if (errors.length === 0) {
      const rows = rowsOfSlice(repo.status, sliceOf(name))
      const done = rows.length > 0 && rows.every((r) => r.state === 'done')
      if (!done) repo.noFrontmatter.push(name)
    }
  }
  return repo
}

/** The state of the row that stands for a part, or null: its own row; a single-part slice may use the slice id row. */
function rowOfPart(repo, partId) {
  const exact = repo.status.find((r) => r.id === partId)
  if (exact) return exact
  const spec = repo.specs.find((s) => s.parts.includes(partId))
  if (spec && spec.parts.length === 1) return repo.status.find((r) => r.id === spec.slice) ?? null
  return null
}

/** The row that decides a main row's state (slice 181, P2): a claims line when the main row is todo or ready, else the main row. */
function overlay(repo, row) {
  if (!row || !RUNNABLE.has(row.state)) return row
  return repo.claims.find((c) => c.id === row.id) ?? row
}

/**
 * The effective row of a part: its main row, or the claims line that lays over it when that row is todo or ready.
 * A done (or review, blocked, other) main row always wins. Null when the part has no main row.
 * @param {Repo} repo
 * @param {string} partId
 * @returns {StatusRow|null}
 */
export function effectiveRow(repo, partId) {
  return overlay(repo, rowOfPart(repo, partId)) ?? null
}

/** @returns {{ done: boolean, state: string }|null} null when the id is unknown */
function stateOfId(repo, id) {
  if (/^\d{2,3}$/.test(id)) {
    const rows = rowsOfSlice(repo.status, id).map((r) => overlay(repo, r))
    const open = rows.find((r) => r.state !== 'done')
    if (open) return { done: false, state: open.state }
    // A part of a spec of this slice without a row of its own is not done either.
    for (const s of repo.specs.filter((x) => x.slice === id)) {
      const missing = s.parts.find((p) => !effectiveRow(repo, p))
      if (missing) return { done: false, state: 'missing' }
    }
    return rows.length > 0 ? { done: true, state: 'done' } : null
  }
  const row = effectiveRow(repo, id)
  return row ? { done: row.state === 'done', state: row.state } : null
}

const allPartIds = (repo) => repo.specs.flatMap((s) => s.parts)

function knownIds(repo) {
  const ids = new Set(allPartIds(repo))
  for (const r of repo.status) {
    ids.add(r.id)
    ids.add(sliceOf(r.id))
  }
  for (const s of repo.specs) ids.add(s.slice)
  return ids
}

/** The part a depends entry points at, for the cycle graph: a part id, or every part of a slice id. */
function depTargets(repo, entry) {
  if (/^\d{2,3}$/.test(entry)) return repo.specs.filter((s) => s.slice === entry).flatMap((s) => s.parts)
  return allPartIds(repo).includes(entry) ? [entry] : []
}

function findCycles(repo) {
  /** @type {Map<string,string[]>} */
  const edges = new Map()
  /** @type {Map<string,SliceSpec>} */
  const specOf = new Map()
  for (const s of repo.specs) {
    s.parts.forEach((p, i) => {
      specOf.set(p, s)
      const out = i === 0 ? s.depends.flatMap((d) => depTargets(repo, d)) : [s.parts[i - 1]]
      edges.set(p, out.filter((x) => x !== undefined))
    })
  }
  const found = []
  const seenCycles = new Set()
  const state = new Map() // 1 = on the stack, 2 = finished
  const stack = []
  const visit = (node) => {
    state.set(node, 1)
    stack.push(node)
    for (const next of edges.get(node) ?? []) {
      if (state.get(next) === 1) {
        const cycle = [...stack.slice(stack.indexOf(next)), next]
        const key = [...new Set(cycle)].sort().join(',')
        if (!seenCycles.has(key)) {
          seenCycles.add(key)
          found.push({ cycle, file: specOf.get(cycle[0] ?? '')?.file ?? '' })
        }
      } else if (!state.has(next)) visit(next)
    }
    stack.pop()
    state.set(node, 2)
  }
  for (const node of [...edges.keys()].sort()) if (!state.has(node)) visit(node)
  return found
}

/**
 * @param {Repo} repo
 * @returns {string[]} one line per error, prefixed with the file
 */
export function validate(repo) {
  const errors = [...repo.errors]
  const known = knownIds(repo)
  /** @type {Map<string,string>} */
  const partOwner = new Map()
  for (const s of repo.specs) {
    for (const p of s.parts) {
      const owner = partOwner.get(p)
      if (owner) errors.push(`${s.file}: part ${p} is also in ${owner}`)
      else partOwner.set(p, s.file)
    }
  }
  for (const id of new Set(repo.status.map((r) => r.id))) {
    const count = repo.status.filter((r) => r.id === id).length
    if (count > 1) errors.push(`STATUS.md: id ${id} has ${count} rows`)
  }
  for (const c of repo.claims) {
    if (!repo.status.some((r) => r.id === c.id)) errors.push(`claims.md: part ${c.id} has no STATUS row`)
  }
  for (const s of repo.specs) {
    for (const p of s.parts) if (!rowOfPart(repo, p)) errors.push(`${s.file}: part ${p} has no STATUS row`)
    for (const d of s.depends) if (!known.has(d)) errors.push(`${s.file}: depends on unknown id ${d}`)
    for (const n of s.notWith) if (!known.has(n)) errors.push(`${s.file}: notWith unknown id ${n}`)
  }
  for (const { cycle, file } of findCycles(repo)) errors.push(`${file}: dependency cycle ${cycle.join(' → ')}`)
  for (const file of repo.noFrontmatter) {
    const rows = rowsOfSlice(repo.status, sliceOf(file))
    if (rows.some((r) => RUNNABLE.has(r.state))) errors.push(`${file}: open spec without frontmatter has a runnable row`)
  }
  return errors
}

/**
 * Claim the next free slice number (decision 118). The claim is a file created with `wx`: of two sessions that want one
 * number the file system lets exactly one win, and the other moves on. A number is never reused, so an abandoned spec
 * leaves a gap, which is harmless.
 * @param {{ slicesDir: string, registryDir: string, title: string, otherNames?: string[] }} opts otherNames: spec file
 *   names a stale checkout cannot see, e.g. those on main
 * @returns {string} the number: two digits up to 98, then three (100 to 999); 99 stays the after-MVP placeholder
 */
export function reserveNumber({ slicesDir, registryDir, title, otherNames = [] }) {
  mkdirSync(registryDir, { recursive: true })
  const statusFile = join(slicesDir, 'STATUS.md')
  const statusIds = existsSync(statusFile) ? parseStatus(readFileSync(statusFile, 'utf8')).map((r) => r.id) : []
  const used = [...readdirSync(slicesDir), ...otherNames, ...readdirSync(registryDir), ...statusIds]
    .map((name) => /^(\d{2,3})(?:[a-z]?$|-.*\.md$)/.exec(name)?.[1])
    .filter((nn) => nn !== undefined && nn !== '99')
    .map(Number)
  for (let n = Math.max(0, ...used) + 1; n < 1000; n++) {
    if (n === 99) continue
    const nn = String(n).padStart(2, '0')
    try {
      writeFileSync(join(registryDir, nn), `${title}\n`, { flag: 'wx' })
      return nn
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e
    }
  }
  throw new Error('no free slice number below 1000')
}

/** The literal prefix of a glob: the path up to the first * ? { or [, without a trailing slash. */
function literalPrefix(glob) {
  const i = glob.search(/[*?{[]/)
  if (i < 0) return glob
  return glob.slice(0, i).replace(/\/+$/, '')
}

/**
 * Conservative on purpose: false positives only serialise work.
 * @param {string} a
 * @param {string} b
 */
export function globsOverlap(a, b) {
  const pa = literalPrefix(a)
  const pb = literalPrefix(b)
  return pa.startsWith(pb) || pb.startsWith(pa)
}

/** Does a notWith entry (part id or slice id) name this part? */
const entryNames = (entry, partId) => entry === partId || entry === sliceOf(partId)

/** The current date in UTC as YYYY-MM-DD. */
const utcToday = () => new Date().toISOString().slice(0, 10)

/** Claim lines older than this many calendar days are free again (decision 1533). */
const STALE_DAYS = 2

/**
 * @param {Repo} repo
 * @param {{ running?: string[], limit?: number, today?: string, slice?: string }} [opts] slice: only the parts of this slice
 *   are candidates (decision 2752); running parts of other slices still hold them back
 * @returns {{ start: string[], waiting: { id: string, reason: string }[], stale: { id: string, who: string, since: string }[] }}
 */
export function nextParts(repo, { running = [], limit = 1, today = utcToday(), slice = '' } = {}) {
  /** @type {Map<string,{ id: string, spec: SliceSpec, index: number }>} */
  const index = new Map()
  for (const s of repo.specs) s.parts.forEach((p, i) => index.set(p, { id: p, spec: s, index: i }))
  const touched = (c) =>
    [...(c.spec.owns[c.id] ?? []), ...(c.spec.edits[c.id] ?? [])].filter((p) => !SHARED_FILES.includes(p))

  const candidates = [...index.values()]
    .filter((c) => {
      if (running.includes(c.id)) return false
      if (slice && c.spec.slice !== slice) return false
      const row = effectiveRow(repo, c.id)
      return row !== null && (RUNNABLE.has(row.state) || isStaleClaim(row, today))
    })
    .sort((a, b) => Number(a.spec.slice) - Number(b.spec.slice) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const others = running.map((id) => index.get(id)).filter((x) => x !== undefined)
  const start = []
  const waiting = []
  const chosen = []
  const stale = []

  for (const c of candidates) {
    const reason = firstFailure(c, [...others, ...chosen])
    if (reason) waiting.push({ id: c.id, reason })
    else if (running.length + start.length >= limit) waiting.push({ id: c.id, reason: 'limit reached' })
    else {
      start.push(c.id)
      chosen.push(c)
    }
    const eff = effectiveRow(repo, c.id)
    const claim = parseClaim(eff?.raw ?? '')
    if (claim && eff && isStaleClaim(eff, today)) stale.push({ id: c.id, who: claim.who, since: claim.since })
  }
  return { start, waiting, stale }

  function firstFailure(c, against) {
    if (c.index === 0) {
      for (const d of c.spec.depends) {
        const st = stateOfId(repo, d)
        if (!st || !st.done) return `depends on ${d} (${st?.state ?? 'unknown'})`
      }
    } else {
      const prev = c.spec.parts[c.index - 1] ?? ''
      const st = stateOfId(repo, prev)
      if (!st || !st.done) return `after ${prev} (${st?.state ?? 'missing'})`
    }
    // A running id without a loaded spec is still known by its id: the candidate's own notWith applies to it.
    for (const id of running) {
      if (c.spec.notWith.some((e) => entryNames(e, id))) return `not with ${id} (running)`
    }
    for (const o of against) {
      if (c.spec.notWith.some((e) => entryNames(e, o.id)) || o.spec.notWith.some((e) => entryNames(e, c.id)))
        return `not with ${o.id} (running)`
    }
    const mine = touched(c)
    for (const o of against) {
      for (const theirs of touched(o)) if (mine.some((m) => globsOverlap(m, theirs))) return `overlaps ${o.id} on ${theirs}`
    }
    return null
  }
}

// ---- Claims (slice 132a, decisions 1532-1544; slice 181: the lines live in claims.md on slice-claims): one dated line per part.

const CLAIM_RE = /^in progress \(since (\d{4}-\d{2}-\d{2}), ([^,]+), branch ([^)]+)\)/

/**
 * @param {string} raw the state cell of a STATUS row
 * @returns {{ since: string, who: string, branch: string }|null}
 */
export function parseClaim(raw) {
  const m = CLAIM_RE.exec(raw)
  return m ? { since: m[1] ?? '', who: m[2] ?? '', branch: m[3] ?? '' } : null
}

const DAY_MS = 86400000
const dayNumber = (ymd) => Date.parse(`${ymd}T00:00:00Z`) / DAY_MS

/**
 * True when the row is a dated claim and `today` is at least 2 calendar days after `since`. Undated or blocked rows never are.
 * @param {StatusRow} row
 * @param {string} today YYYY-MM-DD, UTC
 */
export function isStaleClaim(row, today) {
  if (row.state !== 'in_progress') return false
  const claim = parseClaim(row.raw)
  if (!claim) return false
  return dayNumber(today) - dayNumber(claim.since) >= STALE_DAYS
}

// ---- The claims file (slice 181): claims.md on the branch slice-claims, one line per claimed or blocked part.

const CLAIMS_HEADER = [
  '# Slice claims',
  '',
  "Written only by node scripts/slice-queue.mjs claim, release, unblock and claims-init (slice 181). A part's state is its row in docs/slices/STATUS.md on main, unless that row is todo or ready and a line here names the part.",
  '',
  '| Part | State |',
  '|---|---|',
  ''
].join('\n')

/**
 * Part ids by the number, then by the letter: 99 < 151 < 151a < 151b < 154c < 180a.
 * @param {string} a
 * @param {string} b
 */
export function comparePartIds(a, b) {
  const split = (id) => {
    const m = /^(\d+)([a-z]*)$/.exec(id)
    return m ? [Number(m[1]), m[2] ?? ''] : [Number.MAX_SAFE_INTEGER, id]
  }
  const [na, la] = split(a)
  const [nb, lb] = split(b)
  return na - nb || (la < lb ? -1 : la > lb ? 1 : 0)
}

/**
 * @param {string} markdown claims.md
 * @returns {StatusRow[]}
 */
export function parseClaims(markdown) {
  return parseStatus(markdown)
}

/**
 * The exact text of claims.md for these lines, sorted by part id.
 * @param {{ id: string, raw: string }[]} rows
 */
export function renderClaims(rows) {
  const seen = new Set()
  for (const r of rows) {
    if (seen.has(r.id)) throw new Error(`duplicate part ${r.id}`)
    seen.add(r.id)
  }
  const sorted = [...rows].sort((x, y) => comparePartIds(x.id, y.id))
  return CLAIMS_HEADER + sorted.map((r) => `| ${r.id} | ${r.raw} |\n`).join('')
}

/**
 * The lines claims-init writes: every in progress or blocked row of STATUS.md, raw as is, sorted by part id.
 * @param {string} statusMarkdown
 * @returns {{ id: string, raw: string }[]}
 */
export function claimsFromStatus(statusMarkdown) {
  return parseStatus(statusMarkdown)
    .filter((r) => r.state === 'in_progress' || r.state === 'blocked')
    .map((r) => ({ id: r.id, raw: r.raw }))
    .sort((x, y) => comparePartIds(x.id, y.id))
}

/**
 * The common ground of claim, release and unblock: the main row, the claims line, the effective row.
 * @returns {null | { rowId: string, main: StatusRow, line: StatusRow|undefined, effective: StatusRow, lines: StatusRow[], mainRows: StatusRow[] }}
 */
function situation(claimsMarkdown, statusMarkdown, specs, id) {
  const rowId = resolveRowId(statusMarkdown, specs, id)
  const mainRows = parseStatus(statusMarkdown)
  const main = mainRows.find((r) => r.id === rowId)
  if (!main) return null
  const lines = parseClaims(claimsMarkdown)
  const line = lines.find((r) => r.id === rowId)
  const effective = RUNNABLE.has(main.state) && line ? line : main
  return { rowId, main, line, effective, lines, mainRows }
}

/** The new claims.md: `rowId` set to `raw` (or removed when null), and the lines of parts that are done on main dropped (P10). */
function writeLines(sit, raw) {
  const done = new Set(sit.mainRows.filter((r) => r.state === 'done').map((r) => r.id))
  const kept = sit.lines.filter((r) => r.id !== sit.rowId && !done.has(r.id)).map((r) => ({ id: r.id, raw: r.raw }))
  if (raw !== null) kept.push({ id: sit.rowId, raw })
  return renderClaims(kept)
}

/**
 * @param {string} claims claims.md
 * @param {string} status STATUS.md on main
 * @param {SliceSpec[]} specs
 * @param {string} id part id
 * @param {{ who: string, branch: string, today: string }} opts
 */
export function claimInClaims(claims, status, specs, id, { who, branch, today }) {
  const sit = situation(claims, status, specs, id)
  if (!sit) return { ok: false, reason: 'unknown', cell: '' }
  const taken = { ok: false, reason: 'taken', cell: sit.effective.raw }
  if (!RUNNABLE.has(sit.main.state)) return taken
  const line = sit.line
  if (line) {
    if (line.state !== 'in_progress') return taken
    const mine = parseClaim(line.raw)
    const free = isStaleClaim(line, today) || (mine !== null && mine.who === who && mine.branch === branch)
    if (!free) return taken
  }
  const cell = `in progress (since ${today}, ${who}, branch ${branch})`
  return { ok: true, markdown: writeLines(sit, cell), line: cell }
}

/**
 * @param {string} claims claims.md
 * @param {string} status STATUS.md on main
 * @param {SliceSpec[]} specs
 * @param {string} id part id
 * @param {{ who: string, blocked?: string, force?: boolean }} opts
 */
export function releaseInClaims(claims, status, specs, id, { who, blocked, force = false }) {
  const sit = situation(claims, status, specs, id)
  if (!sit) return { ok: false, reason: 'unknown', cell: '' }
  const claim = sit.effective === sit.line && sit.effective.state === 'in_progress' ? parseClaim(sit.effective.raw) : null
  if (!claim) return { ok: false, reason: 'not-claimed', cell: sit.effective.raw }
  if (claim.who !== who && !force) return { ok: false, reason: 'not-owner', cell: sit.effective.raw, who: claim.who }
  const cell = blocked !== undefined && blocked !== '' ? `blocked (${blocked})` : null
  return { ok: true, markdown: writeLines(sit, cell), cell: cell ?? 'todo' }
}

/**
 * Free a blocked part: its claims line goes. Anyone may; an in progress claim is not touched.
 * @param {string} claims claims.md
 * @param {string} status STATUS.md on main
 * @param {SliceSpec[]} specs
 * @param {string} id part id
 */
export function unblockInClaims(claims, status, specs, id) {
  const sit = situation(claims, status, specs, id)
  if (!sit) return { ok: false, reason: 'unknown', cell: '' }
  if (sit.effective !== sit.line || sit.effective.state !== 'blocked') return { ok: false, reason: 'not-blocked', cell: sit.effective.raw }
  return { ok: true, markdown: writeLines(sit, null), cell: 'todo' }
}

/**
 * The STATUS row id a part id stands for, by rowOfPart's rule: the row of that id, else the slice row of a single-part slice.
 * @param {string} markdown STATUS.md
 * @param {SliceSpec[]} specs
 * @param {string} id part id
 * @returns {string} the id of the STATUS row the part stands for (the input when nothing matches)
 */
export function resolveRowId(markdown, specs, id) {
  const rows = parseStatus(markdown)
  if (rows.some((r) => r.id === id)) return id
  const spec = specs.find((s) => s.parts.includes(id))
  if (spec && spec.parts.length === 1 && rows.some((r) => r.id === spec.slice)) return spec.slice
  return id
}
