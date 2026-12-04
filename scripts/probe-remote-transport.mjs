#!/usr/bin/env node
// Slice 122a, probe T1 (transport): does `nc -U <socket>` carry bytes unchanged, alone and through the user's own ssh?
//
//   node scripts/probe-remote-transport.mjs --local                 no login, no network: a unix socket echo server in a mkdtemp folder
//   node scripts/probe-remote-transport.mjs --hello <socket> <appVersion> <testCopy 0|1>
//                                                                   sends one `hello` frame (B2.4) to a host and prints the reply frame
//   PROBE_SSH_TARGET=<target> node scripts/probe-remote-transport.mjs
//                                                                   (waldo, M1) the --local run through ssh, plus two failure forms.
//                                                                   Uses the user's real ssh and keys, so it refuses inside a Claunes
//                                                                   session, a terminal tab of the app or a Claude Code session
//                                                                   (CLAUNES_AGENTS_SESSION=1 or CLAUDECODE set), exit 2, unless
//                                                                   PROBE_SSH_BIN names a stand-in for ssh. Run it from a normal Terminal.
//
// Prints one JSON line {"probe","ok","facts"}; never a secret, a token or a prompt. Touches no home folder: the only files are in a
// mkdtemp folder under /tmp (a unix socket path is limited to 103 bytes, so not under os.tmpdir()), removed at the end (the Windows run uses os.tmpdir()/claunes-t1w-* for its known_hosts and missing-binary checks).
//   On Windows (slice 149a, run by Gunter, M-W1) the ssh mode uses %SystemRoot%\System32\OpenSSH\ssh.exe and the app's env allowlist, and adds
//   binary, envNames, sshVersion, hostKeyUnknown, missingBinary and quotedCommand to the facts:
//   PROBE_SSH_TARGET=<target> node scripts/probe-remote-transport.mjs   from a normal PowerShell window (not a Claunes terminal tab: sshRefusal)
// PROBE_SSH_BIN (default `ssh`) lets a test stand in for ssh; it is not used by the app.
// The far side runs in its own /tmp/claunes-t1.XXXXXX folder; the cleanup kills every process whose command line holds that folder
// before it removes it, and the server ends itself after SERVER_LIFETIME_S seconds if the cleanup never ran (a dropped connection).
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import path, { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const PROBE = 'T1'
const report = (ok, facts, probe = PROBE) => console.log(JSON.stringify({ probe, ok, facts }))
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const lastLine = (text) => text.trim().split('\n').filter(Boolean).pop()?.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<address>').slice(0, 200) ?? ''

/** 1 MiB holding every byte value 4096 times. */
function payload() {
  const buf = Buffer.alloc(256 * 4096)
  for (let i = 0; i < buf.length; i++) buf[i] = i % 256
  return buf
}

/** A unix socket server that echoes every byte back; any number of connections. */
function startEcho(socket) {
  return new Promise((resolve, reject) => {
    const server = net.createServer((c) => {
      c.on('error', () => {})
      c.on('data', (d) => c.write(d)) // not c.pipe(c): a socket piped to itself stalls once its own write buffer fills
    })
    server.once('error', reject)
    server.listen(socket, () => resolve(server))
  })
}

/** Reads from `child.stdout` until `count` bytes arrived or `ms` passed. */
function collect(child, count, ms) {
  return new Promise((resolve) => {
    const chunks = []
    let got = 0
    const done = () => {
      clearTimeout(timer)
      child.stdout.off('data', onData)
      resolve(Buffer.concat(chunks))
    }
    const onData = (d) => {
      chunks.push(d)
      got += d.length
      if (got >= count) done()
    }
    const timer = setTimeout(done, ms)
    child.stdout.on('data', onData)
  })
}

/** Runs the 1 MiB check and the 1000-frame timing through one connection that `command args` opens. */
async function runThrough(command, args, env) {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env })
  child.stdin.on('error', () => {})
  let stderr = ''
  child.stderr.on('data', (d) => (stderr += d.toString()))
  const exited = new Promise((r) => child.once('exit', (code, signal) => r(code ?? signal)))
  const sent = payload()
  const back = collect(child, sent.length, 60000)
  child.stdin.write(sent)
  const received = await back
  const bytesEqual = received.length === sent.length && received.equals(sent)
  // 1000 frames of 200 bytes (199 characters and a line feed), one at a time.
  const times = []
  let framesOk = true
  for (let i = 0; i < 1000; i++) {
    const frame = Buffer.from(`${JSON.stringify({ t: 'x', n: i, pad: 'p'.repeat(170) })}`.padEnd(199, ' ').slice(0, 199) + '\n')
    const start = process.hrtime.bigint()
    const reply = collect(child, frame.length, 10000)
    child.stdin.write(frame)
    const echoed = await reply
    times.push(Number(process.hrtime.bigint() - start) / 1e6)
    if (!echoed.equals(frame)) {
      framesOk = false
      break
    }
  }
  child.kill('SIGTERM')
  const exitCode = await Promise.race([exited, wait(2000).then(() => null)])
  times.sort((a, b) => a - b)
  const median = times.length ? times[Math.floor(times.length / 2)] : null
  return { bytesEqual, bytesSent: sent.length, bytesBack: received.length, framesOk, frames: times.length, medianMs: median === null ? null : Math.round(median * 1000) / 1000, exitCode, stderrLast: lastLine(stderr) }
}

async function local() {
  const dir = mkdtempSync('/tmp/claunes-t1-')
  const socket = join(dir, 's')
  const server = await startEcho(socket)
  try {
    const run = await runThrough('nc', ['-U', socket])
    const ok = run.bytesEqual && run.framesOk
    report(ok, { mode: 'local', nc: 'nc -U <socket>', socketBytes: Buffer.byteLength(socket), ...run })
    return ok
  } finally {
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

async function hello(socket, appVersion, testCopy) {
  if (!socket || !appVersion || (testCopy !== '0' && testCopy !== '1')) {
    console.error('usage: probe-remote-transport.mjs --hello <socket> <appVersion> <testCopy 0|1>')
    return false
  }
  const frame = { t: 'hello', protocol: 1, appVersion, name: 'probe', testCopy: testCopy === '1' }
  const reply = await new Promise((resolve) => {
    const c = net.connect(socket)
    let text = ''
    const timer = setTimeout(() => {
      c.destroy()
      resolve({ error: 'no reply within 5 s' })
    }, 5000)
    c.on('connect', () => c.write(JSON.stringify(frame) + '\n'))
    c.on('data', (d) => {
      text += d.toString()
      const nl = text.indexOf('\n')
      if (nl >= 0) {
        clearTimeout(timer)
        c.destroy()
        try {
          resolve(JSON.parse(text.slice(0, nl)))
        } catch {
          resolve({ error: 'reply is not JSON' })
        }
      }
    })
    c.on('error', (e) => {
      clearTimeout(timer)
      resolve({ error: e.code ?? 'connect failed' })
    })
  })
  const ok = !reply.error && typeof reply.t === 'string'
  report(ok, { mode: 'hello', sent: frame, reply }, 'T1-hello')
  return ok
}

/** Seconds after which the far-side server cleans up by itself. */
export const SERVER_LIFETIME_S = 180
const DIR_PATTERN = /^\/tmp\/claunes-t1\.[A-Za-z0-9]+$/

/** A regex for `pkill -f` that matches the folder in other processes' command lines but not in the command that holds it (`[/]`). */
const killPattern = (dir) => `[/]${dir.slice(1).replace(/\./g, '[.]')}/`

/** The far-side echo server: one connection (the fifo loop) in a mktemp folder, with a watchdog that kills it and removes the folder. */
export const SERVER_COMMAND = `D=$(mktemp -d /tmp/claunes-t1.XXXXXX); echo "$D"; mkfifo "$D/f"; ( sleep ${SERVER_LIFETIME_S}; pkill -f "[/]tmp/claunes-t1[.]\${D##*.}/"; rm -r "$D" ) >/dev/null 2>&1 & echo $! > "$D/w"; cat "$D/f" | nc -lU "$D/s" > "$D/f"`

/** The far-side cleanup of a folder the server made: kills its processes (server loop and client), then removes it. Throws for any other path. */
export function cleanupCommand(dir) {
  if (!DIR_PATTERN.test(dir)) throw new Error('not a folder of this probe')
  // The watchdog subshell (pid in <dir>/w) and its sleep go first, then the server loop and the client; the `[/]` keeps pkill off this command.
  // The folder is named once, without a slash after it, so the command line of this very shell does not match the pattern it kills by.
  return `D=${dir}; W=$(cat "$D/w" 2>/dev/null); if [ -n "$W" ]; then pkill -P "$W"; kill "$W"; fi; pkill -f "${killPattern(dir)}"; sleep 0.3; rm -r "$D"`
}

/** The reason this probe must not run the ssh mode here, or null: it uses the user's real ssh, so not inside a session (like `refuseInSession`). */
export function sshRefusal(env) {
  if (env.PROBE_SSH_BIN) return null
  const marked = ['CLAUNES_AGENTS_SESSION', 'CLAUDECODE'].filter((n) => (n === 'CLAUDECODE' ? env[n] !== undefined && env[n] !== '' : env[n] === '1'))
  if (marked.length === 0) return null
  return `refusing: ${marked.join(' and ')} is set (this runs inside a Claunes session, a terminal tab of the app or a Claude Code session). Run this probe from a normal Terminal window, by waldo.`
}

/** The names the app lets through to ssh on Windows, besides HOME, USER, SSH_AUTH_SOCK, LANG and PATH (slice 149a; kept equal to src/main/remote/ssh.ts). */
export const WINDOWS_SSH_ENV_NAMES = ['SystemRoot', 'windir', 'USERPROFILE', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'ProgramData']

/** The ssh binary of the probe: PROBE_SSH_BIN, else Windows' own OpenSSH on win32, else `ssh`. */
export function probeSshBinary(env, platform) {
  if (env.PROBE_SSH_BIN) return env.PROBE_SSH_BIN
  if (platform === 'win32') return path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe')
  return 'ssh'
}

/** The env of every ssh child: on win32 an allowlist, elsewhere `env` itself (the Mac run is unchanged). */
export function probeSshEnv(env, platform) {
  if (platform !== 'win32') return env
  const out = {}
  for (const name of ['HOME', 'USER', 'SSH_AUTH_SOCK', 'LANG', 'PATH', ...WINDOWS_SSH_ENV_NAMES]) if (env[name] !== undefined) out[name] = env[name]
  return out
}

const SSH_OPTIONS = ['-T', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '--']

async function viaSsh(target) {
  const ssh = probeSshBinary(process.env, process.platform)
  const sshEnv = probeSshEnv(process.env, process.platform)
  const windows = process.platform === 'win32'
  // The echo server on the far side: one connection (the fifo loop), in a mktemp folder there.
  const serverChild = spawn(ssh, [...SSH_OPTIONS, target, SERVER_COMMAND], { stdio: ['ignore', 'pipe', 'pipe'], env: sshEnv })
  let dir = ''
  await new Promise((resolve) => {
    let text = ''
    const timer = setTimeout(resolve, 20000)
    serverChild.stdout.on('data', (d) => {
      text += d.toString()
      if (text.includes('\n')) {
        dir = text.split('\n')[0].trim()
        clearTimeout(timer)
        resolve()
      }
    })
    serverChild.once('exit', () => {
      clearTimeout(timer)
      resolve()
    })
  })
  if (!DIR_PATTERN.test(dir)) {
    serverChild.kill('SIGTERM')
    report(false, { mode: 'ssh', error: 'could not start the echo server on the target', hint: 'Remote Login on, key login without a password prompt' })
    return false
  }
  await wait(500)
  const facts = { mode: 'ssh', remoteCommand: 'exec nc -U "<remote socket>"', remoteFolder: dir }
  let ok = false
  try {
    const run = await runThrough(ssh, [...SSH_OPTIONS, target, `exec nc -U "${dir}/s"`], sshEnv)
    Object.assign(facts, run)
    ok = run.bytesEqual && run.framesOk
    // Failure forms: an unknown host name, and a socket path that does not exist.
    const unknown = await runFailure(ssh, [...SSH_OPTIONS, 'claunes-probe-unknown-host.invalid', 'exec nc -U "/nonexistent/host.sock"'], sshEnv)
    const missing = await runFailure(ssh, [...SSH_OPTIONS, target, `exec nc -U "${dir}/missing.sock"`], sshEnv)
    Object.assign(facts, { unknownHost: unknown, missingSocket: missing })
    if (windows) Object.assign(facts, await windowsFacts(ssh, sshEnv, target, run))
  } finally {
    serverChild.kill('SIGTERM')
    await runFailure(ssh, [...SSH_OPTIONS, target, cleanupCommand(dir)], sshEnv)
  }
  report(ok, facts)
  return ok
}

/** The extra facts of the Windows run (slice 149a A3). */
async function windowsFacts(ssh, sshEnv, target, run) {
  const tmp = mkdtempSync(join(os.tmpdir(), 'claunes-t1w-'))
  try {
    const version = await runFailure(ssh, ['-V'], sshEnv)
    const known = join(tmp, 'known_hosts')
    writeFileSync(known, '')
    const hostKeyUnknown = await runFailure(ssh, [...SSH_OPTIONS.slice(0, -1), '-o', `UserKnownHostsFile=${known}`, '-o', `GlobalKnownHostsFile=${known}`, '--', target, 'exec nc -U "/nonexistent/host.sock"'], sshEnv)
    const missingBinary = await new Promise((resolve) => {
      const child = spawn(join(tmp, 'no-ssh.exe'), [], { stdio: 'ignore' })
      child.once('error', (e) => resolve(e.code ?? 'error'))
      child.once('exit', () => resolve('started'))
    })
    return { binary: ssh, envNames: Object.keys(sshEnv).sort(), sshVersion: version.stderrLast, hostKeyUnknown, missingBinary, quotedCommand: run.bytesEqual && run.framesOk }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

async function runFailure(command, args, env) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], env })
  let stderr = ''
  child.stderr.on('data', (d) => (stderr += d.toString()))
  const code = await Promise.race([new Promise((r) => child.once('exit', (c, sig) => r(c ?? sig))), wait(20000).then(() => 'timeout')])
  if (code === 'timeout') child.kill('SIGTERM')
  return { exitCode: code, stderrLast: lastLine(stderr) }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2)
  let ok
  if (argv[0] === '--local') ok = await local()
  else if (argv[0] === '--hello') ok = await hello(argv[1], argv[2], argv[3])
  else if (process.env.PROBE_SSH_TARGET) {
    const refusal = sshRefusal(process.env)
    if (refusal) {
      console.error(refusal)
      process.exit(2)
    }
    ok = await viaSsh(process.env.PROBE_SSH_TARGET)
  } else {
    console.error('usage: probe-remote-transport.mjs --local | --hello <socket> <appVersion> <testCopy 0|1> | PROBE_SSH_TARGET=<target> probe-remote-transport.mjs (Windows: from a normal PowerShell window, not a Claunes terminal tab)')
    ok = false
  }
  process.exit(ok ? 0 : 1)
}
