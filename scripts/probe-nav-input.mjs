// Slice 158b, step 1 (spec rule 16): which input events reach Electron for the mouse side buttons and the trackpad swipe,
// answered before any product code. No app code, no preload: a visible 400x300 window of its own with an inline page.
// Usage: npx electron scripts/probe-nav-input.mjs --user-data-dir="$(mktemp -d)"
// Logs for 60 seconds (PROBE_SECONDS overrides, for a test run) every renderer mouseup / auxclick with its button, every
// BrowserWindow 'swipe' event with its direction, and every 'app-command' with its command name; then prints the log and quits.
// M1 (Mac): press the mouse's back and forward side buttons, swipe left and right with two and then three fingers.
// M2 (Windows): press the mouse's back and forward side buttons. Paste the whole output back.
import { app, BrowserWindow } from 'electron'
import process from 'node:process'

const SECONDS = Number(process.env.PROBE_SECONDS) > 0 ? Number(process.env.PROBE_SECONDS) : 60
const events = []
let t0 = 0
const record = (source, detail) => {
  const line = `${((Date.now() - t0) / 1000).toFixed(2)}s ${source} ${detail}`
  events.push({ source, line })
  console.log(`event ${line}`)
}

const PAGE = `<!doctype html><meta charset="utf-8"><title>Claunes nav-input probe</title>
<body style="font:14px system-ui;margin:16px">
<b>Navigation input probe</b>
<p>Press the mouse side buttons (back, forward) and swipe on the trackpad (two and three fingers, left and right) over this window.</p>
<p id="left">Time left: </p><pre id="log" style="font-size:11px"></pre>
<script>
  window.__probe = []
  const push = (type, e) => window.__probe.push(type + ' button=' + e.button + ' buttons=' + e.buttons)
  window.addEventListener('mouseup', (e) => push('mouseup', e), true)
  window.addEventListener('auxclick', (e) => push('auxclick', e), true)
  window.addEventListener('contextmenu', () => window.__probe.push('contextmenu'), true)
</script></body>`

async function main() {
  console.log(
    `probe-nav-input: platform=${process.platform} arch=${process.arch} electron=${process.versions.electron} chrome=${process.versions.chrome} os=${process.getSystemVersion?.() ?? 'unknown'}`
  )
  await app.whenReady()
  const win = new BrowserWindow({
    width: 400,
    height: 300,
    show: true,
    title: 'Claunes nav-input probe',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  win.on('swipe', (_event, direction) => record('swipe', `direction=${direction}`))
  win.on('app-command', (_event, command) => record('app-command', `command=${command}`))
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE))
  t0 = Date.now()
  console.log(`probe-nav-input: logging for ${SECONDS} s; press the buttons and swipe now`)

  if (process.env.PROBE_SELFTEST === '1') {
    // test run only: a synthetic middle click proves the renderer log path (a real run needs no help)
    for (const type of ['mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x: 50, y: 50, button: 'middle', clickCount: 1 })
  }
  const poll = setInterval(async () => {
    if (win.isDestroyed()) return
    const left = Math.max(0, SECONDS - Math.round((Date.now() - t0) / 1000))
    try {
      const drained = await win.webContents.executeJavaScript(
        `document.getElementById('left').textContent = 'Time left: ${left} s'; window.__probe.splice(0)`
      )
      for (const item of drained) record('renderer', item)
      await win.webContents.executeJavaScript(
        `document.getElementById('log').textContent = ${JSON.stringify(events.slice(-12).map((e) => e.line).join('\n'))}`
      )
    } catch {
      /* the window is closing */
    }
  }, 250)

  await new Promise((resolve) => {
    const timer = setTimeout(resolve, SECONDS * 1000)
    win.on('closed', () => {
      clearTimeout(timer)
      resolve()
    })
  })
  clearInterval(poll)

  const count = (source) => events.filter((e) => e.source === source).length
  console.log('--- result (paste everything from here) ---')
  console.log(
    `platform=${process.platform} arch=${process.arch} electron=${process.versions.electron} os=${process.getSystemVersion?.() ?? 'unknown'}`
  )
  console.log(`renderer events: ${count('renderer')}, swipe events: ${count('swipe')}, app-command events: ${count('app-command')}`)
  for (const e of events) console.log(e.line)
  if (events.length === 0) console.log('(no event arrived)')
  console.log('--- end ---')
  app.quit()
}

main().catch((error) => {
  console.error(error)
  app.exit(1)
})
