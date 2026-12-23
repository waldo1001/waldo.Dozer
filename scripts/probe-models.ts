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
 * Slice 207b, `--config-dir <dir>`: read the rows of a SIGNED-IN account (the config dir of a `Test-*` account of a scratch test copy) instead of the empty fixture account.
 *   - `<dir>` is `CLAUDE_CONFIG_DIR` of the CLI, passed as `path.resolve(<dir>)`: absolute, symlinks NOT followed, because the keychain item of the account is named from sha256 of
 *     that string (docs/SDK-FACTS.md, "Account extensions") and the app builds the string from DOZER_HOME as given (`/var/...` stays `/var/...`, never `/private/var/...`).
 *     This file never removes, creates or writes anything inside it (no rmSync, mkdirSync, writeFileSync on a path in it); only the CLI itself writes there, as it does in a session
 *     of that account: seen logged out, `.claude.json`, `backups/`, `debug/`, `plans/`, `plugins/store/`, `projects/` and `sessions/`.
 *   - HOME is the REAL home (`os.userInfo().homedir`), with USER and LOGNAME from the process, as a Dozer session of that account runs (slice 207, P12, decided by waldo 2026-12-22):
 *     under a scratch HOME the CLI finds no default keychain (docs/SDK-FACTS.md, "Account extensions"), so the signed-in account's own item would not be found and M1 would
 *     print `signed-in: no`. The env is `buildSessionEnv()` of the process env (HOME, USER, LOGNAME, SHELL, LANG, LC_*, TERM; SSH_AUTH_SOCK and XDG_CONFIG_HOME are dropped; no credential);
 *     PATH is `/usr/bin:/bin` (it holds `/usr/bin/security` and no user folder; a session's login-shell PATH is not needed). cwd and TMPDIR stay in the scratch folder, which
 *     still holds nothing of the account and is wiped as before. The real `~/.claude` is never used: CLAUDE_CONFIG_DIR points at `<dir>`, and `<dir>` may never be, lie in
 *     or contain it (next point). With CLAUDE_CONFIG_DIR set, a logged-out run of CLI 2.1.353 wrote nothing under the real home (checked with `find -newer`, the real login folders
 *     denied to it by `sandbox-exec`); anything the CLI writes besides the account dir is its own, as in a session.
 *   - The child does NOT get CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC (slice 220b): with it the CLI hides the catalog of a signed-in account (docs/SDK-FACTS.md, "hides the catalog").
 *   - It refuses, before anything is wiped or started (message `refusing <dir>: it is or overlaps <real path>`, exit 2), a `<dir>` that is, lies inside or contains the real
 *     `~/.claude`, `~/.dozer`, the old data folder of Dozer or `~/.clauth` (the guard of the app, `homeRefusal`, symlinks resolved), or that overlaps the scratch folder
 *     (it would be wiped); also a `<dir>` that does not exist or is not a folder (`refusing <dir>: it does not exist`, exit 2). Both checks also compare device and inode of the dir and
 *     its ancestors with those of the real folders and of the scratch folder, so a firmlink spelling (`/System/Volumes/Data/Users/<u>/.claude`), a case variant or a link is refused too.
 *     A real folder that cannot be stat'ed (it does not exist) is skipped by the identity check: for it only the string check applies (nothing there to reach).
 *   - The stub `security` is LEFT OUT (slice 207, P11, an exception to decision 114 for this flag only): the CLI runs the real `security` through PATH and reads that account's own
 *     keychain item, as a session of that account does. The probe never calls `security` itself and prints nothing but the rows (no token, no keychain output). Without the flag
 *     the stub and the scratch HOME stay, as in 206a, and the stub is required (the fixture of `probe-panel-common.ts` throws when it is not first on PATH).
 *   - Output and exit codes as above, plus a last line `signed-in: <yes|no>`: `yes` when any row's `value` starts with `claude-` or any `displayName` has a digit (a catalog row), else `no`.
 *
 * M1, by waldo (slice 207, after 207b landed, before 207c can start):
 *   1. `scripts/build-app-copy.sh --adhoc`; start it with `scripts/smoke.sh` and a scratch `DOZER_HOME` set on the command (the yellow test copy banner must show);
 *   2. in it, add a Claude account named `Test-Models` with a Claude subscription login, and note its account id from Settings > Accounts;
 *   3. quit the test copy; run
 *      `node out/probe/models.mjs /tmp/probe-models-m1 --config-dir <scratch DOZER_HOME>/accounts/<account id>/claude`
 *      run it yourself from Terminal; it runs the real `security` against the Test-Models keychain item with your real HOME
 *      (`<scratch DOZER_HOME>` written exactly as in step 1, the same string: the login is keyed to that string, and `/var/...` is not `/private/var/...`)
 *   4. paste the whole output in waldo's session, which commits it to `docs/SDK-FACTS.md` as `## Signed-in model rows (slice 207 M1, <date>)`, with the CLI version.
 *   If the output says `signed-in: no`, the session records that and asks waldo; 207c stays blocked.
 *
 *   node_modules/.bin/rolldown scripts/probe-models.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/models.mjs
 *   node out/probe/models.mjs <scratch>/fixture      (from the repo root; <scratch> strictly inside the temp dir)
 *   node out/probe/models.mjs <scratch>/fixture --config-dir <account config dir>      (slice 207b; refuses the real homes, exit 2)
 *
 * To read a SDK version that is not installed in the repo, install it in a scratch folder (`npm install --save-exact`) and write the bundle INTO that
 * folder (`--file <folder>/probe/models.mjs`): the external import then resolves to the scratch install, and so does its `claude`.
 * macOS and Linux only (the stub is a /bin/sh script).
 */
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { query } from '@anthropic-ai/claude-agent-sdk'
import { homeRefusal, loginHomes } from '../src/main/platform/homeGuard'
import { buildSessionEnv } from '../src/main/profiles/env'
import { modelsChildEnv } from './probe-models-env'
import { check, checkFixtureRoot, checkStubUsed, defaultWhere, exitCode, makeFixture, neverPrompt, printStub, realResolve, scrub, type Where } from './probe-panel-common'

if (process.platform === 'win32') throw new Error('probe-models starts the stub security with /bin/sh: not run on Windows')
// Arguments: the scratch folder (positional) and, since slice 207b, `--config-dir <dir>` (in any position).
const args = process.argv.slice(2)
let configDirArg: string | undefined
const positional: string[] = []
for (let i = 0; i < args.length; i++) {
  const arg = args[i] as string
  if (arg === '--config-dir') {
    configDirArg = args[++i]
    if (configDirArg === undefined || configDirArg === '') refuse('usage: node models.mjs <scratch>/fixture [--config-dir <account config dir>]')
  } else positional.push(arg)
}
const rootArg = positional[0]
if (!rootArg || positional.length > 1) throw new Error('usage: node models.mjs <scratch>/fixture [--config-dir <account config dir>]')

/** The refusals of `--config-dir`: a line on stderr and exit 2, before anything is wiped or started. */
function refuse(message: string): never {
  console.error(message)
  process.exit(2)
}
const tilde = (text: string): string => text.split(homedir()).join('~')
// The real folders of the app and the CLIs: a scratch path must not overlap them. `checkFixtureRoot` refuses `~/.claude`, `~/.dozer`, `~/.clauth` and `~/.claude.json`;
// `homeRefusal` (the guard of the app itself, symlinks resolved) adds the old data folder of Dozer, which stays as a link to `~/.dozer`.
const realHome = userInfo().homedir
const realPaths = ['.claude', '.dozer', '.clauth', '.claude.json'].map((n) => join(realHome, n))
const where: Where = { scratchRoots: defaultWhere().scratchRoots, real: [...new Set([...realPaths, ...realPaths.map(realResolve)])] }
const root = checkFixtureRoot(rootArg, where)
const refused = homeRefusal({ DOZER_HOME: root, DOZER_TEST_COPY: '1' }, loginHomes())
if (refused) throw new Error(`refusing ${rootArg}: ${refused}`)

// Identity of a folder, whatever its spelling: device and inode (`stat` follows links). Case variants count too.
// Since slice 220a homeRefusal also refuses the /System/Volumes/Data spelling; this identity check stays for /.vol and other spellings, and for the scratch folder.
const idOf = (path: string): string | undefined => {
  try {
    const st = statSync(path)
    return `${st.dev}:${st.ino}`
  } catch {
    return undefined
  }
}
/** The identities of `path` itself and of every ancestor of it, nearest first (a path that does not exist adds nothing). */
const identityChain = (path: string): string[] => {
  const ids: string[] = []
  for (let cur = resolve(path); ; cur = dirname(cur)) {
    const id = idOf(cur)
    if (id !== undefined && !ids.includes(id)) ids.push(id)
    if (dirname(cur) === cur) break
  }
  return ids
}
const FIRMLINK_DATA = '/System/Volumes/Data'
/**
 * The real folders (existing ones only) of every login home, found through the guard of the app so the old data folder is covered without naming it: every entry of the home that
 * `homeRefusal` refuses as a `DOZER_HOME`. For each: its own identity and the identities of its ancestors, also through the firmlink spelling of its path.
 */
function realFolderIdentities(): { name: string; self: string; chain: string[] }[] {
  const out: { name: string; self: string; chain: string[] }[] = []
  for (const home of loginHomes()) {
    let entries: string[] = []
    try {
      entries = readdirSync(home)
    } catch {
      // unreadable home: the string check still runs
    }
    for (const name of new Set(['.claude', '.dozer', '.clauth', ...entries.filter((n) => n.startsWith('.')).filter((n) => homeRefusal({ DOZER_HOME: join(home, n), DOZER_TEST_COPY: '1' }, [home]) !== null)])) {
      const path = join(home, name)
      const self = idOf(path)
      if (self === undefined) continue
      const chain = new Set([...identityChain(path), ...identityChain(realResolve(path))])
      for (const spelling of [path, realResolve(path)]) if (process.platform === 'darwin' && idOf(FIRMLINK_DATA + spelling) !== undefined) identityChain(FIRMLINK_DATA + spelling).forEach((id) => chain.add(id))
      out.push({ name, self, chain: [...chain] })
    }
  }
  return out
}
/** `~/<name>` of the real folder that `dir` is, lies inside or contains (by identity), else undefined. */
function realFolderOverlapByIdentity(dir: string, dirReal: string): string | undefined {
  const dirIds = new Set([...identityChain(dir), ...identityChain(dirReal)])
  const self = idOf(dir)
  for (const folder of realFolderIdentities()) {
    if (dirIds.has(folder.self) || (self !== undefined && folder.chain.includes(self))) return `~/${folder.name}`
  }
  return undefined
}

// `--config-dir`: the account's own folder, read by the CLI and never touched by this file. Checked BEFORE `makeFixture` wipes the scratch folder.
let configDir: string | undefined // passed to the CLI as given: absolute, symlinks NOT followed (the keychain item is named from this very string)
let configDirReal: string | undefined // symlinks resolved: for the refusals only
if (configDirArg !== undefined) {
  let isDir = false
  try {
    isDir = statSync(configDirArg).isDirectory()
  } catch {
    // missing, or a link that leads nowhere
  }
  if (!isDir) refuse(`refusing ${tilde(configDirArg)}: it does not exist or is not a folder`)
  // The keychain item of an account is named from sha256 of the config dir STRING (docs/SDK-FACTS.md, "Account extensions"; the app builds it from DOZER_HOME as given), so the CLI gets
  // `resolve()` (absolute, a link or `/var` -> `/private/var` is NOT followed), never `realpath`. The refusals below use the resolved path.
  configDir = resolve(configDirArg)
  try {
    configDirReal = realResolve(configDirArg)
  } catch (error) {
    // A spelling such as `/.vol/<dev>/<ino>` that `realpath` cannot follow: refused like every other, nothing is created or started.
    refuse(`refusing ${tilde(configDirArg)}: ${scrub((error as Error).message, root).replace(/^refusing [^:]*: /, '')}`)
  }
  // The guard of the app: the dir (symlinks resolved) is, lies inside or contains one of the real folders of any login home. `DOZER_HOME` is its input name only.
  const overlap = homeRefusal({ DOZER_HOME: configDirReal, DOZER_TEST_COPY: '1' }, loginHomes())
  if (overlap) refuse(`refusing ${tilde(configDirArg)}: it is or overlaps ${overlap.replace(/^DOZER_HOME overlaps /, '')}`)
  // The same by IDENTITY (device and inode of the dir and its ancestors against the real folders): the firmlink spelling `/System/Volumes/Data/Users/<u>/.claude` passes the string check.
  const sameFolder = realFolderOverlapByIdentity(configDir, configDirReal)
  if (sameFolder) refuse(`refusing ${tilde(configDirArg)}: it is or overlaps ${sameFolder}`)
  // The scratch folder is wiped by `makeFixture`: a config dir that is, lies in or holds it would be wiped or hold the scratch files.
  const low = configDirReal.toLowerCase()
  const lowRoot = root.toLowerCase()
  if (low === lowRoot || low.startsWith(lowRoot + sep) || lowRoot.startsWith(low + sep)) refuse(`refusing ${tilde(configDirArg)}: it is or overlaps the scratch folder ${tilde(root)}`)
  const rootSelf = idOf(root)
  // `identityChain(root)` walks the existing ancestors, so the last clause also holds while the scratch folder does not exist yet (the probe would create it inside the config dir).
  if ((rootSelf !== undefined && (identityChain(configDir).includes(rootSelf) || identityChain(configDirReal).includes(rootSelf))) || identityChain(root).includes(idOf(configDir) ?? '')) {
    refuse(`refusing ${tilde(configDirArg)}: it is or overlaps the scratch folder ${tilde(root)}`)
  }
}
const fx = makeFixture(rootArg, where)
// With `--config-dir` the CLI runs on that folder, WITHOUT the stub `security` and with the REAL HOME (slice 207, P11 and P12, as a Dozer session of that account does): the
// keychain item of the account is only found with the user's default keychain. cwd and TMPDIR stay in the scratch folder. The env is the one a session gets from `buildSessionEnv()`
// (HOME, USER, LOGNAME, SHELL, LANG, LC_*, TERM from the process, but not SSH_AUTH_SOCK and XDG_CONFIG_HOME; no credential); PATH is `/usr/bin:/bin` (that holds `/usr/bin/security` and no
// user folder), not the login-shell PATH of a session.
// A models probe needs neither the ssh agent nor XDG_CONFIG_HOME (no prompt is ever answered, no setting source is read), so both are dropped.
const { SSH_AUTH_SOCK: _sshAgent, XDG_CONFIG_HOME: _xdg, ...processEnv } = process.env
const sessionEnv =
  configDir === undefined
    ? fx.options.env
    : buildSessionEnv({ base: { ...processEnv, HOME: realHome, USER: process.env['USER'], LOGNAME: process.env['LOGNAME'], PATH: '/usr/bin:/bin', TMPDIR: join(fx.root, 'tmp') }, configDir })

// The SDK and its binary that sit next to this file: the pinned one in the repo, or the scratch install under test.
const sdkEntry = fileURLToPath(import.meta.resolve('@anthropic-ai/claude-agent-sdk'))
const sdkVersion = (JSON.parse(readFileSync(join(dirname(sdkEntry), 'package.json'), 'utf8')) as { version: string }).version
const bin = fileURLToPath(import.meta.resolve(`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`))
// The fixture mode switches the CLI's other traffic off, as the other probes do; --config-dir runs as a session does: that variable hides the signed-in catalog (docs/SDK-FACTS.md, slice 220b).
const childEnv = modelsChildEnv(sessionEnv, configDir !== undefined)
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
  if (configDir !== undefined && configDirReal !== undefined) failure = failure.split(configDir).join('<config-dir>').split(configDirReal).join('<config-dir>')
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
if (configDir === undefined) {
  printStub(fx, 'models')
  checkStubUsed(fx)
} else {
  console.log('stub security: left out (--config-dir, slice 207 P11); the CLI ran with the real HOME and the real `security` behind PATH')
  // A catalog row (a full model id, or a name with a version number) only exists once the CLI is signed in.
  const signedIn = rows.some((r) => r.value.startsWith('claude-') || /\d/.test(r.displayName))
  console.log(`signed-in: ${signedIn ? 'yes' : 'no'}`)
}
process.exit(exitCode())
