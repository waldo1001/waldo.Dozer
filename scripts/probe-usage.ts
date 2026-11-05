/**
 * Slice 27 probe PU-1: what does the SDK's experimental usage call really answer, and how does it behave during a turn?
 *
 * Needs one logged-in TEST account in a SCRATCH Claunes home (never `~/.claude`, never the real `~/.claunes`): create it in a
 * test copy (`scripts/smoke.sh` style, `CLAUNES_HOME=<scratch>`), log in, and pass its config dir
 * (`<scratch>/accounts/<id>/claude`). Costs one tiny turn (model `haiku` by default). Run by waldo (M1), never by a session.
 *
 *   node_modules/.bin/rolldown scripts/probe-usage.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/usage.mjs
 *   node out/probe/usage.mjs <configDir> <work> [model]      (run from the repo root)
 *
 * The bundle goes to `out/` (gitignored, inside the repo) so the external SDK import resolves from `node_modules`.
 *
 * Starts one `query` with a scrubbed env for that config dir, prompt "Reply with the single word OK.", and calls the usage
 * method with `{ skipBehaviors: true }` (a) right after the `system/init` message, while the turn runs, and (b) after the
 * `result`. Prints only structure, never tokens, ids or emails: elapsed ms per call, `rate_limits_available`, the keys of
 * `rate_limits` that are present and non-null, per window `typeof utilization`, whether 0 <= utilization <= 100 and whether
 * `resets_at` parses as ISO, the `model_scoped` display names, whether `behaviors` is null, and for every `rate_limit_event`
 * its `status`, `rateLimitType`, `typeof utilization` and value range.
 *
 * Checks (PASS/FAIL each): call (a) answers; call (b) answers; `behaviors === null`; `five_hour` and `seven_day` have numeric
 * utilization in 0..100; a `model_scoped` row exists (FAIL is not fatal: it only means no Fable row on that plan).
 * Exits 1 only when (a) or (b) fails.
 */
import { existsSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { query, type Options, type SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'

const [argDir, argWork, model = 'haiku'] = process.argv.slice(2)
if (!argDir || !argWork) throw new Error('usage: probe-usage <configDir> <work> [model]')
const configDir = resolve(argDir)
const work = resolve(argWork)
for (const p of [configDir, work]) {
  for (const real of [join(homedir(), '.claude'), join(homedir(), '.claunes')]) {
    if (p === real || p.startsWith(real + sep) || real.startsWith(p + sep)) throw new Error(`refusing ${p}: it overlaps ${real}`)
  }
}
if (!existsSync(configDir)) throw new Error(`config dir not found: ${configDir}`)
const cwd = join(work, 'cwd')
mkdirSync(cwd, { recursive: true })
const bin = join(process.cwd(), 'node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude')

let fatal = false
const check = (name: string, ok: boolean, fatalIfFailed: boolean, detail = ''): void => {
  if (!ok && fatalIfFailed) fatal = true
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`)
}
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const inRange = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100
const isoOk = (v: unknown): boolean => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && new Date(Date.parse(v)).toISOString() === v

/** Prints the structure of one answer and returns the facts the checks need. */
function describe(label: string, ms: number, raw: unknown) {
  console.log(`--- ${label}: ${ms} ms`)
  const facts = { answered: false, behaviorsNull: false, fiveOk: false, sevenOk: false, scoped: [] as string[] }
  if (!isObject(raw)) return console.log('not an object'), facts
  facts.answered = true
  console.log(`rate_limits_available: ${String(raw['rate_limits_available'])}`)
  facts.behaviorsNull = raw['behaviors'] === null
  console.log(`behaviors is null: ${facts.behaviorsNull}`)
  const limits = raw['rate_limits']
  if (!isObject(limits)) return console.log('rate_limits: not an object'), facts
  console.log(`rate_limits keys present and non-null: ${Object.entries(limits).filter(([, v]) => v !== null && v !== undefined).map(([k]) => k).join(', ') || '(none)'}`)
  for (const key of ['five_hour', 'seven_day', 'seven_day_opus', 'seven_day_sonnet', 'seven_day_oauth_apps']) {
    const w = limits[key]
    if (!isObject(w)) continue
    console.log(`${key}: typeof utilization=${typeof w['utilization']} in 0..100=${inRange(w['utilization'])} resets_at ISO=${isoOk(w['resets_at'])}`)
    if (key === 'five_hour') facts.fiveOk = inRange(w['utilization'])
    if (key === 'seven_day') facts.sevenOk = inRange(w['utilization'])
  }
  const scoped = limits['model_scoped']
  if (Array.isArray(scoped)) {
    for (const entry of scoped) {
      if (!isObject(entry)) continue
      facts.scoped.push(String(entry['display_name']))
      console.log(`model_scoped: display_name=${String(entry['display_name'])} typeof utilization=${typeof entry['utilization']} in 0..100=${inRange(entry['utilization'])} resets_at ISO=${isoOk(entry['resets_at'])}`)
    }
  }
  console.log(`model_scoped display names: ${facts.scoped.join(', ') || '(none)'}`)
  return facts
}

const options: Options = {
  cwd,
  model,
  pathToClaudeCodeExecutable: bin,
  env: buildSessionEnv({ base: process.env, configDir }),
  settingSources: [],
  allowedTools: [],
  permissionMode: 'dontAsk',
  maxTurns: 1
}

async function main(): Promise<void> {
  const q = query({ prompt: 'Reply with the single word OK.', options })
  const ask = async (): Promise<{ ms: number; raw: unknown; error?: string }> => {
    const started = Date.now()
    try {
      const raw = await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })
      return { ms: Date.now() - started, raw }
    } catch (e) {
      return { ms: Date.now() - started, raw: undefined, error: e instanceof Error ? e.message.slice(0, 200) : 'error' }
    }
  }
  let a: Awaited<ReturnType<typeof ask>> | undefined
  let b: Awaited<ReturnType<typeof ask>> | undefined
  for await (const m of q as AsyncIterable<SDKMessage>) {
    if (m.type === 'system' && m.subtype === 'init' && !a) a = await ask()
    if (m.type === 'rate_limit_event') {
      const info = m.rate_limit_info as unknown as Record<string, unknown>
      const u = info['utilization']
      console.log(`rate_limit_event: status=${String(info['status'])} rateLimitType=${String(info['rateLimitType'])} typeof utilization=${typeof u}${typeof u === 'number' ? ` value in 0..1=${u >= 0 && u <= 1} in 0..100=${u >= 0 && u <= 100}` : ''}`)
    }
    if (m.type === 'result') b = await ask()
  }
  const fa = describe('(a) during the turn, after system/init', a?.ms ?? 0, a?.raw)
  const fb = describe('(b) after the result', b?.ms ?? 0, b?.raw)
  if (a?.error) console.log(`(a) error: ${a.error}`)
  if (b?.error) console.log(`(b) error: ${b.error}`)
  console.log('---')
  check('call (a) answers', fa.answered, true)
  check('call (b) answers', fb.answered, true)
  check('behaviors === null', fa.behaviorsNull && fb.behaviorsNull, false)
  check('five_hour and seven_day have numeric utilization in 0..100', fb.fiveOk && fb.sevenOk, false)
  check('a model_scoped row exists', fb.scoped.length > 0, false, fb.scoped.join(', ') || 'no Fable row on this plan?')
  process.exit(fatal ? 1 : 0)
}

void main()
