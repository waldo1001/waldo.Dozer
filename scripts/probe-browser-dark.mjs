// Slice 155, B0: the CDP facts that browser dark mode builds on, answered before any product code, on the fixtures of
// scripts/fixtures/browser-dark/. Checks D1 to D6; the probe exits 0 only when all of them pass.
// Usage: npx electron scripts/probe-browser-dark.mjs --user-data-dir="$(mktemp -d)"
// Pages only from two servers of its own on 127.0.0.1 (ports A and B = two origins); an in-memory partition; hidden 1280x800 window.
// Prints "ok"/"FAIL" per check, then RESULT; exits 0 when all passed, 1 when one failed, 2 when the probe ran longer than 90 s.
import { app, BrowserWindow, WebContentsView, nativeImage, nativeTheme } from 'electron'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const STEP_TIMEOUT_MS = 8_000
const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'browser-dark')
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` | ${String(detail).slice(0, 400)}` : ''}`)
}
const info = (line) => console.log(`info ${line}`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const withTimeout = (promise, label, ms = STEP_TIMEOUT_MS) => {
  let timer
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout after ${ms} ms: ${label}`)), ms)
  })
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer))
}
const message = (error) => (error instanceof Error ? error.message : String(error))
const serve = (handler) =>
  new Promise((resolve) => {
    const server = createServer(handler)
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
const luminance = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const DARK_MEDIA = { features: [{ name: 'prefers-color-scheme', value: 'dark' }] }
const CLEAR_MEDIA = { features: [{ name: 'prefers-color-scheme', value: '' }] }

async function main() {
  const kill = setTimeout(() => {
    console.log('FAIL the probe ran longer than 90 s')
    process.exit(2)
  }, 90_000)
  const servers = []
  try {
    let portB = 0
    const handler = (isA) => (req, res) => {
      const name = req.url.replace(/^\//, '').split('?')[0] || 'plain.html'
      let body
      try {
        body = readFileSync(join(FIXTURE, name), 'utf8')
      } catch {
        res.statusCode = 404
        res.end('not found')
        return
      }
      if (isA && name === 'frame.html') body = body.replace('__INNER__', `http://127.0.0.1:${portB}/frame-inner.html`)
      res.setHeader('content-type', 'text/html')
      res.end(body)
    }
    const serverB = await serve(handler(false))
    portB = serverB.address().port
    const serverA = await serve(handler(true))
    servers.push(serverA, serverB)
    const A = `http://127.0.0.1:${serverA.address().port}/`
    const B = `http://127.0.0.1:${portB}/`
    info(`servers: A ${A}, B ${B}; Chrome ${process.versions.chrome}, Electron ${process.versions.electron}`)

    // The baseline of D1 and D5 ("light") is the OS appearance: on a Mac in dark mode a page with no calls already sees prefers-color-scheme: dark
    // (the first run of this probe, 2026-12-07, found exactly that). The probe pins the theme to light for the baseline and records what the OS says.
    info(`OS appearance before pinning: shouldUseDarkColors ${nativeTheme.shouldUseDarkColors}`)
    nativeTheme.themeSource = 'light'
    const window = new BrowserWindow({ show: false, width: 1280, height: 800 })
    const partition = `dark-${Math.random()}`
    const makeView = async () => {
      const view = new WebContentsView({ webPreferences: { partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } })
      window.contentView.addChildView(view)
      view.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
      const wc = view.webContents
      await withTimeout(wc.loadURL('about:blank'), 'load about:blank')
      wc.debugger.attach('1.3')
      const send = (method, params = {}) => withTimeout(wc.debugger.sendCommand(method, params), method)
      await send('Runtime.enable')
      await send('Page.enable')
      await send('Emulation.setFocusEmulationEnabled', { enabled: true })
      const evalTop = async (expression) => {
        const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
        if (answer.exceptionDetails) throw new Error(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text))
        return answer.result.value
      }
      const load = async (url) => {
        await withTimeout(wc.loadURL(url), `load ${url}`)
        await sleep(300)
      }
      const reload = async () => {
        const done = new Promise((resolve) => wc.once('did-finish-load', resolve))
        wc.reload()
        await withTimeout(done, 'reload')
        await sleep(300)
      }
      const pixel = async (x = 600, y = 400) => {
        const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1280, height: 800, scale: 1 } })
        const image = nativeImage.createFromBuffer(Buffer.from(shot.data, 'base64'))
        const size = image.getSize()
        const bitmap = image.toBitmap()
        const at = (y * size.width + x) * 4
        return [bitmap[at + 2], bitmap[at + 1], bitmap[at]] // BGRA
      }
      return { view, wc, send, evalTop, load, reload, pixel }
    }

    // D1
    const v1 = await makeView()
    await v1.load(`${A}plain.html`)
    const t0 = await v1.evalTop('document.title')
    let a1 = await v1.send('Emulation.setEmulatedMedia', DARK_MEDIA)
    await v1.reload()
    const t1 = await v1.evalTop('document.title')
    await v1.send('Emulation.setEmulatedMedia', CLEAR_MEDIA)
    await v1.reload()
    const t2 = await v1.evalTop('document.title')
    check('D1: setEmulatedMedia dark gives scheme-dark, value "" gives scheme-light again', t0 === 'scheme-light' && t1 === 'scheme-dark' && t2 === 'scheme-light', `before ${t0}, dark ${t1}, cleared ${t2}; answer ${JSON.stringify(a1)}`)
    // live (without a reload) for the record
    await v1.send('Emulation.setEmulatedMedia', DARK_MEDIA)
    const liveMatch = await v1.evalTop("matchMedia('(prefers-color-scheme: dark)').matches")
    info(`D1 recorded: matchMedia answers ${liveMatch} right after the call, with no reload`)
    await v1.send('Emulation.setEmulatedMedia', CLEAR_MEDIA)
    v1.wc.debugger.detach()

    // D2
    const v2 = await makeView()
    await v2.load(`${A}plain.html`)
    const p0 = await v2.pixel()
    const a2 = await v2.send('Emulation.setAutoDarkModeOverride', { enabled: true })
    const pLive = await v2.pixel()
    await v2.reload()
    const pReload = await v2.pixel()
    const a3 = await v2.send('Emulation.setAutoDarkModeOverride', {})
    const pClearedLive = await v2.pixel()
    await v2.reload()
    const pCleared = await v2.pixel()
    check(
      'D2: setAutoDarkModeOverride { enabled: true } answers {}; dark after a reload; cleared and reloaded it is light',
      JSON.stringify(a2) === '{}' && JSON.stringify(a3) === '{}' && luminance(pReload) < 80 && luminance(pCleared) > 200 && luminance(p0) > 200,
      `before ${p0}, live ${pLive}, after reload ${pReload}, cleared+reload ${pCleared}; answers ${JSON.stringify(a2)} ${JSON.stringify(a3)}`
    )
    info(`D2 recorded: right after clearing, with no reload, the pixel is ${luminance(pClearedLive) > 200 ? 'light again (live)' : 'still dark (after a reload only)'} (luminance ${luminance(pClearedLive).toFixed(0)})`)
    info(`D2 recorded: the pixel is ${luminance(pLive) < 80 ? 'already dark live (no reload)' : 'still light live, dark only after a reload'} (live luminance ${luminance(pLive).toFixed(0)})`)
    v2.wc.debugger.detach()

    // D3
    const v3 = await makeView()
    await v3.send('Emulation.setEmulatedMedia', DARK_MEDIA)
    await v3.send('Emulation.setAutoDarkModeOverride', { enabled: true })
    await v3.load(`${A}own-dark.html`)
    const p3 = await v3.pixel()
    check('D3: a page with its own dark theme keeps it (pixel within 8 of 16,32,48)', Math.abs(p3[0] - 16) <= 8 && Math.abs(p3[1] - 32) <= 8 && Math.abs(p3[2] - 48) <= 8, `pixel ${p3}`)

    // D4: same view, A plain, B plain, frame.html
    await v3.load(`${A}plain.html`)
    const titleA = await v3.evalTop('document.title')
    await v3.load(`${B}plain.html`)
    const titleB = await v3.evalTop('document.title')
    const pB = await v3.pixel()
    await v3.load(`${A}frame.html`)
    await sleep(500)
    const inner = await v3.evalTop('window.__inner')
    check('D4: dark survives navigation to another origin and reaches an iframe of origin B', titleA === 'scheme-dark' && titleB === 'scheme-dark' && inner === 'scheme-dark' && luminance(pB) < 80, `A ${titleA}, B ${titleB}, frame inner ${inner}, pixel of B ${pB}`)
    v3.wc.debugger.detach()

    // D5
    const v5 = await makeView()
    await v5.load(`${A}plain.html`)
    const t5 = await v5.evalTop('document.title')
    const p5 = await v5.pixel()
    check('D5: a second view on the same partition with no calls stays light', t5 === 'scheme-light' && luminance(p5) > 200, `title ${t5}, pixel ${p5}`)
    v5.wc.debugger.detach()

    // D6: what the tool's screenshot path sees
    const v6 = await makeView()
    await v6.send('Emulation.setEmulatedMedia', DARK_MEDIA)
    await v6.send('Emulation.setAutoDarkModeOverride', { enabled: true })
    await v6.load(`${A}plain.html`)
    const p6 = await v6.pixel()
    check('D6: Page.captureScreenshot (the tool path) of a dark page is dark', luminance(p6) < 80, `pixel ${p6}`)
    v6.wc.debugger.detach()
  } catch (error) {
    check('probe ran without an exception', false, message(error))
  } finally {
    clearTimeout(kill)
    for (const server of servers) server.close()
  }
  const failed = results.filter((ok) => !ok).length
  console.log(`RESULT ${failed === 0 ? 'ok' : 'FAIL'}: ${results.length - failed} of ${results.length} checks ok`)
  app.exit(failed === 0 ? 0 : 1)
}

app.whenReady().then(main)
