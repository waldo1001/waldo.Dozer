// Slice 158b, step 1 (spec rule 16): which input events reach Electron for the mouse side buttons and the trackpad swipe,
// answered before any product code. No app code, no preload: a visible 600x400 window of its own with an inline page.
// Usage: npx electron scripts/probe-nav-input.mjs --user-data-dir="$(mktemp -d)"
// Logs for 60 seconds (PROBE_SECONDS overrides, for a test run):
//   - renderer mouseup / auxclick / contextmenu with their button,
//   - renderer keydown (key, code, meta/ctrl/alt/shift): side buttons that a mouse driver maps to a key combination show up here,
//   - renderer wheel with a horizontal part, one line per burst (a gap over 300 ms starts a new burst): the two-finger swipe and the thumb wheel,
//   - BrowserWindow 'swipe' with its direction, and 'app-command' with its command name.
// On darwin it first prints the swipe-related settings it can read (read-only, never writes a default). Then it prints the log and quits.
// M1 (Mac): press the mouse's back and forward side buttons, swipe left and right with two and then three fingers, roll the thumb wheel.
// M2 (Windows): press the mouse's back and forward side buttons. Paste the whole output back.
// PROBE_SELFTEST=1 (test runs only) sends a synthetic middle click, a synthetic Cmd+[ and a synthetic horizontal wheel.
import { app, BrowserWindow, systemPreferences } from 'electron'
import { execFileSync } from 'node:child_process'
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
<body style="font:14px system-ui;margin:16px;background:#fff7d6">
<div style="font-size:26px;font-weight:700;line-height:1.25">Press the mouse side buttons, then swipe left and right with two and three fingers, then roll the thumb wheel</div>
<p id="left" style="font-size:20px">Time left: </p><pre id="log" style="font-size:11px"></pre>
<script>
  window.__probe = []
  const start = Date.now()
  const rel = () => ((Date.now() - start) / 1000).toFixed(2) + 's'
  const mouse = (type) => (e) => window.__probe.push(type + ' button=' + e.button + ' buttons=' + e.buttons)
  window.addEventListener('mouseup', mouse('mouseup'), true)
  window.addEventListener('auxclick', mouse('auxclick'), true)
  window.addEventListener('contextmenu', () => window.__probe.push('contextmenu'), true)
  window.addEventListener('keydown', (e) => window.__probe.push(
    'keydown key=' + JSON.stringify(e.key) + ' code=' + e.code + ' meta=' + e.metaKey + ' ctrl=' + e.ctrlKey + ' alt=' + e.altKey + ' shift=' + e.shiftKey + ' repeat=' + e.repeat), true)
  let burst = null
  const flush = () => {
    if (!burst) return
    window.__probe.push('wheel-burst count=' + burst.count + ' sumDeltaX=' + burst.sx + ' sumDeltaY=' + burst.sy + ' deltaMode=' + burst.mode +
      ' first=' + burst.first + ' last=' + burst.last)
    burst = null
  }
  window.__flushWheel = flush
  window.addEventListener('wheel', (e) => {
    if (e.deltaX === 0) return
    const now = Date.now()
    if (burst && now - burst.lastAt > 300) flush()
    const stamp = rel()
    if (!burst) burst = { count: 0, sx: 0, sy: 0, mode: e.deltaMode, first: stamp, last: stamp, lastAt: now }
    burst.count++; burst.sx += e.deltaX; burst.sy += e.deltaY; burst.last = stamp; burst.lastAt = now
  }, { capture: true, passive: true })
  setInterval(() => { if (burst && Date.now() - burst.lastAt > 300) flush() }, 100)
</script></body>`

function swipeSettings() {
  if (process.platform !== 'darwin') return
  const read = (label, fn) => {
    let value
    try {
      value = String(fn()).trim()
    } catch {
      value = 'unknown'
    }
    console.log(`setting ${label} = ${value}`)
  }
  read("systemPreferences AppleEnableSwipeNavigateWithScrolls (boolean)", () =>
    systemPreferences.getUserDefault('AppleEnableSwipeNavigateWithScrolls', 'boolean')
  )
  for (const domain of ['com.apple.AppleMultitouchTrackpad', 'com.apple.driver.AppleBluetoothMultitouch.trackpad']) {
    for (const key of ['TrackpadThreeFingerHorizSwipeGesture', 'TrackpadTwoFingerFromRightEdgeSwipeGesture']) {
      read(`defaults read ${domain} ${key}`, () => execFileSync('defaults', ['read', domain, key], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }))
    }
  }
}

async function main() {
  console.log(
    `probe-nav-input: platform=${process.platform} arch=${process.arch} electron=${process.versions.electron} chrome=${process.versions.chrome} os=${process.getSystemVersion?.() ?? 'unknown'}`
  )
  await app.whenReady()
  swipeSettings()
  const win = new BrowserWindow({
    width: 600,
    height: 400,
    center: true,
    show: true,
    title: 'Claunes nav-input probe',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
  })
  win.center()
  win.setAlwaysOnTop(true) // a probe window that cannot be missed; it goes away with the process
  win.show()
  win.focus()
  if (process.platform === 'darwin') app.focus({ steal: true })
  win.on('swipe', (_event, direction) => record('swipe', `direction=${direction}`))
  win.on('app-command', (_event, command) => record('app-command', `command=${command}`))
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PAGE))
  t0 = Date.now()
  console.log(`probe-nav-input: logging for ${SECONDS} s; press the buttons, swipe and roll the thumb wheel now`)

  if (process.env.PROBE_SELFTEST === '1') {
    const wc = win.webContents
    for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: 50, y: 50, button: 'middle', clickCount: 1 })
    wc.sendInputEvent({ type: 'keyDown', keyCode: '[', modifiers: ['meta'] })
    wc.sendInputEvent({ type: 'keyUp', keyCode: '[', modifiers: ['meta'] })
    for (let i = 0; i < 3; i++) wc.sendInputEvent({ type: 'mouseWheel', x: 50, y: 50, deltaX: 40, deltaY: 0, wheelTicksX: 1, wheelTicksY: 0 })
  }

  const drain = async (force) => {
    if (win.isDestroyed()) return
    const left = Math.max(0, SECONDS - Math.round((Date.now() - t0) / 1000))
    try {
      const drained = await win.webContents.executeJavaScript(
        `document.getElementById('left').textContent = 'Time left: ${left} s'; ${force ? 'window.__flushWheel();' : ''} window.__probe.splice(0)`
      )
      for (const item of drained) record('renderer', item)
      await win.webContents.executeJavaScript(
        `document.getElementById('log').textContent = ${JSON.stringify(events.slice(-10).map((e) => e.line).join('\n'))}`
      )
    } catch {
      /* the window is closing */
    }
  }
  const poll = setInterval(() => void drain(false), 250)

  await new Promise((resolve) => {
    const timer = setTimeout(resolve, SECONDS * 1000)
    win.on('closed', () => {
      clearTimeout(timer)
      resolve()
    })
  })
  clearInterval(poll)
  await drain(true)

  const count = (source) => events.filter((e) => e.source === source).length
  const rendererCount = (prefix) => events.filter((e) => e.source === 'renderer' && e.line.includes(` renderer ${prefix}`)).length
  console.log('--- result (paste everything from here) ---')
  console.log(
    `platform=${process.platform} arch=${process.arch} electron=${process.versions.electron} os=${process.getSystemVersion?.() ?? 'unknown'}`
  )
  console.log(
    `renderer events: ${count('renderer')} (mouseup ${rendererCount('mouseup')}, auxclick ${rendererCount('auxclick')}, keydown ${rendererCount('keydown')}, wheel-burst ${rendererCount('wheel-burst')}), swipe events: ${count('swipe')}, app-command events: ${count('app-command')}`
  )
  for (const e of events) console.log(e.line)
  if (events.length === 0) console.log('(no event arrived)')
  console.log('--- end ---')
  app.quit()
}

main().catch((error) => {
  console.error(error)
  app.exit(1)
})
