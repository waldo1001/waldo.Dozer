#!/usr/bin/env node
// Slice 117b (B8): launches a TEST COPY of the Windows build, minimises its window, prints the window text and stops only its own child.
// Usage: CLAUNES_HOME=<scratch> node scripts/smoke-windows.mjs <exe|latest> <port>
// Exit 0 ok, 1 the text never appeared, 2 refused, 3 the port never answered.
import { spawn, spawnSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { latestBuildExe } from './lib/windowsBuilds.mjs'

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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const child = spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${join(home, 'electron-user-data')}`], {
  env: { ...process.env, CLAUNES_HOME: home, CLAUNES_TEST_COPY: '1', CLAUNES_FAKE_SDK: '1', CLAUNES_FAKE_LOGIN: '1' },
  stdio: 'ignore'
})
let spawnFailed = false
child.on('error', (e) => {
  spawnFailed = true
  console.error(`smoke-windows: cannot start ${exe}: ${e.message}`)
})

function stop() {
  if (child.pid && !spawnFailed) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
}

async function cdp(wsUrl, calls) {
  const ws = new WebSocket(wsUrl)
  await new Promise((res, rej) => {
    ws.onopen = res
    ws.onerror = rej
  })
  const out = []
  for (const [i, [method, params]] of calls.entries()) {
    const reply = new Promise((res) => {
      ws.onmessage = (m) => {
        const j = JSON.parse(m.data)
        if (j.id === i + 1) res(j)
      }
    })
    ws.send(JSON.stringify({ id: i + 1, method, params }))
    out.push(await reply)
  }
  ws.close()
  return out
}

let code = 3
try {
  let version
  for (let i = 0; i < 60 && !spawnFailed && !version; i++) {
    try {
      version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()
    } catch {
      await sleep(500)
    }
  }
  if (version) {
    code = 1
    const pageTarget = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page')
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
    console.error(`smoke-windows: port ${port} never answered`)
  }
} finally {
  stop()
}
process.exit(code)
