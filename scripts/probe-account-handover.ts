/**
 * Decision 90 probe: can a session that ran on account A be continued on account B by copying its transcript files into
 * B's config dir and resuming there with `resume` + `forkSession`?
 *
 * Needs two logged-in TEST accounts in a SCRATCH Claunes home (never `~/.claude`, never the real `~/.claunes`): create
 * them in a test copy (`scripts/smoke.sh` style, `CLAUNES_HOME=<scratch>`), log in to two different subscriptions, and pass
 * their config dirs (`<scratch>/accounts/<id>/claude`). Costs two tiny turns on A and one on B (model `haiku` by default).
 *
 *   node_modules/.bin/rolldown scripts/probe-account-handover.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/account-handover.mjs
 *   node out/probe/account-handover.mjs <configDirA> <configDirB> <work> [model]      (run from the repo root)
 *
 * The bundle goes to `out/` (gitignored, inside the repo) so the external SDK import resolves from `node_modules`.
 *
 * Steps:
 *   1. A: a new session in `<work>/cwd` reads `note.txt` (a random codeword) with thinking on, so the transcript holds a
 *      tool_use, a tool_result and a signed thinking block.
 *   2. Copy `<id>.jsonl` and the `<id>/` folder from A's `projects/<slug>/` to B's same slug. New files only: the probe
 *      refuses when anything already exists there. Nothing else in B is touched.
 *   3. B: `resume: <id>`, `forkSession: true`, thinking on, asks for the codeword. `note.txt` is deleted first, so only the
 *      carried-over conversation can answer.
 *
 * Slice 22a adds P-A (the fork gets a fixed `sessionId`) and P-B (a subagent, so the `<id>/` folder is copied too).
 *
 * Checks (PASS/FAIL each): A's transcript has a signed thinking block and a session-owner line; the two processes run on
 * different logins per `accountInfo()` (otherwise the probe proves nothing; the transcript's session-owner is copied by the
 * fork, so it cannot tell); B's turn succeeds without an error result;
 * B answers the codeword; B got a new session id and its transcript exists only in B; A's transcript is byte-identical
 * before and after; the copied file in B is byte-identical to A's. Never prints tokens, account or organisation ids.
 * Exits 1 when a check fails. The copies in B stay (they are B's history now); delete the scratch home to clean up.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'

const [argA, argB, argWork, model = 'haiku'] = process.argv.slice(2)
if (!argA || !argB || !argWork) throw new Error('usage: probe-account-handover <configDirA> <configDirB> <work> [model]')
const dirA = resolve(argA)
const dirB = resolve(argB)
const work = resolve(argWork)
if (dirA === dirB) throw new Error('A and B are the same config dir')
for (const p of [dirA, dirB, work]) {
  for (const real of [join(homedir(), '.claude'), join(homedir(), '.claunes')]) {
    if (p === real || p.startsWith(real + sep) || real.startsWith(p + sep)) throw new Error(`refusing ${p}: it overlaps ${real}`)
  }
}
for (const d of [dirA, dirB]) if (!existsSync(d)) throw new Error(`config dir not found: ${d}`)

const cwd = join(work, 'cwd')
mkdirSync(cwd, { recursive: true })
const codeword = `zebra-${randomBytes(3).toString('hex')}`
writeFileSync(join(cwd, 'note.txt'), `The codeword is ${codeword}.\n`)
const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')

let failed = false
const check = (name: string, ok: boolean, detail = ''): void => {
  if (!ok) failed = true
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const short = (v: string | undefined): string => (v ? createHash('sha256').update(v).digest('hex').slice(0, 8) : 'none')
const folderHash = (dir: string): string => {
  if (!existsSync(dir)) return 'absent'
  const files = (readdirSync(dir, { recursive: true, withFileTypes: true }) as Array<{ isFile(): boolean; name: string; parentPath: string }>)
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name))
    .sort()
  const h = createHash('sha256')
  for (const f of files) h.update(f.slice(dir.length)).update('\0').update(readFileSync(f))
  return h.digest('hex')
}
const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')
const lines = (path: string): Array<Record<string, unknown>> =>
  readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Record<string, unknown>)
const findTranscript = (configDir: string, id: string): string | undefined => {
  const projects = join(configDir, 'projects')
  if (!existsSync(projects)) return undefined
  for (const slug of readdirSync(projects)) {
    const p = join(projects, slug, `${id}.jsonl`)
    if (existsSync(p)) return p
  }
  return undefined
}
const owner = (path: string): string | undefined => {
  const line = lines(path).find((l) => l['type'] === 'session-owner')
  return line ? `${String(line['accountUuid'])}/${String(line['organizationUuid'])}` : undefined
}

async function run(configDir: string, prompt: string, extra: Partial<Options>): Promise<{ sessionId?: string; text: string; error?: string; login?: string }> {
  const options: Options = {
    cwd,
    model,
    pathToClaudeCodeExecutable: bin,
    env: buildSessionEnv({ base: process.env, configDir }),
    settingSources: [],
    allowedTools: ['Read'],
    permissionMode: 'dontAsk',
    thinking: { type: 'enabled', budgetTokens: 2048 },
    maxTurns: 4,
    ...extra
  }
  let sessionId: string | undefined
  let text = ''
  let error: string | undefined
  let login: string | undefined
  const q = query({ prompt, options })
  for await (const m of q as AsyncIterable<SDKMessage>) {
    if (m.type === 'system' && m.subtype === 'init' && login === undefined) {
      // The login the process really uses (decision 90 probe); only a hash is kept, never printed raw.
      const info = await q.accountInfo()
      login = `${short(info.email)}/${short(info.organization)}/${info.subscriptionType ?? '?'}`
    }
    if (m.type === 'system' && m.subtype === 'init') sessionId = m.session_id
    if (m.type === 'rate_limit_event' && m.rate_limit_info.status === 'rejected') error = `rate limit rejected (${m.rate_limit_info.rateLimitType ?? '?'})`
    if (m.type === 'result') {
      if (m.subtype === 'success' && !m.is_error) text = m.result
      else error = error ?? `${m.subtype}: ${'result' in m ? String(m.result).slice(0, 300) : ('errors' in m ? m.errors.join('; ').slice(0, 300) : '')}`
    }
  }
  return { sessionId, text, error, login }
}

// 1. Session on A
const idA = randomUUID()
// P-B (slice 22a): a subagent reads the note, so A's session folder gets `<id>/subagents/`.
const a = await run(dirA, 'Think briefly. Then use a subagent (the Agent tool) to read note.txt and report the codeword in it, and tell me that codeword.', {
  sessionId: idA,
  allowedTools: ['Read', 'Agent', 'Task'],
  maxTurns: 8
})
check('A: turn succeeds', !a.error && a.text.includes(codeword), a.error ?? '')
const fileA = findTranscript(dirA, idA)
check('A: transcript exists', !!fileA)
if (!fileA) process.exit(1)
const entriesA = lines(fileA)
const signed = entriesA.some((l) => {
  const content = (l['message'] as { content?: unknown } | undefined)?.content
  return Array.isArray(content) && content.some((b: { type?: string; signature?: string }) => b.type === 'thinking' && !!b.signature)
})
check('A: transcript holds a signed thinking block', signed)
check('A: transcript holds a tool_use', entriesA.some((l) => JSON.stringify(l['message'] ?? '').includes('"tool_use"')))
const ownerA = owner(fileA)
check('A: transcript has a session-owner line', !!ownerA)
const hashA = sha(fileA)
const sessionFolderA = join(fileA, '..', idA)
check('A: session folder <id>/subagents exists (P-B)', existsSync(join(sessionFolderA, 'subagents')))
console.log(`note  tool-results folder ${existsSync(join(sessionFolderA, 'tool-results')) ? 'present' : 'absent'}`)
const folderHashA = folderHash(sessionFolderA)

// 2. Copy into B (new files only)
const slug = fileA.split(sep).at(-2) ?? ''
const targetDir = join(dirB, 'projects', slug)
const fileB = join(targetDir, `${idA}.jsonl`)
const folderA = join(dirA, 'projects', slug, idA)
const folderB = join(targetDir, idA)
if (existsSync(fileB) || existsSync(folderB)) throw new Error('target already exists in B; refusing to overwrite')
mkdirSync(targetDir, { recursive: true })
cpSync(fileA, fileB, { errorOnExist: true, force: false })
if (existsSync(folderA)) cpSync(folderA, folderB, { recursive: true, errorOnExist: true, force: false })
console.log(`copied: ${idA}.jsonl${existsSync(folderA) ? ` and ${idA}/` : ''} into B's projects/${slug}/`)

// 3. Resume on B, forked; the note is gone so only the conversation knows the codeword
rmSync(join(cwd, 'note.txt'))
// P-A (slice 22a): the fork is given a fixed id, as the manager will do.
const fixedId = randomUUID()
const b = await run(dirB, 'What was the codeword in note.txt? Do not use tools. Answer with the codeword only.', {
  resume: idA,
  forkSession: true,
  sessionId: fixedId,
  allowedTools: []
})
check('B: resumed turn succeeds', !b.error, b.error ?? '')
check('B: answers the codeword from the carried-over conversation', b.text.includes(codeword), b.text.slice(0, 80))
check('B: got a new session id (fork)', !!b.sessionId && b.sessionId !== idA)
check('B: fork uses the given session id (P-A)', b.sessionId === fixedId)
check('B: transcript <fixedId>.jsonl exists only in B (P-A)', !!findTranscript(dirB, fixedId) && !findTranscript(dirA, fixedId))
check('B: copied folder identical (P-B)', folderHashA !== 'absent' && folderHash(folderB) === folderHashA)
const fileBNew = b.sessionId ? findTranscript(dirB, b.sessionId) : undefined
check('B: new transcript is in B', !!fileBNew)
check('A: has no transcript for the new id', !b.sessionId || !findTranscript(dirA, b.sessionId))
check('A: original transcript unchanged', sha(fileA) === hashA)
check('B: copied transcript identical to A', sha(fileB) === hashA)
check('A and B ran on different logins (accountInfo: email/org/plan)', !!a.login && !!b.login && a.login !== b.login, `A ${a.login ?? '?'}  B ${b.login ?? '?'}`)
// Observation, not a check: does the forked transcript in B carry A's session-owner lines?
const ownerB = fileBNew ? owner(fileBNew) : undefined
console.log(`note  forked transcript's session-owner ${ownerB === undefined ? 'missing' : ownerB === ownerA ? 'is copied from A (stale)' : 'is B\'s own'}`)

console.log(failed ? '\nRESULT: FAIL' : '\nRESULT: PASS — handover by copy + fork works')
process.exit(failed ? 1 : 0)
