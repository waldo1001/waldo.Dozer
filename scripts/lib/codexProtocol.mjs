/**
 * Slice 227 (decisions 2605, 2615): the pin of the Codex app-server protocol types and the check against it.
 * `scripts/codex-protocol.mjs` is the command; everything it needs from outside (binary, folders, env builder, log) is passed in.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, posix, relative, sep } from 'node:path'

export const GENERATE_MS = 120_000
export const DIFF_LINES = 400
/** Where the method names in use are read from: the account code and the session code (2615 as amended by waldo, 2026-12-23). */
export const SOURCE_DIRS = ['src/main/codex', 'src/main/sessions/codex']
/** Single files outside those folders that call the protocol: the archive replay reads `thread/read` (waldo, 2026-12-23). */
export const SOURCE_FILES = ['src/main/archive/codexReplay.ts']
export const USAGE = 'usage: node scripts/codex-protocol.mjs generate --out <dir> | pin | check'

/** The four unions of the generated tree: which types a method name stands for. Requests also have a response. */
const UNIONS = { 'ClientRequest.ts': true, 'ServerRequest.ts': true, 'ServerNotification.ts': false, 'ClientNotification.ts': false }
/** Requests without params: the generated tree does not say what they answer. A new one fails in `scopeOf` until it is listed. */
const RESPONSE_WITHOUT_PARAMS = { 'account/logout': 'LogoutAccountResponse', 'config/mcpServer/reload': 'McpServerRefreshResponse' }

const sorted = (list) => [...list].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))

export function compareTrees(before, after) {
  return {
    added: sorted(Object.keys(after).filter((path) => !(path in before))),
    removed: sorted(Object.keys(before).filter((path) => !(path in after))),
    changed: sorted(Object.keys(before).filter((path) => path in after && before[path] !== after[path]))
  }
}

export function hashLines(hashes) {
  return sorted(Object.keys(hashes)).map((path) => `${hashes[path]}  ${path}\n`).join('')
}

export function parseHashLines(text) {
  return Object.fromEntries(text.split('\n').filter(Boolean).map((line) => [line.slice(line.indexOf('  ') + 2).trim(), line.slice(0, line.indexOf('  '))]))
}

/** Every string literal of the sources. Too many is harmless: only protocol method names are used. */
export function literalsOf(texts) {
  return texts.flatMap((text) => [...text.matchAll(/(['"`])([A-Za-z][\w/]*)\1/g)].map((m) => m[2]))
}

/** The file `from` imports the type from, or undefined. */
function importPath(text, from, type) {
  const found = new RegExp(`import type \\{ ${type} \\} from "(\\.[^"]+)"`).exec(text)
  return found ? `${posix.join(posix.dirname(from), found[1])}.ts` : undefined
}

/** `files`: relative path (with `/`) to text. `names`: candidate method names. */
export function scopeOf(files, names) {
  const byName = new Map(Object.keys(files).map((path) => [posix.basename(path, '.ts'), path]))
  const used = new Set(names)
  const found = new Set()
  const queue = []
  for (const [union, request] of Object.entries(UNIONS)) {
    const members = (files[union] ?? '').matchAll(/"method": "([^"]+)"(?:, id: RequestId)?(?:, (?:"params"|params\??): (\w+))?/g)
    for (const [, method, params] of members) {
      if (!used.has(method)) continue
      found.add(method)
      const type = params && params !== 'undefined' ? params : undefined
      // The union's own import says which file: some names exist both at top level and under v2/. The response lies beside it.
      const at = type && (importPath(files[union], union, type) ?? byName.get(type))
      if (at) queue.push(at)
      if (!request) continue
      const name = type ? type.endsWith('Params') && type.replace(/Params$/, 'Response') : RESPONSE_WITHOUT_PARAMS[method]
      const beside = at && name && posix.join(posix.dirname(at), `${name}.ts`)
      const response = beside && beside in files ? beside : byName.get(name)
      if (!response) throw new Error(`no response type for ${method}`)
      queue.push(response)
    }
  }
  const inScope = new Set()
  while (queue.length > 0) {
    const path = queue.pop()
    if (inScope.has(path) || !(path in files)) continue
    inScope.add(path)
    for (const [, from] of files[path].matchAll(/from "(\.[^"]+)"/g)) queue.push(`${posix.join(posix.dirname(path), from)}.ts`)
  }
  return { names: sorted(found), files: sorted(inScope) }
}

function filesUnder(root, dir = root) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? filesUnder(root, path) : [relative(root, path).split(sep).join('/')]
  })
}

const readTree = (root) => Object.fromEntries(filesUnder(root).filter((p) => p.endsWith('.ts')).map((p) => [p, readFileSync(join(root, p), 'utf8')]))
const sha256 = (text) => createHash('sha256').update(text).digest('hex')
const hashTree = (tree) => Object.fromEntries(Object.entries(tree).map(([path, text]) => [path, sha256(text)]))

/**
 * Slice 241 (decisions 2668, 2669): each pinned scope file must be the text its hash says and, while still in the new scope (it is
 * then in `generatedTexts`), the text the binary generates now. A missing file has the text `undefined`.
 */
export function pinnedTextProblems({ files, pinnedTexts, pinnedHashes, generatedTexts }) {
  return sorted(files).flatMap((path) => {
    const text = pinnedTexts[path]
    if (text === undefined) return [`${path}: missing in the pin`]
    const problems = []
    if (sha256(text) !== pinnedHashes[path]) problems.push(`${path}: pinned text does not match files.sha256`)
    if (path in generatedTexts && text !== generatedTexts[path]) problems.push(`${path}: pinned text differs from the generated text`)
    return problems
  })
}

/**
 * Slice 244 (decision 2687): the paths of the pin folder that are not part of the pin. A `.DS_Store` is left out: git ignores it.
 */
export function unknownPinFiles(paths, files) {
  const known = new Set([...files, 'VERSION', 'files.sha256', 'scope.json'])
  return sorted(paths.filter((path) => !known.has(path) && posix.basename(path) !== '.DS_Store'))
}

/** `codex app-server generate-ts`, on a scratch HOME and CODEX_HOME that are removed afterwards (decision 624). */
export function generate({ binary, out, buildEnv }) {
  const scratch = mkdtempSync(join(tmpdir(), 'dozer-codex-protocol-'))
  try {
    const home = join(scratch, 'home')
    const codexHome = join(scratch, 'codex-home')
    for (const dir of [home, codexHome, out]) mkdirSync(dir, { recursive: true })
    const env = buildEnv({ base: { HOME: home, PATH: process.env.PATH, TMPDIR: scratch }, codexHome })
    execFileSync(binary, ['app-server', 'generate-ts', '--out', out], { env, cwd: scratch, timeout: GENERATE_MS, stdio: ['ignore', 'pipe', 'pipe'] })
    if (filesUnder(out).length === 0) throw new Error('the generator wrote no file')
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/** `paths`: folders (every .ts under them but the fake) and single files. A missing one throws. */
function sourceLiterals(paths) {
  const files = paths.flatMap((path) =>
    statSync(path).isDirectory() ? filesUnder(path).filter((p) => p.endsWith('.ts') && posix.basename(p) !== 'devFakeCodex.ts').map((p) => join(path, p)) : [path]
  )
  return literalsOf(files.map((file) => readFileSync(file, 'utf8')))
}

function generated(deps, out) {
  generate({ binary: deps.binary, out, buildEnv: deps.buildEnv })
  const tree = readTree(out)
  return { tree, hashes: hashTree(tree), scope: scopeOf(tree, sourceLiterals(deps.sourcePaths)) }
}

const readScope = (pinDir) => JSON.parse(readFileSync(join(pinDir, 'scope.json'), 'utf8'))

function writePin(deps, now) {
  const before = existsSync(join(deps.pinDir, 'scope.json')) ? readScope(deps.pinDir).files : []
  mkdirSync(deps.pinDir, { recursive: true })
  for (const path of before.filter((p) => !now.scope.files.includes(p))) rmSync(join(deps.pinDir, path), { force: true })
  for (const path of now.scope.files) {
    mkdirSync(dirname(join(deps.pinDir, path)), { recursive: true })
    writeFileSync(join(deps.pinDir, path), now.tree[path])
  }
  writeFileSync(join(deps.pinDir, 'VERSION'), `${deps.version}\n`)
  writeFileSync(join(deps.pinDir, 'files.sha256'), hashLines(now.hashes))
  writeFileSync(join(deps.pinDir, 'scope.json'), `${JSON.stringify(now.scope, null, 2)}\n`)
}

/** `diff -u` of each changed pinned file, cut at DIFF_LINES lines in all. */
function diffOf(deps, newDir, changed) {
  const lines = changed.flatMap((path) => {
    const run = spawnSync('diff', ['-u', '--label', `a/${path}`, '--label', `b/${path}`, join(deps.pinDir, path), join(newDir, path)], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 })
    return (run.stdout ?? '').split('\n').filter((line, i, all) => i < all.length - 1 || line)
  })
  return lines.length > DIFF_LINES ? [...lines.slice(0, DIFF_LINES), `(diff cut at ${DIFF_LINES} lines)`] : lines
}

function check(deps, scratch) {
  const version = readFileSync(join(deps.pinDir, 'VERSION'), 'utf8').trim()
  const pinned = readScope(deps.pinDir)
  const pinnedHashes = parseHashLines(readFileSync(join(deps.pinDir, 'files.sha256'), 'utf8'))
  const now = generated(deps, scratch)
  const only = (hashes, paths) => Object.fromEntries(paths.map((p) => [p, hashes[p]]))
  const result = compareTrees(only(pinnedHashes, pinned.files), only(now.hashes, now.scope.files))
  const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : undefined)
  const problems = pinnedTextProblems({
    files: pinned.files,
    pinnedTexts: Object.fromEntries(pinned.files.map((path) => [path, read(join(deps.pinDir, path))])),
    pinnedHashes,
    generatedTexts: Object.fromEntries(now.scope.files.map((path) => [path, now.tree[path]]))
  })
  const gone = pinned.names.filter((name) => !now.scope.names.includes(name))
  const unknown = unknownPinFiles(filesUnder(deps.pinDir), pinned.files)
  const versions = `(${version} -> ${deps.version})`
  if (gone.length === 0 && problems.length === 0 && unknown.length === 0 && result.added.length + result.removed.length + result.changed.length === 0) {
    deps.log(`codex-protocol: no change ${versions}`)
    return 0
  }
  const lists = Object.entries({ 'methods gone': gone, ...result, 'pinned text': problems, 'unknown files': unknown })
    .filter(([, list]) => list.length > 0)
    // Slice 247 (decision 2706): a list item, escaped, so that a name closes no block and starts no line of its own.
    .map(([label, list]) => `${label}:\n${list.map((item) => `  - ${JSON.stringify(item).slice(1, -1)}`).join('\n')}`)
  const diff = diffOf(deps, scratch, result.changed)
  const head = `codex-protocol: the protocol changed ${versions}`
  deps.log(head)
  // The runner reads `##[command]` anywhere in a line, so a list item alone does not keep a name from being a command.
  const stop = deps.env.GITHUB_ACTIONS === 'true' ? randomUUID() : undefined
  if (stop) deps.log(`::stop-commands::${stop}`)
  for (const line of [...lists, ...diff]) deps.log(line)
  if (stop) deps.log(`::${stop}::`)
  if (deps.env.GITHUB_STEP_SUMMARY) {
    const block = ['~~~text', ...lists, '~~~', ...(diff.length > 0 ? ['~~~diff', ...diff, '~~~'] : [])]
    appendFileSync(deps.env.GITHUB_STEP_SUMMARY, `### ${head}\n\n${block.join('\n')}\n`)
  }
  return 1
}

/** `deps`: binary, pinDir, sourcePaths, version, buildEnv, log, env. Exit 0 ok, 1 the protocol changed (`check`), 2 could not generate. */
export function runCli(argv, deps) {
  const [command, flag, out] = argv
  if (!(command === 'generate' && flag === '--out' && out) && command !== 'pin' && command !== 'check') {
    deps.log(USAGE)
    return 2
  }
  const scratch = mkdtempSync(join(tmpdir(), 'dozer-codex-protocol-out-'))
  try {
    if (!existsSync(deps.binary)) throw new Error(`the Codex binary is missing: ${deps.binary}`)
    if (command === 'generate') generate({ binary: deps.binary, out, buildEnv: deps.buildEnv })
    else if (command === 'pin') writePin(deps, generated(deps, scratch))
    else return check(deps, scratch)
    return 0
  } catch (e) {
    deps.log(`codex-protocol: ${e instanceof Error ? e.message : String(e)}`)
    return 2
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}
