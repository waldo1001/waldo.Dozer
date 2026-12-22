/**
 * Slice 206a fixture probe: which model rows does `supportedModels()` of the bundled `claude` report with no login, and what do the aliases
 * `opus` and `sonnet` resolve to? (CLI 2.1.354 made Opus 5.6 and Sonnet 5.6 the default Opus and Sonnet; docs/SDK-FACTS.md, "Re-read for SDK 0.3.355".)
 *
 * It runs the SDK that sits next to the built file (the repo's `node_modules`, or a scratch install when the bundle is written there) and its bundled
 * `claude`, on fixtures only: a scratch HOME, CLAUDE_CONFIG_DIR and cwd (an empty account: no login), env from `buildSessionEnv()` plus `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, and a STUB `security`
 * first on the child's PATH (decision 114; `makeFixture` of `probe-panel-common.ts`), so the real keychain is never called. The probe fails when the stub
 * was never called. The prompt iterable never yields, so no model is called and nothing is sent. `supportedModels()` is called once, then `close()`.
 * It refuses a scratch path that overlaps the real `~/.claude`, `~/.dozer`, the old data folder of Dozer or `~/.clauth` (`checkFixtureRoot` and `homeRefusal`).
 *
 * Prints the SDK and CLI versions, then
 *   model <value> resolved=<resolvedModel or -> name=<displayName>      one line per row
 *   opus -> <resolvedModel of the row with value opus, or missing>
 *   sonnet -> <resolvedModel of the row with value sonnet, or missing>
 *   RESULT opus5.6=<yes|no> sonnet5.6=<yes|no>                         yes: the resolved id is exactly claude-opus-5-6 / claude-sonnet-5-6
 * Exit code 0 whenever `supportedModels()` answered with at least one row; 1 when it threw, timed out after 30 s or answered no rows.
 * Logged out, a "no" is only recorded (slice 206, P9): a live check with a login settles it.
 *
 *   node_modules/.bin/rolldown scripts/probe-models.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/models.mjs
 *   node out/probe/models.mjs <scratch>/fixture      (from the repo root; <scratch> strictly inside the temp dir)
 *
 * To read a SDK version that is not installed in the repo, install it in a scratch folder (`npm install --save-exact`) and write the bundle INTO that
 * folder (`--file <folder>/probe/models.mjs`): the external import then resolves to the scratch install, and so does its `claude`.
 * macOS and Linux only (the stub is a /bin/sh script).
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { userInfo } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { homeRefusal, loginHomes } from '../src/main/platform/homeGuard'
import { check, checkFixtureRoot, checkStubUsed, defaultWhere, exitCode, makeFixture, neverPrompt, printStub, realResolve, scrub, type Where } from './probe-panel-common'

if (process.platform === 'win32') throw new Error('probe-models starts the stub security with /bin/sh: not run on Windows')
const rootArg = process.argv[2]
if (!rootArg) throw new Error('usage: node models.mjs <scratch>/fixture')
// The real folders of the app and the CLIs: a scratch path must not overlap them. `checkFixtureRoot` refuses `~/.claude`, `~/.dozer`, `~/.clauth` and `~/.claude.json`;
// `homeRefusal` (the guard of the app itself, symlinks resolved) adds the old data folder of Dozer, which stays as a link to `~/.dozer`.
const realHome = userInfo().homedir
const realPaths = ['.claude', '.dozer', '.clauth', '.claude.json'].map((n) => join(realHome, n))
const where: Where = { scratchRoots: defaultWhere().scratchRoots, real: [...new Set([...realPaths, ...realPaths.map(realResolve)])] }
const root = checkFixtureRoot(rootArg, where)
const refused = homeRefusal({ DOZER_HOME: root, DOZER_TEST_COPY: '1' }, loginHomes())
if (refused) throw new Error(`refusing ${rootArg}: ${refused}`)
const fx = makeFixture(rootArg, where)

// The SDK and its binary that sit next to this file: the pinned one in the repo, or the scratch install under test.
const sdkEntry = fileURLToPath(import.meta.resolve('@anthropic-ai/claude-agent-sdk'))
const sdkVersion = (JSON.parse(readFileSync(join(dirname(sdkEntry), 'package.json'), 'utf8')) as { version: string }).version
const bin = fileURLToPath(import.meta.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`))
// The CLI's other traffic is off, as in the other probes: nothing but what it needs to start.
const childEnv = { ...fx.options.env, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }
const cliVersion = execFileSync(bin, ['--version'], { encoding: 'utf8', env: childEnv as NodeJS.ProcessEnv }).trim()
console.log(`SDK ${sdkVersion}, bundled CLI ${cliVersion}`)

const OPUS_56 = 'claude-opus-5-6'
const SONNET_56 = 'claude-sonnet-5-6'

const q = query({ prompt: neverPrompt(), options: { ...fx.options, env: childEnv, pathToClaudeCodeExecutable: bin } })
let rows: Awaited<ReturnType<typeof q.supportedModels>> = []
let failure = ''
try {
  rows = await Promise.race([q.supportedModels(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout after 30 s')), 30_000))])
} catch (error) {
  failure = scrub((error as Error).message, fx.root)
} finally {
  q.close()
}

for (const row of rows) console.log(`model ${row.value} resolved=${row.resolvedModel ?? '-'} name=${row.displayName}`)
const resolvedOf = (alias: string): string => {
  const row = rows.find((r) => r.value === alias)
  return row ? (row.resolvedModel ?? '-') : 'missing'
}
const opus = resolvedOf('opus')
const sonnet = resolvedOf('sonnet')
console.log(`opus -> ${opus}`)
console.log(`sonnet -> ${sonnet}`)
console.log(`RESULT opus5.6=${opus === OPUS_56 ? 'yes' : 'no'} sonnet5.6=${sonnet === SONNET_56 ? 'yes' : 'no'}`)

if (failure) console.log(`supportedModels() failed: ${failure}`)
check('supportedModels() answered with at least one row', failure === '' && rows.length > 0, failure || `${rows.length} row(s)`)
printStub(fx, 'models')
checkStubUsed(fx)
process.exit(exitCode())
