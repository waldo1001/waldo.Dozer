// Slice 226 (decisions 2606, 2607, 2625): the rules of the automated re-read of a Claude SDK bump. Pure: no files, no processes.
import { BUMP_BOT, BUMP_FILES } from './githubWatch.mjs'

// The parser is rolldown's, pinned in package.json: the same one the build uses. A checkout without it (the re-read runs from waldo's,
// which may be behind) gets it from scripts/lib/rereadParser.mjs through useParser (slice 239a).
let parser = null
try {
  parser = (await import('rolldown/utils')).parseSync
} catch {
  // no rolldown here: the caller brings one
}

export function useParser(parseSync) {
  parser = parseSync
}

function parse(file, source) {
  if (!parser) throw new Error('no parser: call useParser first')
  return parser(file, source)
}

/** Decision 2607: the only files the re-read may change; in ARGV_FILE only comments. */
export const ARGV_FILE = 'src/main/setups/argv.ts'
export const PUSH_FILES = ['docs/SDK-FACTS.md', 'tests/argvSecrets.test.ts', ARGV_FILE, 'docs/CODEX-FACTS.md']

/** Decision 2625: the commit status that carries the reviewer's verdict. */
export const STATUS_CONTEXT = 'dozer/claude-reread'
export const VERDICTS = ['LAND', 'BLOCK', 'STOP']

/** `pr` is `{ author, headRefName, isCrossRepository }` with the author's login. */
export function isClaudeBump(pr) {
  return pr.author === BUMP_BOT && pr.isCrossRepository === false && String(pr.headRefName).startsWith('agents/claude-')
}

/** Why the head is not the bump bot's alone, or null. */
export function cleanHeadRefusal(files) {
  if (files.length === 0) return 'the PR changes no file'
  const other = files.filter((f) => !BUMP_FILES.includes(f))
  return other.length > 0 ? `the head already changes ${other.join(', ')}, which a bump does not` : null
}

export function allowedPush(files) {
  const refused = files.filter((f) => !PUSH_FILES.includes(f))
  return { ok: refused.length === 0, refused }
}

/** Both sides of a full-context unified diff of one file, or null when the diff does not hold the whole file. */
function sides(diff) {
  const lines = diff.split('\n')
  const hunks = lines.filter((l) => l.startsWith('@@'))
  if (hunks.length !== 1 || !/^@@ -(1|0,0)(,\d+)? \+(1|0,0)(,\d+)? @@/.test(hunks[0])) return null
  const before = []
  const after = []
  for (const line of lines.slice(lines.indexOf(hunks[0]) + 1)) {
    if (line.startsWith(' ') || line.startsWith('-')) before.push(line.slice(1))
    if (line.startsWith(' ') || line.startsWith('+')) after.push(line.slice(1))
  }
  return { before: before.join('\n'), after: after.join('\n') }
}

/** The lines of TypeScript source without its comments and blank lines, or null when it does not parse. */
function codeLines(source) {
  const { comments, errors } = parse('argv.ts', source)
  if (errors.length > 0) return null
  let code = ''
  let at = 0
  for (const { start, end } of comments) {
    code += source.slice(at, start) + source.slice(start, end).replace(/[^\n]/g, '')
    at = end
  }
  code += source.slice(at)
  return code.split('\n').map((l) => l.trimEnd()).filter(Boolean)
}

/**
 * Is every change of a diff of `argv.ts` a change of a comment? The diff must hold the whole file (`git diff -U100000`), so that a
 * `/* *\/` comment is seen as one; an empty diff is no change.
 */
export function argvChangeIsCommentOnly(diff) {
  if (diff.trim() === '') return true
  const both = sides(diff)
  if (!both) return false
  const before = codeLines(both.before)
  const after = codeLines(both.after)
  return before !== null && after !== null && before.join('\n') === after.join('\n')
}

/** The arguments of `gh` that post the verdict on `sha`. Throws `not the PR head` for another commit. */
export function markArgs({ sha, head, verdict, reason }) {
  if (sha !== head) throw new Error(`${sha} is not the PR head (${head})`)
  if (!VERDICTS.includes(verdict)) throw new Error(`unknown verdict ${verdict}`)
  const description = verdict === 'LAND' ? 'LAND by dozer-reviewer' : `${verdict}: ${reason || 'no reason given'}`
  return [
    'api', '-X', 'POST', `repos/{owner}/{repo}/statuses/${sha}`,
    '-f', `state=${verdict === 'LAND' ? 'success' : 'failure'}`,
    '-f', `context=${STATUS_CONTEXT}`,
    '-f', `description=${description.replace(/\s+/g, ' ').slice(0, 140)}` // GitHub takes 140 characters
  ]
}

/** The sections of a `git diff`, keyed by their `diff --git` line. */
const fileSections = (diff) => new Map(diff.split(/^(?=diff --git )/m).map((section) => [section.split('\n', 1)[0], section]))

/** Which files two diffs hold differently: the `b/` name of each such section, as git writes it (quoted characters stay escaped). */
function changedFiles(before, after) {
  const a = fileSections(before)
  const b = fileSections(after)
  const headers = [...new Set([...a.keys(), ...b.keys()])].filter((h) => a.get(h) !== b.get(h))
  return [...new Set(headers.map((h) => h.replace(/^.* "?b\//, '').replace(/"$/, '')))]
}

/**
 * Why a LAND may not be carried from an older commit of the PR to its head, or null (slice 239c, decisions 2653 and 2663): every commit
 * since must be a merge of main, and the PR's own diff must be the same text. `commits` are those of `<from>..<head>` that are not on
 * main, newest first; `mainAncestors` are those of their parents that are on main.
 */
export function remarkRefusal({ commits, mainAncestors, diffBefore, diffAfter }) {
  for (const { sha, parents } of commits) {
    if (parents.length < 2) return `${sha.slice(0, 7)} is not a merge of main`
    if (!parents.slice(1).every((p) => mainAncestors.has(p))) return `${sha.slice(0, 7)} merges a commit that is not on main`
  }
  return diffBefore === diffAfter ? null : `the PR's own diff changed: ${changedFiles(diffBefore, diffAfter).join(', ')}`
}

/** The strings the tripwire test pins: the literal of every `expect(code).toContain(...)`. */
export function tripwireStrings(testSource) {
  const { program, errors } = parse('tripwire.test.ts', testSource)
  if (errors.length > 0) return []
  const found = []
  const walk = (node) => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach(walk)
    const subject = node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && node.callee.property.name === 'toContain' ? node.callee.object : null
    if (subject?.type === 'CallExpression' && subject.callee.name === 'expect' && subject.arguments[0]?.name === 'code') {
      if (typeof node.arguments[0]?.value === 'string') found.push(node.arguments[0].value)
    }
    Object.values(node).forEach(walk)
  }
  walk(program)
  return found
}

/** The names in `const ARGV_KEYS = new Set<string>([...])`. */
export function argvKeys(argvSource) {
  const body = /const ARGV_KEYS = new Set<string>\(\[([\s\S]*?)\]\)/.exec(argvSource)?.[1] ?? ''
  return [...body.replace(/\/\/.*$/gm, '').matchAll(/'([^']+)'/g)].map((m) => m[1])
}

/** The values of `SDK_DELIVERY`, or null. */
export function sdkDelivery(argvSource) {
  const body = /export const SDK_DELIVERY = \{([^}]*)\}/.exec(argvSource)?.[1]
  return body === undefined ? null : Object.fromEntries([...body.matchAll(/(\w+): '([^']*)'/g)].map((m) => [m[1], m[2]]))
}

const UUID = '00000000-0000-4000-8000-000000000226'
const PLUGINS = [{ type: 'local', path: '/dozer-reread/plugin' }]
const SERVERS = { x: { type: 'stdio', command: 'true' } }

/**
 * For each key of ARGV_KEYS the options that show its mapping onto the command line. A function-valued option is `'function'`
 * (the capture puts one in). A key without a sample is reported as `unknown`.
 */
export const ARGV_SAMPLES = {
  settings: [{ settings: '/dozer-reread/settings.json' }, { settings: { includeCoAuthoredBy: false } }],
  managedSettings: [{ managedSettings: { includeCoAuthoredBy: false } }],
  mcpServers: [{ mcpServers: SERVERS }, { mcpServers: SERVERS, mcpServersDelivery: 'argv' }],
  strictMcpConfig: [{ strictMcpConfig: true }],
  plugins: [{ plugins: PLUGINS }],
  pluginDelivery: [{ plugins: PLUGINS, pluginDelivery: 'initialize' }],
  extraArgs: [{ extraArgs: { 'dozer-value': '-x', 'dozer-flag': null } }],
  settingSources: [{ settingSources: ['user'] }, { settingSources: [] }],
  additionalDirectories: [{ additionalDirectories: ['/dozer-reread/a', '/dozer-reread/b'] }],
  allowedTools: [{ allowedTools: ['Read', 'Bash'] }],
  disallowedTools: [{ disallowedTools: ['Read', 'Bash'] }],
  tools: [{ tools: ['Read'] }, { tools: { type: 'preset', preset: 'claude_code' } }],
  model: [{ model: 'sonnet' }],
  fallbackModel: [{ fallbackModel: 'haiku' }],
  permissionMode: [{ permissionMode: 'plan' }],
  resume: [{ resume: UUID }],
  forkSession: [{ resume: UUID, forkSession: true }],
  sessionId: [{ sessionId: UUID }],
  persistSession: [{ persistSession: false }],
  maxTurns: [{ maxTurns: 3 }],
  includePartialMessages: [{ includePartialMessages: true }],
  canUseTool: [{ canUseTool: 'function' }]
}
