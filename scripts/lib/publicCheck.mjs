// Slice 196: the go-public scan. Read-only: it runs `git` reads and `gh` reads, and writes one report file outside the repository.
// Every match is masked in the report (first 3 characters and ***); a term is only ever named `term #N`.
import { spawn } from 'node:child_process'
import { lstatSync, readFileSync, readlinkSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

// The address pattern bounds the local part and the domain (64 and 255 characters, the limits of an address): an unbounded `+` in
// front of a literal `@` is quadratic on a long run of letters without one, and the history holds minified files and base64 blobs.
export const BUILT_IN_PATTERNS = Object.freeze([
  { name: 'anthropic-key', re: /sk-ant-[A-Za-z0-9_-]{20,}/g },
  { name: 'openai-key', re: /sk-(?!ant-)[A-Za-z0-9_-]{32,}/g },
  { name: 'github-token', re: /(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{22,}/g },
  { name: 'aws-key', re: /AKIA[0-9A-Z]{16}/g },
  { name: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'bearer', re: /Bearer [A-Za-z0-9._~+/-]{20,}=*/g },
  { name: 'email', re: /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,255}\.[A-Za-z]{2,}/g },
  // One or two backslashes: a path in a JSON string is written C:\\Users\\name.
  { name: 'home-path', re: /\/Users\/(?!runner\/|Shared\/)[A-Za-z0-9._-]+|[A-Za-z]:\\{1,2}Users\\{1,2}(?!runneradmin\\)[A-Za-z0-9._-]+/g },
  { name: 'private-ip', re: /\b(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/g }
])

const EMAIL_ALLOWED = ['@users.noreply.github.com', '@anthropic.com', '@example.com', '@example.org', '@example.net', '@test']
function emailIsAllowed(address) {
  const a = address.toLowerCase()
  return a.endsWith('.invalid') || EMAIL_ALLOWED.some((s) => a.endsWith(s))
}

export function loadTerms(text) {
  return String(text)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
}

export function mask(match) {
  return `${[...String(match)].slice(0, 3).join('')}***`
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function findInText(text, patterns, terms) {
  const found = []
  const newlines = []
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) newlines.push(i)
  const lineAt = (index) => {
    let lo = 0
    let hi = newlines.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (newlines[mid] < index) lo = mid + 1
      else hi = mid
    }
    return lo + 1
  }
  const scanWith = (key, re, accept) => {
    // A fresh RegExp each call: a global regex keeps lastIndex between calls.
    const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)
    for (let m = rx.exec(text); m !== null; m = rx.exec(text)) {
      if (m[0] === '') {
        rx.lastIndex += 1
        continue
      }
      if (accept && !accept(m[0])) continue
      found.push({ key, masked: mask(m[0]), line: lineAt(m.index), at: m.index })
    }
  }
  for (const p of patterns) scanWith(p.name, p.re, p.name === 'email' ? (s) => !emailIsAllowed(s) : null)
  terms.forEach((t, i) => {
    if (t !== '') scanWith(`term #${i + 1}`, new RegExp(escapeRegExp(t), 'gi'), null)
  })
  found.sort((a, b) => a.at - b.at)
  return found.map(({ key, masked, line }) => ({ key, masked, line }))
}

// ---- process helpers ----

function exec(cmd, args, { cwd, input, env } = {}) {
  return new Promise((done) => {
    let child
    try {
      child = spawn(cmd, args, { cwd, env: env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'] })
    } catch (e) {
      done({ code: -1, stdout: Buffer.alloc(0), stderr: String(e) })
      return
    }
    const out = []
    const err = []
    child.stdout.on('data', (c) => out.push(c))
    child.stderr.on('data', (c) => err.push(c))
    child.stdin.on('error', () => {})
    child.on('error', (e) => done({ code: -1, stdout: Buffer.concat(out), stderr: String(e.message ?? e) }))
    child.on('close', (code) => done({ code: code ?? -1, stdout: Buffer.concat(out), stderr: Buffer.concat(err).toString('utf8') }))
    child.stdin.end(input ?? '')
  })
}

const GIT_ENV = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' }
const git = (repoRoot, args, input) => exec('git', args, { cwd: repoRoot, input, env: GIT_ENV })

function firstLine(s) {
  return String(s).trim().split(/\r?\n/)[0] ?? ''
}

function makeProgress() {
  let last = 0
  return (section, done, total) => {
    const now = Date.now()
    if (now - last < 1000) return
    last = now
    process.stderr.write(`public-check: ${section} ${done}/${total}\n`)
  }
}

// `gh api --paginate` prints each page's JSON one after the other: [..][..] or {..}{..}.
function jsonValues(text) {
  const values = []
  let depth = 0
  let start = -1
  let inString = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '[' || c === '{') {
      if (depth === 0) start = i
      depth += 1
    } else if (c === ']' || c === '}') {
      depth -= 1
      if (depth === 0 && start !== -1) {
        values.push(JSON.parse(text.slice(start, i + 1)))
        start = -1
      }
    }
  }
  return values
}

function itemsOf(text) {
  const items = []
  for (const v of jsonValues(text)) {
    if (Array.isArray(v)) items.push(...v)
    else if (v && Array.isArray(v.workflow_runs)) items.push(...v.workflow_runs)
  }
  return items
}

// ---- the report ----

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function renderReport({ repo, files, history, authors, ghText, ciLogs, runsToDelete, runsNotRead, logGone, notRead }) {
  const none = '_none_'
  const lines = []
  const add = (...l) => lines.push(...l)
  add(`# Public check ${repo} ${new Date().toISOString()}`, '')
  add('## Summary', '')
  add(`- Files: ${files.length}`, `- History: ${history.length}`, `- Commit authors: ${authors.length}`, `- GitHub text: ${ghText.length}`)
  add(`- CI logs: ${ciLogs.length}`, `- Runs to delete: ${runsToDelete.length}`, `- Runs not read: ${runsNotRead.length}`, `- Log gone: ${logGone}`)
  for (const n of notRead) add(`- INCOMPLETE, not read: ${n}`)
  add('')
  add(`## Files (${files.length})`, '', ...(files.length ? files : [none]), '')
  add(`## History (${history.length})`, '', ...(history.length ? history : [none]), '')
  add(`## Commit authors (${authors.length})`, '', ...(authors.length ? authors : [none]), '')
  add(`## GitHub text (${ghText.length})`, '', ...(ghText.length ? ghText : [none]), '')
  add(`## CI logs (${ciLogs.length})`, '', ...(ciLogs.length ? ciLogs : [none]), '')
  add(`## Runs to delete (${runsToDelete.length})`, '')
  if (runsToDelete.length) add('```sh', ...runsToDelete, '```')
  else add(none)
  add('')
  add(`## Runs not read (${runsNotRead.length})`, '', ...(runsNotRead.length ? runsNotRead : [none]), '')
  add(`## Log gone (${logGone})`, '')
  return `${lines.join('\n')}\n`
}

function groupLine(findings) {
  const counts = new Map()
  for (const f of findings) {
    const k = `${f.key} ${f.masked}`
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  return [...counts].map(([k, n]) => (n === 1 ? k : `${k} x${n}`)).join(', ')
}

// ---- the scan ----

async function readFiles(repoRoot, patterns, terms, progress, incomplete) {
  const list = await git(repoRoot, ['ls-files', '-z'])
  if (list.code !== 0) {
    incomplete(`files (git ls-files: ${firstLine(list.stderr)})`)
    return []
  }
  const paths = list.stdout.toString('utf8').split('\0').filter((p) => p !== '' && !p.includes('\n'))
  const found = []
  for (let i = 0; i < paths.length; i += 400) {
    const batch = paths.slice(i, i + 400)
    const r = await git(repoRoot, ['cat-file', '--batch'], batch.map((p) => `HEAD:${p}\n`).join(''))
    if (r.code !== 0) {
      incomplete(`files (git cat-file: ${firstLine(r.stderr)})`)
      break
    }
    const buf = r.stdout
    let pos = 0
    for (const path of batch) {
      const eol = buf.indexOf(0x0a, pos)
      if (eol === -1) break
      const header = buf.subarray(pos, eol).toString('utf8')
      pos = eol + 1
      const m = /^[0-9a-f]+ (\w+) (\d+)$/.exec(header)
      if (!m) continue
      const size = Number(m[2])
      const body = buf.subarray(pos, pos + size)
      pos += size + 1
      if (m[1] !== 'blob' || body.subarray(0, 8000).includes(0)) continue
      for (const f of findInText(body.toString('utf8'), patterns, terms)) found.push({ path, ...f })
    }
    progress('files', Math.min(i + 400, paths.length), paths.length)
  }
  const byLocation = new Map()
  for (const f of found) {
    const k = `${f.path}:${f.line}`
    if (!byLocation.has(k)) byLocation.set(k, { path: f.path, line: f.line, items: [] })
    byLocation.get(k).items.push(f)
  }
  return [...byLocation.values()]
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line))
    .map((l) => `- ${l.path}:${l.line} ${groupLine(l.items)}`)
}

function readHistory(repoRoot, patterns, terms, progress, total, incomplete) {
  return new Promise((done) => {
    const keys = new Map()
    const authors = new Map()
    let commits = 0
    const child = spawn(
      'git',
      [
        'log', '--remotes=origin', '--tags', '-p', '--no-color', '--no-ext-diff', '--no-textconv',
        '--format=%x01%H%x02%h%x02%cs%x02%ae%x02%ce%x02%B%x03'
      ],
      { cwd: repoRoot, env: GIT_ENV, stdio: ['ignore', 'pipe', 'pipe'] }
    )
    const errText = []
    child.stderr.on('data', (c) => errText.push(c))
    child.on('error', (e) => {
      incomplete(`history (git log: ${firstLine(e.message)})`)
      done({ history: [], authors: [] })
    })
    let cur = null
    let header = ''
    let inHeader = false
    let inHunk = false
    const finish = () => {
      if (!cur) return
      const { meta, message, added } = cur
      const seen = new Set()
      for (const f of [...findInText(message, patterns, terms), ...findInText(added.join('\n'), patterns, terms)]) {
        const k = `${f.key}\t${f.masked}`
        if (seen.has(k)) continue
        seen.add(k)
        const e = keys.get(k) ?? { key: f.key, masked: f.masked, count: 0, newest: meta, oldest: meta }
        e.count += 1
        e.oldest = meta
        keys.set(k, e)
      }
      for (const a of new Set([meta.ae.toLowerCase(), meta.ce.toLowerCase()])) authors.set(a, (authors.get(a) ?? 0) + 1)
      commits += 1
      progress('history', commits, total)
      cur = null
    }
    const startCommit = (text) => {
      const [hash, short, date, ae, ce, ...rest] = text.split('\x02')
      cur = { meta: { hash, short, date, ae, ce }, message: '', added: [] }
      header = rest.join('\x02')
      inHeader = true
      inHunk = false
    }
    const consumeHeader = () => {
      const i = header.indexOf('\x03')
      if (i === -1) return
      cur.message = header.slice(0, i)
      header = ''
      inHeader = false
    }
    // Lines of a commit: first its header and message (up to the line holding \x03), then its diff.
    const feed = (line) => {
      if (!inHeader && line.startsWith('\x01')) {
        finish()
        startCommit(line.slice(1))
        consumeHeader()
      } else if (inHeader) {
        header += `\n${line}`
        consumeHeader()
      } else if (line.startsWith('diff --git')) inHunk = false
      else if (line.startsWith('@@')) inHunk = true
      else if (inHunk && line.startsWith('+')) cur?.added.push(line.slice(1))
    }
    const decoder = new StringDecoder('utf8')
    let rest = ''
    child.stdout.on('data', (chunk) => {
      rest += decoder.write(chunk)
      let nl = rest.indexOf('\n')
      while (nl !== -1) {
        feed(rest.slice(0, nl))
        rest = rest.slice(nl + 1)
        nl = rest.indexOf('\n')
      }
    })
    child.stdout.on('end', () => {
      rest += decoder.end()
      if (rest !== '') feed(rest)
      finish()
    })
    child.on('close', (code) => {
      if (code !== 0) incomplete(`history (git log: ${firstLine(Buffer.concat(errText).toString('utf8')) || `exit ${code}`})`)
      const history = [...keys.values()]
        .sort((a, b) => b.count - a.count || (a.key + a.masked < b.key + b.masked ? -1 : 1))
        .map(
          (e) =>
            `- ${e.key} ${e.masked}: ${plural(e.count, 'commit')}, first ${e.oldest.short} ${e.oldest.date}, last ${e.newest.short} ${e.newest.date}`
        )
      const list = [...authors]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .map(([a, n]) => `- ${mask(a)}: ${plural(n, 'commit')}`)
      done({ history, authors: list })
    })
  })
}

async function ghApiItems(gh, path, incomplete) {
  const r = await exec(gh, ['api', path, '--paginate'])
  if (r.code !== 0) {
    incomplete(`${path.split('?')[0]} (${firstLine(r.stderr)})`)
    return []
  }
  try {
    return itemsOf(r.stdout.toString('utf8'))
  } catch (e) {
    incomplete(`${path.split('?')[0]} (unreadable answer)`)
    return []
  }
}

async function readGithubText(gh, repo, patterns, terms, progress, incomplete) {
  const per = 'per_page=100'
  const sources = [
    [`repos/${repo}/issues?state=all&${per}`, ['title', 'body']],
    [`repos/${repo}/issues/comments?${per}`, ['body']],
    [`repos/${repo}/pulls/comments?${per}`, ['body']],
    [`repos/${repo}/comments?${per}`, ['body']],
    [`repos/${repo}/releases?${per}`, ['name', 'body']]
  ]
  const byUrl = new Map()
  const scanItem = (item, fields) => {
    const url = typeof item?.html_url === 'string' ? item.html_url : '(no url)'
    for (const field of fields) {
      const v = item?.[field]
      if (typeof v !== 'string' || v === '') continue
      for (const f of findInText(v, patterns, terms)) {
        if (!byUrl.has(url)) byUrl.set(url, [])
        byUrl.get(url).push(f)
      }
    }
  }
  const prNumbers = []
  let done = 0
  for (const [path, fields] of sources) {
    const items = await ghApiItems(gh, path, incomplete)
    for (const it of items) {
      scanItem(it, fields)
      if (path.includes('/issues?') && it?.pull_request && Number.isInteger(it.number)) prNumbers.push(it.number)
    }
    progress('github-text', (done += 1), sources.length + 1)
  }
  let n = 0
  for (const num of prNumbers) {
    for (const it of await ghApiItems(gh, `repos/${repo}/pulls/${num}/reviews?${per}`, incomplete)) scanItem(it, ['body'])
    progress('github-reviews', (n += 1), prNumbers.length)
  }
  return [...byUrl]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([url, items]) => `- ${url}: ${groupLine(items)}`)
}

async function readCiLogs(gh, repo, patterns, terms, progress, incomplete) {
  const runs = (await ghApiItems(gh, `repos/${repo}/actions/runs?per_page=100`, incomplete)).filter((r) => Number.isInteger(r?.id))
  runs.sort((a, b) => a.id - b.id)
  const ciLogs = []
  const runsToDelete = []
  const runsNotRead = []
  let logGone = 0
  let next = 0
  let done = 0
  const worker = async () => {
    for (;;) {
      const i = next++
      if (i >= runs.length) return
      const run = runs[i]
      // The latest attempt, and every earlier one: a rerun keeps the log of the attempt before it.
      const attempts = Number.isInteger(run.run_attempt) && run.run_attempt > 1 ? run.run_attempt : 1
      const found = []
      for (let n = 1; n <= attempts; n++) {
        const args = ['run', 'view', String(run.id), '-R', repo, ...(n < attempts ? ['--attempt', String(n)] : []), '--log']
        const r = await exec(gh, args)
        if (r.code !== 0) {
          if (/log not found|HTTP 404|HTTP 410/i.test(r.stderr)) logGone += 1
          else runsNotRead.push({ id: run.id, n, line: `- run ${run.id}${attempts > 1 ? ` attempt ${n}` : ''}: ${firstLine(r.stderr)}` })
        } else found.push(...findInText(r.stdout.toString('utf8'), patterns, terms))
      }
      if (found.length) {
        const date = String(run.created_at ?? '').slice(0, 10)
        ciLogs.push({ id: run.id, line: `- run ${run.id} ${run.name ?? ''} ${date}: ${groupLine(found)}` })
        runsToDelete.push({ id: run.id, line: `gh run delete ${run.id} -R ${repo}` })
      }
      progress('ci-logs', (done += 1), runs.length)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, runs.length) }, worker))
  const byId = (a, b) => a.id - b.id || (a.n ?? 0) - (b.n ?? 0)
  return {
    ciLogs: ciLogs.sort(byId).map((x) => x.line),
    runsToDelete: runsToDelete.sort(byId).map((x) => x.line),
    runsNotRead: runsNotRead.sort(byId).map((x) => x.line),
    logGone
  }
}

// Where writeFileSync(out) would land: the folder is resolved with realpath, and a link at the end is followed by hand
// (a link whose target does not exist yet is still a path the write creates).
function writeTarget(out) {
  let target = resolve(out)
  for (let hops = 0; hops < 40; hops++) {
    let dir
    try {
      dir = realpathSync(dirname(target))
    } catch {
      return hops === 0 ? null : target
    }
    const candidate = join(dir, basename(target))
    let st
    try {
      st = lstatSync(candidate)
    } catch {
      return candidate
    }
    if (!st.isSymbolicLink()) return candidate
    target = resolve(dir, readlinkSync(candidate))
  }
  return null
}

function outsideRepo(out, repoRoot) {
  const target = writeTarget(out)
  if (target === null) return { error: 'public-check: the folder of --out does not exist\n', code: 2 }
  const root = realpathSync(repoRoot)
  for (const base of new Set([root, resolve(repoRoot)])) {
    const rel = relative(base, target)
    if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
      return { error: 'public-check: --out must be outside the repository\n', code: 4 }
    }
  }
  return null
}

export async function runPublicCheck(opts) {
  const refusal = outsideRepo(opts.out, opts.repoRoot)
  if (refusal) {
    process.stderr.write(refusal.error)
    return refusal.code
  }
  let terms = []
  if (opts.terms !== undefined) {
    try {
      terms = loadTerms(readFileSync(opts.terms, 'utf8'))
    } catch {
      process.stderr.write('public-check: cannot read the term file\n')
      return 2
    }
  }
  const auth = await exec(opts.gh, ['auth', 'status'])
  if (auth.code !== 0) {
    process.stderr.write('public-check: gh is not installed or not logged in\n')
    return 3
  }

  const patterns = BUILT_IN_PATTERNS
  const progress = makeProgress()
  const notRead = []
  // A part that could not be read is listed in the Summary and on stderr, and the exit code is never 0 for it.
  const incomplete = (what) => {
    notRead.push(what)
    process.stderr.write(`public-check: INCOMPLETE, not read: ${what}\n`)
  }
  const refs = await git(opts.repoRoot, ['for-each-ref', '--count=1', '--format=%(refname)', 'refs/remotes/origin/'])
  const hasOriginRefs = refs.code === 0 && refs.stdout.toString('utf8').trim() !== ''
  const count = await git(opts.repoRoot, ['rev-list', '--count', '--remotes=origin', '--tags'])
  if (count.code !== 0) incomplete(`history (git rev-list: ${firstLine(count.stderr)})`)
  const total = Number.parseInt(count.stdout.toString('utf8'), 10) || 0

  const files = await readFiles(opts.repoRoot, patterns, terms, progress, incomplete)
  if (!hasOriginRefs) incomplete('history (no branch under refs/remotes/origin: run git fetch origin first)')
  const { history, authors } = await readHistory(opts.repoRoot, patterns, terms, progress, total, incomplete)
  const ghText = await readGithubText(opts.gh, opts.repo, patterns, terms, progress, incomplete)
  const ci = opts.skipCiLogs
    ? { ciLogs: [], runsToDelete: [], runsNotRead: [], logGone: 0 }
    : await readCiLogs(opts.gh, opts.repo, patterns, terms, progress, incomplete)

  writeFileSync(opts.out, renderReport({ repo: opts.repo, files, history, authors, ghText, notRead, ...ci }))
  const found = files.length + history.length + ghText.length + ci.ciLogs.length
  return found > 0 || notRead.length > 0 || ci.runsNotRead.length > 0 ? 1 : 0
}
