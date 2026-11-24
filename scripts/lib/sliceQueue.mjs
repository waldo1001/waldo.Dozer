// The queue engine of the dev loop (slice 26a): frontmatter, STATUS rows, validation and the next parts to start.
// Pure functions except loadRepo (reads files) and reserveNumber (claims a number). Plain Node ESM, no dependency beyond node:fs and node:path.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** @typedef {{ slice: string, title: string, parts: string[], depends: string[], notWith: string[],
 *              owns: Record<string,string[]>, edits: Record<string,string[]>, file: string }} SliceSpec */
/** @typedef {{ id: string, state: 'todo'|'ready'|'in_progress'|'review'|'done'|'blocked'|'other', raw: string }} StatusRow */
/** @typedef {{ specs: SliceSpec[], status: StatusRow[], noFrontmatter: string[], errors: string[] }} Repo */

/** Files every slice may touch under the README one-line rules: exempt from the parallel-overlap check. */
export const SHARED_FILES = Object.freeze([
  'src/shared/contracts.ts',
  'src/main/ipc/index.ts',
  'src/shared/ipc.ts',
  'docs/slices/STATUS.md',
  'DECISIONS.md',
  'docs/SDK-FACTS.md',
  'README.md',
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
 * @returns {Repo}
 */
export function loadRepo(slicesDir) {
  /** @type {Repo} */
  const repo = { specs: [], status: [], noFrontmatter: [], errors: [] }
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

/** @returns {{ done: boolean, state: string }|null} null when the id is unknown */
function stateOfId(repo, id) {
  if (/^\d{2,3}$/.test(id)) {
    const rows = rowsOfSlice(repo.status, id)
    const open = rows.find((r) => r.state !== 'done')
    if (open) return { done: false, state: open.state }
    // A part of a spec of this slice without a row of its own is not done either.
    for (const s of repo.specs.filter((x) => x.slice === id)) {
      const missing = s.parts.find((p) => !rowOfPart(repo, p))
      if (missing) return { done: false, state: 'missing' }
    }
    return rows.length > 0 ? { done: true, state: 'done' } : null
  }
  const row = rowOfPart(repo, id)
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

/**
 * @param {Repo} repo
 * @param {{ running?: string[], limit?: number }} [opts]
 * @returns {{ start: string[], waiting: { id: string, reason: string }[] }}
 */
export function nextParts(repo, { running = [], limit = 1 } = {}) {
  /** @type {Map<string,{ id: string, spec: SliceSpec, index: number }>} */
  const index = new Map()
  for (const s of repo.specs) s.parts.forEach((p, i) => index.set(p, { id: p, spec: s, index: i }))
  const touched = (c) =>
    [...(c.spec.owns[c.id] ?? []), ...(c.spec.edits[c.id] ?? [])].filter((p) => !SHARED_FILES.includes(p))

  const candidates = [...index.values()]
    .filter((c) => !running.includes(c.id) && RUNNABLE.has(rowOfPart(repo, c.id)?.state ?? ''))
    .sort((a, b) => Number(a.spec.slice) - Number(b.spec.slice) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const others = running.map((id) => index.get(id)).filter((x) => x !== undefined)
  const start = []
  const waiting = []
  const chosen = []

  for (const c of candidates) {
    const reason = firstFailure(c, [...others, ...chosen])
    if (reason) waiting.push({ id: c.id, reason })
    else if (running.length + start.length >= limit) waiting.push({ id: c.id, reason: 'limit reached' })
    else {
      start.push(c.id)
      chosen.push(c)
    }
  }
  return { start, waiting }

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
