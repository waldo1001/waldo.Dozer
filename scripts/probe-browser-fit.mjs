// Slice 120a, B0: how the page fills the frame. Three probes, answered before any product code:
//   P-1 screenshot formula: S1 clip scale zoom/dpr, S2 clip scale 1/dpr, S3 clip scale 1, S4 capturePage + resize. A 1280-wide test page with a 4 px border on all four
//       edges, in (i) a VISIBLE 800x600 window, view 640x500 at zoom 0.5 (page 1280x1000), and (ii) a hidden 1280x1000 window at zoom 1. Per S: the PNG size and whether the
//       four borders sit at the four edges. The formula to build is the first S that passes in BOTH placements.
//   P-2 parking: a hidden 1280x1600 window, a view of 1280x1600 at zoom 1: innerHeight is 1600 and the chosen S gives a 1280x1600 PNG with all borders.
//   P-3 pointer: a page under `Content-Security-Policy: default-src 'none'; script-src 'none'`: a Runtime.evaluate that attaches an element with a closed shadow root to
//       document.documentElement works, and a CDP click at the element's spot reaches the button underneath (the element has pointer-events: none).
// Usage: npx electron scripts/probe-browser-fit.mjs --user-data-dir=$(mktemp -d)
// Pages only from its own server on 127.0.0.1; the one visible window (800x600) lives at most 10 s. Prints "ok"/"FAIL" per check, then RESULT; exits 0 when all passed.
import { app, BrowserWindow, WebContentsView, nativeImage } from 'electron'
import { createServer } from 'node:http'

const STEP_TIMEOUT_MS = 8_000
const VISIBLE_MAX_MS = 10_000
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` | ${String(detail).slice(0, 200)}` : ''}`)
}
const info = (line) => console.log(`info ${line}`)
const withTimeout = (promise, label) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`timeout after ${STEP_TIMEOUT_MS} ms: ${label}`)), STEP_TIMEOUT_MS))])
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const BORDER = `<!doctype html><title>border</title><body style="margin:0;background:#fff"><div style="position:fixed;left:0;top:0;right:0;bottom:0;border:4px solid #f00;box-sizing:border-box"></div>`
const CSP = `<!doctype html><title>csp</title><body><button id="b">Go</button>`

function startServer() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      res.setHeader('content-type', 'text/html')
      if (req.url.startsWith('/csp')) res.setHeader('content-security-policy', "default-src 'none'; script-src 'none'")
      res.end(req.url.startsWith('/csp') ? CSP : BORDER)
    })
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

async function makeView(window, bounds, zoom, url) {
  const view = new WebContentsView({ webPreferences: { partition: `fit-${Math.random()}`, sandbox: true, contextIsolation: true, nodeIntegration: false } })
  window.contentView.addChildView(view)
  view.setBounds(bounds)
  await withTimeout(view.webContents.loadURL(url), `load ${url}`)
  view.webContents.setZoomFactor(zoom)
  view.webContents.debugger.attach('1.3')
  await send(view, 'Runtime.enable')
  await send(view, 'Page.enable')
  await send(view, 'Emulation.setFocusEmulationEnabled', { enabled: true })
  await sleep(400)
  return view
}
const send = (view, method, params = {}) => withTimeout(view.webContents.debugger.sendCommand(method, params), method)
const evaluate = async (view, expression) => (await send(view, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value
const frames = (view) => send(view, 'Runtime.evaluate', { expression: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true })

/** The PNG's size and whether the four edge pixels (the middle of each side) are red while the pixel 12 px inside each is not. */
function inspect(png) {
  const image = nativeImage.createFromBuffer(png)
  const { width, height } = image.getSize()
  const bitmap = image.toBitmap() // BGRA
  const px = (x, y) => {
    const i = (y * width + x) * 4
    return { b: bitmap[i], g: bitmap[i + 1], r: bitmap[i + 2] }
  }
  const red = (p) => p.r > 200 && p.g < 60 && p.b < 60
  const mx = Math.floor(width / 2)
  const my = Math.floor(height / 2)
  const edges = { left: red(px(0, my)), right: red(px(width - 1, my)), top: red(px(mx, 0)), bottom: red(px(mx, height - 1)) }
  const inner = { left: red(px(12, my)), right: red(px(width - 13, my)), top: red(px(mx, 12)), bottom: red(px(mx, height - 13)) }
  const borders = Object.values(edges).every(Boolean) && !Object.values(inner).some(Boolean)
  return { size: `${width}x${height}`, borders, edges: JSON.stringify(edges), inner: JSON.stringify(inner) }
}

/** S1-S4 for a page of `w x h` CSS px. Returns { S1: {size, borders}, ... }. */
async function shoot(view, w, h) {
  const zoom = view.webContents.getZoomFactor()
  const dpr = await evaluate(view, 'devicePixelRatio')
  const out = { zoom, dpr }
  for (const [name, scale] of [['S1', zoom / dpr], ['S2', 1 / dpr], ['S3', 1]]) {
    const shot = await send(view, 'Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale } })
    out[name] = inspect(Buffer.from(shot.data, 'base64'))
  }
  const captured = await withTimeout(view.webContents.capturePage(), 'capturePage')
  const resized = captured.resize({ width: w, height: h })
  out.S4 = { ...inspect(resized.toPNG()), captured: `${captured.getSize().width}x${captured.getSize().height}` }
  return out
}

const report = (label, out, w, h) => {
  const want = `${w}x${h}`
  const passes = []
  for (const name of ['S1', 'S2', 'S3', 'S4']) {
    const r = out[name]
    const ok = r.size === want && r.borders
    info(`${label} ${name}: png ${r.size}, borders ${r.borders}, edges ${r.edges}, inner ${r.inner}${r.captured ? `, capturePage ${r.captured}` : ''}`)
    if (ok) passes.push(name)
  }
  info(`${label}: zoom ${out.zoom}, devicePixelRatio ${out.dpr}, passes ${passes.join(',') || 'none'}`)
  return passes
}

async function main() {
  const server = await startServer()
  const base = `http://127.0.0.1:${server.address().port}`
  const kill = setTimeout(() => {
    console.log('FAIL visible window open longer than 10 s')
    process.exit(2)
  }, VISIBLE_MAX_MS + STEP_TIMEOUT_MS * 8)
  let passesI = []
  let passesII = []
  try {
    // P-1 (i): visible window 800x600, view 640x500 at zoom 0.5.
    const visible = new BrowserWindow({ show: true, width: 800, height: 600, x: 50, y: 50 })
    const shownAt = Date.now()
    const viewI = await makeView(visible, { x: 0, y: 0, width: 640, height: 500 }, 0.5, `${base}/`)
    await frames(viewI)
    const size = await evaluate(viewI, 'innerWidth+"x"+innerHeight')
    check('P-1 (i): the page lays out 1280x1000 in a 640x500 view at zoom 0.5', size === '1280x1000', size)
    const outI = await shoot(viewI, 1280, 1000)
    passesI = report('P-1 (i) visible 640x500 zoom 0.5', outI, 1280, 1000)
    viewI.webContents.debugger.detach()
    visible.destroy()
    check('P-1 (i): the visible window was open at most 10 s', Date.now() - shownAt < VISIBLE_MAX_MS, `${Date.now() - shownAt} ms`)

    // P-1 (ii): hidden window 1280x1000, zoom 1.
    const hidden = new BrowserWindow({ show: false, width: 1280, height: 1000 })
    const viewII = await makeView(hidden, { x: 0, y: 0, width: 1280, height: 1000 }, 1, `${base}/`)
    await frames(viewII)
    const sizeII = await evaluate(viewII, 'innerWidth+"x"+innerHeight')
    check('P-1 (ii): the page lays out 1280x1000 in a hidden 1280x1000 view', sizeII === '1280x1000', sizeII)
    const outII = await shoot(viewII, 1280, 1000)
    passesII = report('P-1 (ii) hidden 1280x1000 zoom 1', outII, 1280, 1000)
    viewII.webContents.debugger.detach()
    hidden.destroy()

    const chosen = ['S1', 'S2', 'S3', 'S4'].find((s) => passesI.includes(s) && passesII.includes(s))
    check('P-1: one formula passes in both placements', chosen !== undefined, `chosen ${chosen ?? 'none'}`)
    info(`P-1 chosen formula: ${chosen ?? 'none'}`)

    // P-2: parking window 1280x1600.
    const parking = new BrowserWindow({ show: false, width: 1280, height: 1600, skipTaskbar: true, focusable: false })
    const viewP = await makeView(parking, { x: 0, y: 0, width: 1280, height: 1600 }, 1, `${base}/`)
    await frames(viewP)
    const sizeP = await evaluate(viewP, 'innerWidth+"x"+innerHeight')
    check('P-2: a view of 1280x1600 in the hidden 1280x1600 window has innerHeight 1600', sizeP === '1280x1600', sizeP)
    const outP = await shoot(viewP, 1280, 1600)
    const passesP = report('P-2 parking 1280x1600 zoom 1', outP, 1280, 1600)
    check('P-2: the chosen formula gives a 1280x1600 PNG with all borders', chosen !== undefined && passesP.includes(chosen), `passes ${passesP.join(',') || 'none'}`)
    viewP.webContents.debugger.detach()
    parking.destroy()

    // P-3: pointer under a strict CSP.
    const win = new BrowserWindow({ show: false, width: 1280, height: 800 })
    const viewC = await makeView(win, { x: 0, y: 0, width: 1280, height: 800 }, 1, `${base}/csp`)
    await frames(viewC)
    // default-src none also blocks the style attribute, so the button sits where the browser puts it; the element goes over its centre.
    const spot = await evaluate(viewC, "(() => { const r = document.getElementById('b').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()")
    const attach = `(() => {
      const host = document.createElement('div')
      host.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none'
      const root = host.attachShadow({ mode: 'closed' })
      const dot = document.createElement('div')
      dot.style.cssText = 'position:fixed;left:${spot.x - 30}px;top:${spot.y - 30}px;width:60px;height:60px;background:#0af;pointer-events:none'
      root.appendChild(dot)
      document.documentElement.appendChild(host)
      window[Symbol.for('probe.pointer')] = host
      return document.documentElement.contains(host)
    })()`
    const attached = await send(viewC, 'Runtime.evaluate', { expression: attach, returnByValue: true })
    check('P-3: under script-src none, Runtime.evaluate attaches a closed-shadow element to documentElement', attached.result?.value === true && !attached.exceptionDetails, JSON.stringify(attached.exceptionDetails ?? attached.result))
    // An inline onclick is blocked by script-src none, so the click is recorded by a listener the evaluate adds (CDP evaluate runs under that CSP too).
    await evaluate(viewC, "document.getElementById('b').addEventListener('click', () => { document.title = 'clicked' })")
    await frames(viewC)
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await send(viewC, 'Input.dispatchMouseEvent', { type, x: spot.x, y: spot.y, button: 'left', clickCount: 1 })
    }
    await sleep(200)
    const title = await evaluate(viewC, 'document.title')
    info(`P-3: the button's centre is (${spot.x}, ${spot.y}); the element is over it with pointer-events none; title ${title}`)
    check('P-3: a CDP click at the element\'s spot reaches the button underneath', title === 'clicked', title)
    viewC.webContents.debugger.detach()
    win.destroy()
  } catch (error) {
    check('probe ran to the end', false, error instanceof Error ? error.message : String(error))
  } finally {
    clearTimeout(kill)
    server.close()
  }
  console.log(`RESULT: ${results.filter(Boolean).length} of ${results.length} checks ok`)
  app.exit(results.every(Boolean) ? 0 : 1)
}

app.on('window-all-closed', () => {}) // closing the visible window must not quit before the hidden ones
app.whenReady().then(main)
