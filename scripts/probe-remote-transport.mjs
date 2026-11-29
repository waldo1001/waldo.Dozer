#!/usr/bin/env node
// Slice 122a, probe T1 (transport): does `nc -U <socket>` carry bytes unchanged, alone and through the user's own ssh?
//
//   node scripts/probe-remote-transport.mjs --local                 no login, no network: a unix socket echo server in a mkdtemp folder
//   node scripts/probe-remote-transport.mjs --hello <socket> <appVersion> <testCopy 0|1>
//                                                                   sends one `hello` frame (B2.4) to a host and prints the reply frame
//   PROBE_SSH_TARGET=<target> node scripts/probe-remote-transport.mjs
//                                                                   (waldo, M1) the --local run through ssh, plus two failure forms
//
// Prints one JSON line {"probe","ok","facts"}; never a secret, a token or a prompt. Touches no home folder: the only files are in a
// mkdtemp folder under /tmp (a unix socket path is limited to 103 bytes, so not under os.tmpdir()), removed at the end.
// PROBE_SSH_BIN (default `ssh`) lets a test stand in for ssh; it is not used by the app.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import { join } from 'node:path'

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
async function runThrough(command, args) {
  const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] })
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

const SSH_OPTIONS = ['-T', '-o', 'BatchMode=yes', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3', '--']

async function viaSsh(target) {
  const ssh = process.env.PROBE_SSH_BIN || 'ssh'
  // The echo server on the far side: one connection (the fifo loop), in a mktemp folder there.
  const serverCommand = 'D=$(mktemp -d /tmp/claunes-t1.XXXXXX); echo "$D"; mkfifo "$D/f"; cat "$D/f" | nc -lU "$D/s" > "$D/f"'
  const serverChild = spawn(ssh, [...SSH_OPTIONS, target, serverCommand], { stdio: ['ignore', 'pipe', 'pipe'] })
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
  if (!/^\/tmp\/claunes-t1\.[A-Za-z0-9]+$/.test(dir)) {
    serverChild.kill('SIGTERM')
    report(false, { mode: 'ssh', error: 'could not start the echo server on the target', hint: 'Remote Login on, key login without a password prompt' })
    return false
  }
  await wait(500)
  const facts = { mode: 'ssh', remoteCommand: 'exec nc -U "<remote socket>"' }
  let ok = false
  try {
    const run = await runThrough(ssh, [...SSH_OPTIONS, target, `exec nc -U "${dir}/s"`])
    Object.assign(facts, run)
    ok = run.bytesEqual && run.framesOk
    // Failure forms: an unknown host name, and a socket path that does not exist.
    const unknown = await runFailure(ssh, [...SSH_OPTIONS, 'claunes-probe-unknown-host.invalid', 'exec nc -U "/nonexistent/host.sock"'])
    const missing = await runFailure(ssh, [...SSH_OPTIONS, target, `exec nc -U "${dir}/missing.sock"`])
    Object.assign(facts, { unknownHost: unknown, missingSocket: missing })
  } finally {
    serverChild.kill('SIGTERM')
    await runFailure(ssh, [...SSH_OPTIONS, target, `rm -r "${dir}"`])
  }
  report(ok, facts)
  return ok
}

async function runFailure(command, args) {
  const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  let stderr = ''
  child.stderr.on('data', (d) => (stderr += d.toString()))
  const code = await Promise.race([new Promise((r) => child.once('exit', (c, sig) => r(c ?? sig))), wait(20000).then(() => 'timeout')])
  if (code === 'timeout') child.kill('SIGTERM')
  return { exitCode: code, stderrLast: lastLine(stderr) }
}

const argv = process.argv.slice(2)
let ok
if (argv[0] === '--local') ok = await local()
else if (argv[0] === '--hello') ok = await hello(argv[1], argv[2], argv[3])
else if (process.env.PROBE_SSH_TARGET) ok = await viaSsh(process.env.PROBE_SSH_TARGET)
else {
  console.error('usage: probe-remote-transport.mjs --local | --hello <socket> <appVersion> <testCopy 0|1> | PROBE_SSH_TARGET=<target> probe-remote-transport.mjs')
  ok = false
}
process.exit(ok ? 0 : 1)
