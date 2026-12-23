#!/usr/bin/env node
// Slice 224 (decisions 114, 2602, 2603): run the no-login Claude probes on the SDK of a base ref and on the installed one, and compare.
//
//   node scripts/bump-probes.mjs run --base-ref <ref> --out <dir>   exit 0 all ran, 2 a probe could not run
//   node scripts/bump-probes.mjs compare <dir>                      exit 0 equal, 1 different, 2 a probe did not run
//
// `run` needs an empty or new <dir>; it installs the old SDK in <dir>/old, links the repo's node_modules as <dir>/new, and runs each
// probe with a scratch HOME, CLAUDE_CONFIG_DIR and TMPDIR, a stub `security` first on PATH (the real keychain is never called) and an
// env that holds no token. No login and no model: the probes that need a model use a mock on 127.0.0.1. macOS only.
import { execFile, spawn } from 'node:child_process'
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { compareResults, PROBES, resultOf } from './lib/bumpProbes.mjs'

const exec = promisify(execFile)
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SDK = '@anthropic-ai/claude-agent-sdk'
const SIDES = ['old', 'new']
const AT_ONCE = 2
const TIMEOUT_MS = 600_000

class Refusal extends Error {}

/** `realpath` of the longest existing prefix of `path`, plus the rest. */
function deep(path) {
  const rest = []
  let current = resolve(path)
  for (;;) {
    try {
      return join(realpathSync.native(current), ...rest.reverse())
    } catch {
      const parent = dirname(current)
      if (parent === current) return resolve(path)
      rest.push(basename(current))
      current = parent
    }
  }
}

/** The scratch folder must not be, lie in or contain a real data folder of the user (decision 114 and the safety rules). */
function refuseReal(out) {
  const candidate = deep(out).toLowerCase()
  for (const home of new Set([homedir(), userInfo().homedir])) {
    for (const name of ['.claude', '.dozer', '.claunes', '.clauth']) {
      const real = deep(join(home, name)).toLowerCase()
      if (candidate === real || candidate.startsWith(real + sep) || real.startsWith(candidate.endsWith(sep) ? candidate : candidate + sep)) {
        throw new Refusal(`refusing ${out}: it overlaps ~/${name}`)
      }
    }
  }
}

/** The exact SDK version of the base ref, and the versions its lock holds for the SDK's peer dependencies. */
async function baseVersions(ref) {
  if (ref.startsWith('-')) throw new Refusal(`bad base ref ${ref}`)
  const show = async (file) => JSON.parse((await exec('git', ['show', `${ref}:${file}`], { cwd: repo, maxBuffer: 64 * 1024 * 1024 })).stdout)
  const version = (await show('package.json')).dependencies?.[SDK]
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version ?? '')) throw new Refusal(`${ref}: package.json does not pin ${SDK} to an exact version`)
  const packages = (await show('package-lock.json')).packages ?? {}
  const peers = Object.keys(packages[`node_modules/${SDK}`]?.peerDependencies ?? {})
  return { version, install: [`${SDK}@${version}`, ...peers.flatMap((p) => (packages[`node_modules/${p}`] ? [`${p}@${packages[`node_modules/${p}`].version}`] : []))] }
}

const installedVersion = (side) => JSON.parse(readFileSync(join(side, 'node_modules', SDK, 'package.json'), 'utf8')).version

const running = new Set()
const stop = (pid) => {
  try {
    process.kill(-pid, 'SIGKILL') // the probe's own process group: the probe and the `claude` it started
  } catch {
    // already gone
  }
}
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    for (const pid of running) stop(pid)
    process.exit(130)
  })
}

/** Bundles one probe into one side and runs it. Writes `<probe>.txt` and, when it ran to an end, `<probe>.exit`. Returns whether it ran. */
async function runProbe(out, side, probe) {
  const folder = join(out, side)
  const text = join(folder, `${probe.id}.txt`)
  const bundle = join(folder, 'probe', `${probe.id}.mjs`)
  try {
    await exec(join(repo, 'node_modules/.bin/rolldown'), [`scripts/${probe.script}.ts`, '--platform', 'node', '--format', 'esm', '--external', SDK, '--file', bundle], { cwd: repo })
  } catch (error) {
    writeFileSync(text, `bump-probes: the bundle failed\n${error.stdout ?? ''}${error.stderr ?? error.message}\n`)
    return false
  }
  const scratch = join(folder, `scratch-${probe.id}`)
  mkdirSync(scratch, { recursive: true })
  const env = {
    HOME: join(scratch, 'home'),
    CLAUDE_CONFIG_DIR: join(scratch, 'account'),
    TMPDIR: out, // the probes accept a scratch folder only strictly inside the temp dir
    PATH: `${join(out, 'stubs')}:/usr/bin:/bin`,
    USER: userInfo().username,
    LOGNAME: userInfo().username,
    LANG: 'en_US.UTF-8'
  }
  return new Promise((done) => {
    let output = ''
    let timedOut = false
    const child = spawn(process.execPath, [bundle, probe.nested ? join(scratch, 'fixture') : scratch, ...probe.args], { cwd: folder, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] })
    running.add(child.pid)
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    const timer = setTimeout(() => {
      timedOut = true
      stop(child.pid)
    }, TIMEOUT_MS)
    const end = (code, note) => {
      clearTimeout(timer)
      stop(child.pid) // whatever the probe left behind
      running.delete(child.pid)
      writeFileSync(text, output + note)
      if (code === null || timedOut) return done(false)
      writeFileSync(join(folder, `${probe.id}.exit`), `${code}\n`)
      done(resultOf(probe.id, output, code).lines.length > 0)
    }
    child.on('error', (error) => end(null, `bump-probes: ${error.message}\n`))
    child.on('close', (code, signal) => end(code, timedOut ? `bump-probes: timeout after ${TIMEOUT_MS / 1000} s\n` : signal ? `bump-probes: ended by ${signal}\n` : ''))
  })
}

async function run(baseRef, outArg) {
  refuseReal(outArg)
  if (existsSync(outArg) && readdirSync(outArg).length > 0) throw new Refusal(`refusing ${outArg}: it is not empty`)
  if (process.platform === 'win32') throw new Refusal('the probes run on macOS and Linux only')
  const base = await baseVersions(baseRef)
  mkdirSync(outArg, { recursive: true })
  const out = realpathSync.native(outArg)
  for (const side of SIDES) {
    mkdirSync(join(out, side, 'probe'), { recursive: true })
    mkdirSync(join(out, side, '.claude'), { recursive: true })
    // probe-bash-permissions reads the repo's own allow rules from its working folder.
    copyFileSync(join(repo, '.claude/settings.json'), join(out, side, '.claude/settings.json'))
  }
  mkdirSync(join(out, 'stubs'), { recursive: true })
  writeFileSync(join(out, 'stubs/security'), '#!/bin/sh\nexit 44\n')
  chmodSync(join(out, 'stubs/security'), 0o755)
  writeFileSync(join(out, 'old/package.json'), '{ "private": true }\n')
  await exec('npm', ['install', '--save-exact', '--no-audit', '--no-fund', ...base.install], { cwd: join(out, 'old'), maxBuffer: 64 * 1024 * 1024 })
  symlinkSync(join(repo, 'node_modules'), join(out, 'new/node_modules'), 'dir')
  console.log(`old SDK ${installedVersion(join(out, 'old'))} (${baseRef}), new SDK ${installedVersion(join(out, 'new'))}`)

  const jobs = PROBES.flatMap((probe) => SIDES.map((side) => ({ probe, side })))
  let ran = true
  const worker = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const started = Date.now()
      const ok = await runProbe(out, job.side, job.probe)
      ran &&= ok
      console.log(`${job.side} ${job.probe.id}: ${ok ? 'ran' : 'DID NOT RUN'} (${Math.round((Date.now() - started) / 1000)} s)`)
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker))
  return ran ? 0 : 2
}

function compare(dir) {
  const results = { old: {}, new: {} }
  const missing = []
  const output = (side, id) => {
    try {
      return readFileSync(join(dir, side, `${id}.txt`), 'utf8')
    } catch {
      return ''
    }
  }
  for (const { id } of PROBES) {
    for (const side of SIDES) {
      let exit = NaN
      try {
        exit = Number.parseInt(readFileSync(join(dir, side, `${id}.exit`), 'utf8'), 10)
      } catch {
        // no exit file: the probe did not run to an end
      }
      const result = resultOf(id, output(side, id), exit)
      if (Number.isNaN(exit) || result.lines.length === 0) missing.push({ id, side })
      else results[side][id] = result
    }
  }
  const both = PROBES.map((p) => p.id).filter((id) => !missing.some((m) => m.id === id))
  const pick = (side) => Object.fromEntries(both.map((id) => [id, results[side][id]]))
  const { diffs, recorded } = compareResults(pick('old'), pick('new'))

  const cell = (r) => (r ? `exit ${r.exit}, ${r.lines.filter((l) => l.startsWith('PASS ')).length} PASS, ${r.lines.filter((l) => l.startsWith('FAIL ')).length} FAIL` : 'did not run')
  const table = ['| probe | old | new | verdict |', '| --- | --- | --- | --- |']
  for (const { id } of PROBES) {
    const verdict = !both.includes(id) ? 'did not run' : diffs.some((d) => d.startsWith(`${id}: `)) ? 'different' : 'equal'
    table.push(`| ${id} | ${cell(results.old[id])} | ${cell(results.new[id])} | ${verdict} |`)
  }
  const lines = [
    ...missing.map((m) => `bump-probes: ${m.id}: did not run on ${m.side}`),
    ...diffs.map((d) => `bump-probes: ${d}`),
    ...recorded.map((r) => `bump-probes: recorded (both sides): ${r}`)
  ]
  console.log([...table, ...lines].join('\n'))
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## bump-probes\n\n${table.join('\n')}\n\n${lines.map((l) => `- \`${l.replaceAll('`', "'")}\``).join('\n')}\n`)
  // The output of a probe that differs or did not run, so the log says why (the probes print no secret).
  for (const { id } of PROBES) {
    if (both.includes(id) && !diffs.some((d) => d.startsWith(`${id}: `))) continue
    for (const side of SIDES) console.log(`\n----- ${side} ${id} -----\n${output(side, id).slice(-8000)}`)
  }
  return missing.length > 0 ? 2 : diffs.length > 0 ? 1 : 0
}

const [command, ...args] = process.argv.slice(2)
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
try {
  if (command === 'run' && flag('--base-ref') && flag('--out')) process.exitCode = await run(flag('--base-ref'), flag('--out'))
  else if (command === 'compare' && args.length === 1) process.exitCode = compare(args[0])
  else {
    console.error('usage: bump-probes.mjs run --base-ref <ref> --out <dir> | compare <dir>')
    process.exitCode = 64
  }
} catch (error) {
  console.error(`bump-probes: ${error instanceof Refusal ? error.message : (error.stderr || error.message)}`)
  process.exitCode = 2
}
