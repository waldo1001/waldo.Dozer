#!/usr/bin/env node
// Slice 117b (B8): launches a TEST COPY of the Windows build, minimises its window, prints the window text and stops only its own child.
// Usage: CLAUNES_HOME=<scratch> node scripts/smoke-windows.mjs <exe|latest> <port>
// Exit 0 ok, 1 the text never appeared, 2 refused, 3 the port never answered.
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { childGone, latestBuildExe, mayKillChild } from './lib/windowsBuilds.mjs'

const REFUSE = 'smoke-windows: set CLAUNES_HOME to a scratch folder'
const home = process.env.CLAUNES_HOME
const fold = (p) => (process.platform === 'win32' ? p.toLowerCase() : p)
const inside = (p, dir) => fold(p) === fold(dir) || fold(p).startsWith(fold(dir) + sep)
if (!home || ['.claunes', '.claude', '.clauth'].some((d) => inside(resolve(home), join(homedir(), d)))) {
  console.error(REFUSE)
  process.exit(2)
}

const root = resolve(import.meta.dirname, '..')
const arg = process.argv[2]
const port = Number(process.argv[3])
const exe = arg === 'latest' ? latestBuildExe(root) : arg
if (!exe || !Number.isInteger(port)) {
  console.error('usage: node scripts/smoke-windows.mjs <exe|latest> <port>')
  process.exit(2)
}

const getJson = async (url) => (await fetch(url, { signal: AbortSignal.timeout(5000) })).json()
// Diagnostics (report only, bounded): who runs the smoke and the rights of the two scratch folders, and the tail of the app's own log.
const sys32 = `${process.env.SystemRoot || 'C:\\Windows'}\\System32`
function diag(label, file, args) {
  const r = spawnSync(file, args, { encoding: 'utf8', timeout: 10000, windowsHide: true })
  console.log(`smoke-windows: ${label}\n${(r.stdout || '') + (r.stderr || '')}`.trimEnd())
}
function diagnose() {
  if (process.platform !== 'win32') return
  diag('whoami /user', `${sys32}\\whoami.exe`, ['/user'])
  for (const f of [home, join(home, 'electron-user-data')]) diag(`icacls ${f}`, `${sys32}\\icacls.exe`, [f])
}
function appLogTail() {
  try {
    const dir = join(home, 'logs')
    for (const f of readdirSync(dir).sort().slice(-1)) {
      console.error(`smoke-windows: ${join(dir, f)} (tail)\n${readFileSync(join(dir, f), 'utf8').slice(-2000)}`)
    }
  } catch {
    console.error('smoke-windows: no app log found')
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
mkdirSync(join(home, 'electron-user-data'), { recursive: true })
const child = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${join(home, 'electron-user-data')}`], {
  env: { ...process.env, CLAUNES_HOME: home, CLAUNES_TEST_COPY: '1', CLAUNES_FAKE_SDK: '1', CLAUNES_FAKE_LOGIN: '1' },
  stdio: ['ignore', 'ignore', 'pipe']
})
let errTail = ''
child.stderr.on('data', (d) => (errTail = (errTail + d).slice(-1500)))
child.on('exit', (c, sig) => console.error(`smoke-windows: the test copy exited (code ${c}, signal ${sig})`))
child.on('error', (e) => {
  child.spawnFailed = true
  console.error(`smoke-windows: cannot start ${exe}: ${e.message}`)
})

function stop() {
  if (mayKillChild(child)) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
}

async function cdp(wsUrl, calls) {
  const ws = new WebSocket(wsUrl)
  let fail = () => {}
  const dead = new Promise((_, rej) => {
    fail = rej
    ws.onclose = () => rej(new Error('socket closed'))
    ws.onerror = () => rej(new Error('socket error'))
  })
  dead.catch(() => {})
  const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms).unref())
  try {
    await Promise.race([new Promise((res) => (ws.onopen = res)), dead, timeout(5000)])
    const out = []
    for (const [i, [method, params]] of calls.entries()) {
      const reply = new Promise((res) => {
        ws.onmessage = (m) => {
          const j = JSON.parse(m.data)
          if (j.id === i + 1) res(j)
        }
      })
      ws.send(JSON.stringify({ id: i + 1, method, params }))
      out.push(await Promise.race([reply, dead, timeout(10000)]))
    }
    return out
  } finally {
    fail(new Error('done'))
    try {
      ws.close()
    } catch {
      /* already closed */
    }
  }
}

// One watchdog for the whole run: a hung page must not hold the runner.
setTimeout(() => {
  console.error('smoke-windows: watchdog: no result within 90 s')
  appLogTail()
  stop()
  process.exit(code === 1 ? 1 : 3) // 1 once the port answered, else 3
}, 90000).unref()

let code = 3
try {
  let version
  for (let i = 0; i < 60 && !childGone(child) && !version; i++) {
    try {
      version = await getJson(`http://127.0.0.1:${port}/json/version`)
    } catch {
      await sleep(500)
    }
  }
  if (version) {
    code = 1
    const pageTarget = async () => (await getJson(`http://127.0.0.1:${port}/json`)).find((t) => t.type === 'page')
    let page
    for (let i = 0; i < 60 && !page; i++) {
      page = await pageTarget().catch(() => undefined)
      if (!page) await sleep(500)
    }
    if (page) {
      try {
        const [w] = await cdp(version.webSocketDebuggerUrl, [['Browser.getWindowForTarget', { targetId: page.id }]])
        await cdp(version.webSocketDebuggerUrl, [['Browser.setWindowBounds', { windowId: w.result.windowId, bounds: { windowState: 'minimized' } }]])
      } catch (e) {
        console.error(`smoke-windows: could not minimise the window: ${e?.message ?? e}`)
      }
      for (let i = 0; i < 60 && code !== 0; i++) {
        try {
          const [r] = await cdp(page.webSocketDebuggerUrl, [['Runtime.evaluate', { expression: 'document.body.innerText' }]])
          const text = String(r.result?.result?.value ?? '')
          if (text.includes('Test copy — not your real app')) {
            console.log(text.slice(0, 400))
            code = 0
          }
        } catch {
          /* page still loading */
        }
        if (code !== 0) await sleep(500)
      }
    }
    if (code !== 0) console.error('smoke-windows: the test copy banner never appeared')
  } else {
    console.error(
      child.exitCode !== null
        ? `smoke-windows: the test copy exited with code ${child.exitCode}`
        : `smoke-windows: port ${port} never answered`
    )
  }
} finally {
  stop()
  if (code !== 0) {
    if (errTail) console.error(`smoke-windows: stderr of the test copy:\n${errTail}`)
    appLogTail()
    diagnose()
  }
}
process.exit(code)
