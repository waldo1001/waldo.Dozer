// Built-in browser, probe P-1: can two embedded browsers work at the same time, each with its own cookie jar, driven over
// webContents.debugger (CDP), with no Claude login and no Chrome extension involved?
// Usage: npx electron scripts/probe-browser-views.mjs --user-data-dir=$(mktemp -d) [--visible] [--jar-run=1|2]
// Slice 112 B0: focus emulation and the two-frame wait before a click are the default now (the old flags --focus-emulation and --raf-wait stay accepted;
// --no-focus-emulation and --no-raf-wait turn them off for a comparison). `--jar-run=1` stores the cookie `kept=yes` in the persistent partition and
// `--jar-run=2` (same --user-data-dir) must read it back; without the flag one run stores and reads it.
// Loads only pages of its own server on 127.0.0.1 (no outside network), in-memory partitions, a hidden window. Prints one line per check
// ("ok" or "FAIL"), then "RESULT: ..." and exits 0 when every check passed, 1 otherwise.
import { app, BrowserWindow, WebContentsView, session } from 'electron'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const visible = process.argv.includes('--visible')
const focusEmulation = !process.argv.includes('--no-focus-emulation')
const rafWait = !process.argv.includes('--no-raf-wait')
const jarRun = process.argv.find((a) => a.startsWith('--jar-run='))?.slice(10)
const STEP_TIMEOUT_MS = 10_000
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` | ${String(detail).slice(0, 160)}` : ''}`)
}
const withTimeout = (promise, label) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`timeout after ${STEP_TIMEOUT_MS} ms: ${label}`)), STEP_TIMEOUT_MS))])

const PAGE = `<!doctype html><title>start</title><body style="margin:0">
<button id="b" style="position:absolute;left:40px;top:40px;width:120px;height:40px" onclick="document.title='clicked-'+who">Go</button>
<input id="i" style="position:absolute;left:40px;top:120px;width:200px;height:30px">
<script>const who=new URLSearchParams(location.search).get('who');document.cookie='who='+who+';path=/';console.log('hello from '+who)</script>`
const READ = `<!doctype html><title>read</title><body><pre id="c"></pre><script>document.getElementById('c').textContent=document.cookie</script>`
const FORM = `<!doctype html><title>form</title><body style="margin:0"><form onsubmit="document.title='submitted';return false"><input id="i" style="position:absolute;left:40px;top:40px;width:200px;height:30px"></form>`
const TALL = `<!doctype html><title>tall</title><body style="margin:0"><div style="height:3000px">tall</div>`
const BIG = `<!doctype html><title>big</title><body style="margin:0"><button id="b" style="position:absolute;left:0;top:0;width:400px;height:400px" onclick="document.title='clicked'">Go</button>`
const DOWNLOAD_BYTES = 10_485_760

function startServer() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      if (req.url.startsWith('/dl')) {
        // /dl?bytes=<n>&delay=<ms>: n bytes of zeros in chunks of 64 KB, one chunk per `delay` ms (0 = as fast as the socket takes them).
        const query = new URL(req.url, 'http://x').searchParams
        const bytes = Number(query.get('bytes') ?? DOWNLOAD_BYTES)
        const delay = Number(query.get('delay') ?? 0)
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="big.bin"', 'content-length': String(bytes) })
        let sent = 0
        const pump = () => {
          while (sent < bytes) {
            const n = Math.min(65536, bytes - sent)
            sent += n
            const ok = res.write(Buffer.alloc(n))
            if (delay > 0) return void setTimeout(pump, delay)
            if (!ok) return void res.once('drain', pump)
          }
          res.end()
        }
        return pump()
      }
      res.setHeader('content-type', 'text/html')
      res.end(req.url.startsWith('/read') ? READ : req.url.startsWith('/form') ? FORM : req.url.startsWith('/tall') ? TALL : req.url.startsWith('/big') ? BIG : PAGE)
    })
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

async function makeView(window, partition) {
  const view = new WebContentsView({ webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false } })
  window.contentView.addChildView(view)
  view.setBounds({ x: 0, y: 0, width: 1024, height: 768 })
  // A view that never loaded has no renderer yet: a CDP command sent then does not answer (first run of this probe, Runtime.enable timed out).
  await view.webContents.loadURL('about:blank')
  view.webContents.debugger.attach('1.3')
  return view
}

const send = (view, method, params = {}) => withTimeout(view.webContents.debugger.sendCommand(method, params), method)
const evaluate = async (view, expression) => (await send(view, 'Runtime.evaluate', { expression, returnByValue: true })).result.value

async function navigate(view, url) {
  const loaded = new Promise((resolve) => view.webContents.once('did-finish-load', resolve))
  await send(view, 'Page.navigate', { url })
  await withTimeout(loaded, `load ${url}`)
}

async function click(view, selector) {
  // --raf-wait: let the page paint two frames first, so the compositor's hit test knows the layout.
  if (rafWait) await send(view, 'Runtime.evaluate', { expression: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true })
  const box = await evaluate(view, `(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`)
  if (process.argv.includes('--send-input')) {
    // Electron's own input path; coordinates are view pixels, so CSS pixels times the zoom factor.
    const zoom = view.webContents.getZoomFactor()
    const at = { x: Math.round(box.x * zoom), y: Math.round(box.y * zoom) }
    view.webContents.sendInputEvent({ type: 'mouseMove', ...at })
    view.webContents.sendInputEvent({ type: 'mouseDown', ...at, button: 'left', clickCount: 1 })
    view.webContents.sendInputEvent({ type: 'mouseUp', ...at, button: 'left', clickCount: 1 })
    await new Promise((r) => setTimeout(r, 100))
    return
  }
  if (!process.argv.includes('--no-move')) await send(view, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y })
  for (const type of ['mousePressed', 'mouseReleased']) await send(view, 'Input.dispatchMouseEvent', { type, x: box.x, y: box.y, button: 'left', clickCount: 1 })
}

/** One session's work: navigate, click, type, read, screenshot, accessibility tree. Returns what it saw. */
async function drive(view, who, base) {
  const consoleLines = []
  view.webContents.debugger.on('message', (_event, method, params) => {
    if (method === 'Runtime.consoleAPICalled') consoleLines.push(params.args.map((a) => a.value).join(' '))
  })
  await send(view, 'Runtime.enable')
  if (focusEmulation) await send(view, 'Emulation.setFocusEmulationEnabled', { enabled: true })
  await navigate(view, `${base}/?who=${who}`)
  await click(view, '#b')
  const title = await evaluate(view, 'document.title')
  await click(view, '#i')
  await send(view, 'Input.insertText', { text: `typed by ${who}` })
  const typed = await evaluate(view, "document.getElementById('i').value")
  const shot = await send(view, 'Page.captureScreenshot', { format: 'png' })
  const png = Buffer.from(shot.data, 'base64')
  const ax = await send(view, 'Accessibility.getFullAXTree')
  const button = ax.nodes.find((n) => n.role?.value === 'button')
  await navigate(view, `${base}/read`)
  const cookie = await evaluate(view, "document.getElementById('c').textContent")
  return { title, typed, pngBytes: png.length, pngWidth: png.readUInt32BE(16), pngHeight: png.readUInt32BE(20), axButton: button?.name?.value, cookie, consoleLines }
}

app.dock?.hide()
app.whenReady().then(async () => {
  const server = await startServer()
  const base = `http://127.0.0.1:${server.address().port}`
  const window = new BrowserWindow({ width: 1024, height: 768, show: false })
  if (visible) window.showInactive()
  let exit = 1
  const size = async (view) => evaluate(view, "innerWidth+'x'+innerHeight")
  const pngSize = async (view, params = {}) => {
    const png = Buffer.from((await send(view, 'Page.captureScreenshot', { format: 'png', ...params })).data, 'base64')
    return `${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`
  }
  try {
    const a = await makeView(window, 'probe-a')
    const b = await makeView(window, 'probe-b')
    // Both at the same time: this is the two-chats, two-subscriptions case.
    const [ra, rb] = await Promise.all([drive(a, 'A', base), drive(b, 'B', base)])
    for (const [who, r] of [['A', ra], ['B', rb]]) {
      check(`${who}: click reached its own page`, r.title === `clicked-${who}`, r.title)
      check(`${who}: typing reached its own input`, r.typed === `typed by ${who}`, r.typed)
      check(`${who}: screenshot is a PNG of the view`, r.pngBytes > 500 && r.pngWidth > 0 && r.pngHeight > 0, `${r.pngBytes} bytes, ${r.pngWidth}x${r.pngHeight}, window ${visible ? 'visible' : 'hidden'}${focusEmulation ? ', focus emulation' : ''}`)
      check(`${who}: accessibility tree names the button`, r.axButton === 'Go', String(r.axButton))
      check(`${who}: console message read`, r.consoleLines.includes(`hello from ${who}`), r.consoleLines.join(' ; '))
      check(`${who}: cookie jar is its own`, r.cookie === `who=${who}`, r.cookie)
    }
    // Control: a third view on A's partition sees A's cookie, so the jar belongs to the partition, not to the view.
    const c = await makeView(window, 'probe-a')
    await navigate(c, `${base}/read`)
    const shared = await evaluate(c, "document.getElementById('c').textContent")
    check('control: a view on the same partition shares the jar', shared === 'who=A', shared)
    // Control: the embedded page has no Node and no preload bridge.
    const leak = await evaluate(c, "typeof require + ',' + typeof process + ',' + typeof window.claunes")
    check('control: no Node, no app bridge in the page', leak === 'undefined,undefined,undefined', leak)

    // --- Part 2: what the slice builds on beyond the parallel case ---
    // 2a. A jar that is a persistent partition: `persist:` partitions live under userData and are kept on disk (session.fromPath outside userData wrote no Cookies file).
    const jar = session.fromPartition('persist:claunes-browser-probe')
    const d = new WebContentsView({ webPreferences: { session: jar, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    window.contentView.addChildView(d)
    d.setBounds({ x: 0, y: 0, width: 512, height: 320 })
    await d.webContents.loadURL('about:blank')
    d.webContents.debugger.attach('1.3')
    await send(d, 'Runtime.enable')
    await send(d, 'Emulation.setFocusEmulationEnabled', { enabled: true })
    const keptBefore = (await jar.cookies.get({ name: 'kept' })).map((c) => c.value).join(',')
    if (jarRun === '2') check('2a: run 2 finds the cookie run 1 stored in the persistent partition', keptBefore === 'yes', `kept=${keptBefore || '(none)'}`)
    else check('2a: (finding) the persistent partition starts without the cookie on a first run', true, `kept=${keptBefore || '(none)'}`)
    if (jarRun !== '2') await jar.cookies.set({ url: 'https://example.com', name: 'kept', value: 'yes', expirationDate: Date.now() / 1000 + 3600 })
    await jar.cookies.flushStore()
    await new Promise((r) => setTimeout(r, 500))
    const partitionDir = join(app.getPath('userData'), 'Partitions', 'claunes-browser-probe')
    check('2a: a Cookies file exists under userData/Partitions', existsSync(join(partitionDir, 'Cookies')), partitionDir)
    check('2a: storagePath is that partition folder', jar.storagePath === partitionDir, String(jar.storagePath))
    // 2b. A 1280x800 page in a 512x320 view, by zoom factor.
    await navigate(d, `${base}/?who=D`)
    d.webContents.setZoomFactor(512 / 1280)
    await new Promise((r) => setTimeout(r, 300))
    const zoomSize = await size(d)
    check('2b zoom: the page lays out at 1280x800 in a 512x320 view', zoomSize === '1280x800', zoomSize)
    await click(d, '#b')
    check('2b zoom: a click at CSS coordinates hits', (await evaluate(d, 'document.title')) === 'clicked-D', await evaluate(d, 'document.title'))
    check('2b zoom: screenshot size', true, `${await pngSize(d)} plain`)
    const dpr = await evaluate(d, 'devicePixelRatio')
    const clipShot = await pngSize(d, { clip: { x: 0, y: 0, width: 1280, height: 800, scale: d.webContents.getZoomFactor() / dpr } })
    check('2b zoom: a clip with scale zoomFactor/devicePixelRatio gives a 1280x800 screenshot', clipShot === '1280x800', `${clipShot}, devicePixelRatio ${dpr}`)
    // 2c. The same by device metrics emulation.
    d.webContents.setZoomFactor(1)
    await navigate(d, `${base}/?who=E`)
    await send(d, 'Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false, scale: 512 / 1280 })
    await new Promise((r) => setTimeout(r, 300))
    const emuSize = await size(d)
    check('2c emulation: the page lays out at 1280x800 in a 512x320 view', emuSize === '1280x800', emuSize)
    await click(d, '#b')
    check('2c emulation: (finding, not pass/fail) a click at CSS coordinates', true, await evaluate(d, 'document.title'))
    await send(d, 'Emulation.clearDeviceMetricsOverride')
    d.webContents.setZoomFactor(512 / 1280)
    await new Promise((r) => setTimeout(r, 300))
    await click(d, '#b')
    const emuShot = await pngSize(d)
    check('2c emulation: (finding) screenshot size', true, emuShot)
    // 2d. Unhook: move the view to another window; the page, its state and the debugger stay.
    const second = new BrowserWindow({ width: 1280, height: 800, show: false })
    if (visible) second.showInactive()
    window.contentView.removeChildView(d)
    second.contentView.addChildView(d)
    d.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
    d.webContents.setZoomFactor(1)
    await new Promise((r) => setTimeout(r, 300))
    check('2d unhook: 1280x800 at zoom 1 in the window', (await size(d)) === '1280x800', await size(d))
    check('2d unhook: the page kept its state in the other window', (await evaluate(d, 'document.title')) === 'clicked-E', await evaluate(d, 'document.title'))
    check('2d unhook: the debugger is still attached', d.webContents.debugger.isAttached())
    await click(d, '#i')
    await send(d, 'Input.insertText', { text: 'after move' })
    check('2d unhook: typing works after the move', (await evaluate(d, "document.getElementById('i').value")) === 'after move')
    // 2e. window.open is refused by the handler; a file: navigation from a page is stopped by will-navigate.
    let opened = ''
    d.webContents.setWindowOpenHandler(({ url }) => { opened = url; return { action: 'deny' } })
    let blocked = ''
    d.webContents.on('will-navigate', (event, url) => { if (!/^https?:/.test(url)) { blocked = url; event.preventDefault() } })
    await evaluate(d, "window.open('https://example.invalid/popup'); 1")
    await new Promise((r) => setTimeout(r, 300))
    check('2e: window.open reaches the handler and opens nothing', opened === 'https://example.invalid/popup' && BrowserWindow.getAllWindows().length === 2, `${opened}, ${BrowserWindow.getAllWindows().length} windows`)
    await evaluate(d, "location.href='file:///etc/hosts'; 1")
    await new Promise((r) => setTimeout(r, 300))
    check('2e: a page cannot navigate to file:', (await evaluate(d, 'location.protocol')) === 'http:', `blocked by handler: ${blocked || '(not reached; Chromium refused it first)'}`)
    // 2f. Page.navigate to file: over CDP is NOT stopped by will-navigate: the tool must check the URL itself.
    const before = await evaluate(d, 'location.href')
    await send(d, 'Page.navigate', { url: 'file:///etc/hosts' }).catch(() => undefined)
    await new Promise((r) => setTimeout(r, 500))
    const after = await evaluate(d, 'location.href').catch((e) => `error ${e.message}`)
    check('2f: (finding, not pass/fail) Page.navigate to file: over CDP', true, `before ${before} | after ${after} | handler saw ${blocked || 'nothing'}`)

    // --- Part 3 (slice 112 B0): the rest of what the tools build on ---
    // 3a. Enter submits a form: keyDown with text "\r", then keyUp.
    await navigate(d, `${base}/form`)
    await click(d, '#i')
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }
    await send(d, 'Input.dispatchKeyEvent', { type: 'keyDown', ...enter, text: '\r' })
    await send(d, 'Input.dispatchKeyEvent', { type: 'keyUp', ...enter })
    await new Promise((r) => setTimeout(r, 200))
    check('3a key press: Enter in a form field submits it', (await evaluate(d, 'document.title')) === 'submitted', await evaluate(d, 'document.title'))
    // 3b. Scroll by a mouse wheel at the middle of the page.
    await navigate(d, `${base}/tall`)
    await send(d, 'Runtime.evaluate', { expression: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true })
    await send(d, 'Input.dispatchMouseEvent', { type: 'mouseWheel', x: 640, y: 400, deltaX: 0, deltaY: 600 })
    await send(d, 'Runtime.evaluate', { expression: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true })
    check('3b scroll: a wheel of 600 at (640, 400) scrolls the page by 600', (await evaluate(d, 'scrollY')) === 600, await evaluate(d, 'scrollY'))
    // 3c. Downloads: setSavePath then pause() in will-download; the `done` listener is added before pause(). FINDING (2026-11-26, this run): pause() holds a download only
    // while the server is slower than the network stack's first reads: a fast local server delivers 50 KB, 1 MB and 10 MB complete into the save path while isPaused() is true.
    const dlDir = mkdtempSync(join(tmpdir(), 'probe-dl-'))
    let mode = 'slow-resume'
    const seen = {}
    jar.on('will-download', (_event, item) => {
      const target = join(dlDir, `${mode}.bin`)
      seen.target = target
      seen.item = item
      seen.done = new Promise((resolve) => item.on('done', (_e, state) => resolve(state)))
      item.setSavePath(target)
      item.pause()
    })
    const slow = `${base}/dl?delay=20`
    d.webContents.downloadURL(slow)
    await new Promise((r) => setTimeout(r, 1000))
    check('3c download: (slow server) paused after setSavePath, not complete after 1 s', seen.item?.isPaused() === true && seen.item.getState() === 'progressing' && seen.item.getReceivedBytes() < DOWNLOAD_BYTES, `paused ${seen.item?.isPaused()}, ${seen.item?.getState()}, ${seen.item?.getReceivedBytes()} bytes`)
    check('3c download: (finding) the file while waiting', true, existsSync(seen.target) ? `${statSync(seen.target).size} bytes on disk (the spec expected 0)` : 'no file')
    seen.item.resume()
    const completed = await withTimeout(seen.done, 'download done')
    check('3c download: (slow server) resume() completes it with every byte', completed === 'completed' && statSync(seen.target).size === DOWNLOAD_BYTES, `${completed}, ${existsSync(seen.target) ? statSync(seen.target).size : 'no file'} bytes`)
    mode = 'slow-cancel'
    d.webContents.downloadURL(slow)
    await new Promise((r) => setTimeout(r, 1000))
    seen.item.cancel()
    const cancelled = await withTimeout(seen.done, 'download cancelled')
    await new Promise((r) => setTimeout(r, 300))
    check('3c download: (slow server) cancel() ends cancelled and the file is gone', cancelled === 'cancelled' && !existsSync(seen.target), `${cancelled}, file ${existsSync(seen.target) ? 'present' : 'gone'}`)
    for (const [label, bytes] of [['50 KB', 51_200], ['1 MB', 1_048_576], ['10 MB', DOWNLOAD_BYTES]]) {
      mode = `fast-${bytes}`
      d.webContents.downloadURL(`${base}/dl?bytes=${bytes}`)
      await new Promise((r) => setTimeout(r, 1000))
      check(`3c download: (finding) fast local server, ${label}, paused in will-download`, true, `isPaused ${seen.item.isPaused()}, state ${seen.item.getState()}, ${seen.item.getReceivedBytes()} bytes received, file ${existsSync(seen.target) ? statSync(seen.target).size : 'none'} bytes`)
      if (seen.item.getState() === 'progressing') seen.item.cancel()
      await withTimeout(seen.done, 'finding download done')
    }
    jar.removeAllListeners('will-download')
    // 3d. Parking: a view in a hidden 1280x800 window, moved to a second window at 512x320 with zoom 0.4, then back at zoom 1; a click and a 1280x800 screenshot after each move.
    const parking = new BrowserWindow({ show: false, width: 1280, height: 800 })
    const viewing = new BrowserWindow({ show: false, width: 1280, height: 800 })
    if (visible) viewing.showInactive()
    const p = new WebContentsView({ webPreferences: { session: jar, sandbox: true, contextIsolation: true, nodeIntegration: false } })
    parking.contentView.addChildView(p)
    p.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
    p.webContents.setZoomFactor(1)
    await p.webContents.loadURL('about:blank')
    p.webContents.debugger.attach('1.3')
    await send(p, 'Runtime.enable')
    await send(p, 'Emulation.setFocusEmulationEnabled', { enabled: true })
    await navigate(p, `${base}/?who=P`)
    const clickAndShoot = async (label) => {
      await evaluate(p, "document.title='start'")
      await click(p, '#b')
      const hit = (await evaluate(p, 'document.title')) === 'clicked-P'
      const dprNow = await evaluate(p, 'devicePixelRatio')
      const shot = await pngSize(p, { clip: { x: 0, y: 0, width: 1280, height: 800, scale: p.webContents.getZoomFactor() / dprNow } })
      check(`3d parking: ${label}: the click hits and the screenshot is 1280x800`, hit && shot === '1280x800', `hit ${hit}, ${shot}, innerSize ${await size(p)}`)
    }
    await clickAndShoot('in the parking window at zoom 1')
    parking.contentView.removeChildView(p)
    viewing.contentView.addChildView(p)
    p.setBounds({ x: 0, y: 0, width: 512, height: 320 })
    p.webContents.setZoomFactor(512 / 1280)
    await new Promise((r) => setTimeout(r, 300))
    await clickAndShoot('moved to a 512x320 place at zoom 0.4')
    viewing.contentView.removeChildView(p)
    parking.contentView.addChildView(p)
    p.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
    p.webContents.setZoomFactor(1)
    await new Promise((r) => setTimeout(r, 300))
    await clickAndShoot('back in the parking window at zoom 1')
    // --- Part 4 (slice 112b, B10.1): zoom is shared by two views of one partition and origin. Two views A and B on `jar`, same origin, one hidden 1280x800 window. ---
    // 4a-1: A.setZoomFactor(0.5) fires no zoom-changed on A or B (record B's zoom). 4a-2: B.setZoomFactor(1) lays B out at 1280x800 and a click at (100, 100) hits.
    // 4a-3: A.setZoomFactor(0.5) again lays A out at 2560 wide.
    const zoomWindow = new BrowserWindow({ show: false, width: 1280, height: 800 })
    const makeShared = async (who) => {
      const v = new WebContentsView({ webPreferences: { session: jar, sandbox: true, contextIsolation: true, nodeIntegration: false } })
      zoomWindow.contentView.addChildView(v)
      v.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
      await v.webContents.loadURL('about:blank')
      v.webContents.debugger.attach('1.3')
      await send(v, 'Runtime.enable')
      await send(v, 'Emulation.setFocusEmulationEnabled', { enabled: true })
      v.zoomEvents = 0
      v.webContents.on('zoom-changed', () => void (v.zoomEvents += 1))
      await navigate(v, `${base}/big?who=${who}`)
      return v
    }
    const frames2 = (v) => send(v, 'Runtime.evaluate', { expression: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true })
    const viewA = await makeShared('A')
    const viewB = await makeShared('B')
    viewA.webContents.setZoomFactor(0.5)
    await new Promise((r) => setTimeout(r, 500))
    check('4a-1: setZoomFactor(0.5) on A fires no zoom-changed on A or B', viewA.zoomEvents === 0 && viewB.zoomEvents === 0, `A ${viewA.zoomEvents}, B ${viewB.zoomEvents}`)
    check('4a-1: (finding, not pass/fail) B zoom factor after A.setZoomFactor(0.5)', true, String(viewB.webContents.getZoomFactor()))
    viewB.webContents.setZoomFactor(1)
    await frames2(viewB)
    const sizeB = await size(viewB)
    await evaluate(viewB, "document.title='start'")
    await send(viewB, 'Input.dispatchMouseEvent', { type: 'mouseMoved', x: 100, y: 100 })
    for (const type of ['mousePressed', 'mouseReleased']) await send(viewB, 'Input.dispatchMouseEvent', { type, x: 100, y: 100, button: 'left', clickCount: 1 })
    await new Promise((r) => setTimeout(r, 100))
    const hitB = await evaluate(viewB, 'document.title')
    check('4a-2: after B.setZoomFactor(1) B lays out at 1280x800 and a click at (100, 100) hits', sizeB === '1280x800' && hitB === 'clicked', `${sizeB}, title ${hitB}`)
    viewA.webContents.setZoomFactor(0.5)
    await frames2(viewA)
    const widthA = await evaluate(viewA, 'innerWidth')
    check('4a-3: A.setZoomFactor(0.5) again lays A out at 2560 wide', widthA === 2560, `innerWidth ${widthA}`)
    check('4a: (finding, not pass/fail) no zoom-changed event over the whole step', true, `A ${viewA.zoomEvents}, B ${viewB.zoomEvents}`)
    exit = results.every(Boolean) ? 0 : 1
  } catch (error) {
    check('probe ran to the end', false, String(error?.message ?? error))
  }
  console.log(`RESULT: ${exit === 0 ? 'two embedded browsers worked in parallel with separate cookie jars' : 'NOT proven'} (${results.filter(Boolean).length}/${results.length} checks, electron ${process.versions.electron}, chrome ${process.versions.chrome})`)
  server.close()
  app.exit(exit)
})
