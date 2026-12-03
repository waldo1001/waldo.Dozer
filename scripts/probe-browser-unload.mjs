// Slice 148, B0: what Electron's `will-prevent-unload` does for a `WebContentsView` (the built-in browser's view), before any product code.
//   U-1, U-2, U-3, U-5: the checks slice 148 builds on; the probe exits 0 only when all of them pass.
//   U-4, U-6: recorded as "info", never a failure.
// Usage: npx electron scripts/probe-browser-unload.mjs --user-data-dir=$(mktemp -d)
// Pages only from a server of its own on 127.0.0.1; one hidden 1280x800 window. Prints "ok"/"FAIL" per check, then RESULT; exits 0 when all checks passed,
// 1 when one failed, 2 when the probe itself ran longer than 90 s.
import { app, BrowserWindow, WebContentsView } from 'electron'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const STEP_TIMEOUT_MS = 8_000
const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'browser-frames')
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
const page = (name) => readFileSync(join(FIXTURE, name), 'utf8')

async function main() {
  const kill = setTimeout(() => {
    console.log('FAIL the probe ran longer than 90 s')
    process.exit(2)
  }, 90_000)
  let server
  let wc
  let window
  try {
    server = await new Promise((resolve) => {
      const s = createServer((req, res) => {
        res.setHeader('content-type', 'text/html')
        res.end(page(req.url.startsWith('/stay') ? 'stay.html' : 'index.html'))
      })
      s.listen(0, '127.0.0.1', () => resolve(s))
    })
    const base = `http://127.0.0.1:${server.address().port}/`
    info(`server ${base}`)

    window = new BrowserWindow({ show: false, width: 1280, height: 800 })
    const view = new WebContentsView({ webPreferences: { partition: `unload-${Math.random()}`, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } })
    window.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
    wc = view.webContents
    await withTimeout(wc.loadURL('about:blank'), 'load about:blank')
    wc.debugger.attach('1.3')
    const send = (method, params = {}) => withTimeout(wc.debugger.sendCommand(method, params), method)
    const evalTop = async (expression) => {
      const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
      if (answer.exceptionDetails) throw new Error(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text))
      return answer.result.value
    }
    const frames2 = () => evalTop('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
    await send('Runtime.enable')
    await send('Page.enable')
    await send('Emulation.setFocusEmulationEnabled', { enabled: true })

    const click = async (x, y) => {
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
      await sleep(150)
    }
    const centreOf = (selector) => `(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`
    const clickTop = async (selector) => {
      await frames2()
      const at = await evalTop(centreOf(selector))
      await click(Math.round(at.x), Math.round(at.y))
    }
    const clickInFrame = async () => {
      await frames2()
      const f = await evalTop("(() => { const f = document.getElementById('app'); const r = f.getBoundingClientRect(); const b = f.contentDocument.getElementById('arm-frame').getBoundingClientRect(); return { x: r.left + f.clientLeft + b.left + b.width / 2, y: r.top + f.clientTop + b.top + b.height / 2 } })()")
      await click(Math.round(f.x), Math.round(f.y))
    }
    // Setup loads leave the previous (armed) page on purpose: a temporary listener allows the unload.
    const loadStay = async (query = '') => {
      const allow = (event) => event.preventDefault()
      wc.on('will-prevent-unload', allow)
      try {
        await withTimeout(wc.loadURL(`${base}stay.html${query}`), 'load stay.html')
      } finally {
        wc.off('will-prevent-unload', allow)
      }
      await frames2()
    }

    // What the view reports during one attempt to leave. `prevent` is what the will-prevent-unload listener answers.
    const attempt = async (name, run, prevent) => {
      const log = []
      const t0 = Date.now()
      let fired = null
      const onPrevent = (event) => {
        fired = Date.now() - t0
        log.push(`will-prevent-unload@${fired}`)
        if (prevent) event.preventDefault()
      }
      const onStart = (details) => {
        if (details.isMainFrame) log.push(`did-start-navigation@${Date.now() - t0}`)
      }
      const onStop = () => log.push(`did-stop-loading@${Date.now() - t0}`)
      const onFail = (_e, code, description, _url, isMainFrame) => {
        if (isMainFrame) log.push(`did-fail-load(${code} ${description})@${Date.now() - t0}`)
      }
      wc.on('will-prevent-unload', onPrevent)
      wc.on('did-start-navigation', onStart)
      wc.on('did-stop-loading', onStop)
      wc.on('did-fail-load', onFail)
      let promise = 'n/a'
      try {
        const p = run()
        if (p && typeof p.then === 'function') {
          promise = 'pending'
          p.then(
            () => (promise = `resolved@${Date.now() - t0}`),
            (error) => (promise = `rejected@${Date.now() - t0}(${message(error).split('\n')[0]})`)
          )
        }
        await sleep(1000)
      } finally {
        wc.off('will-prevent-unload', onPrevent)
        wc.off('did-start-navigation', onStart)
        wc.off('did-stop-loading', onStop)
        wc.off('did-fail-load', onFail)
      }
      info(`${name} recorded: fired ${fired === null ? 'no' : `at ${fired} ms`}; loadURL promise ${promise}; events ${log.join(', ') || 'none'}`)
      return { fired, log, promise }
    }
    const urlNow = () => wc.getURL()

    // U-1: the page asks to stay; nothing prevents the default.
    await loadStay()
    await clickTop('#arm')
    const u1 = await attempt('U-1', () => wc.loadURL(`${base}index.html`), false)
    check('U-1: after a click on #arm, loadURL fires will-prevent-unload and, without preventDefault, the page stays on stay.html', u1.fired !== null && urlNow().includes('/stay.html'), `fired ${u1.fired}, url ${urlNow()}`)

    // U-2: the listener allows the unload.
    await loadStay()
    await clickTop('#arm')
    const u2 = await attempt('U-2', () => wc.loadURL(`${base}index.html`), true)
    const title2 = await evalTop('document.title').catch(() => '')
    check('U-2: with preventDefault() in the listener, index.html loads (title "Frame fixture")', u2.fired !== null && title2 === 'Frame fixture' && urlNow().includes('/index.html'), `fired ${u2.fired}, title ${title2}, url ${urlNow()}`)

    // U-3: armed from inside the same-site frame.
    await loadStay()
    await clickInFrame()
    const u3 = await attempt('U-3', () => wc.loadURL(`${base}index.html`), false)
    check('U-3: after a click inside the same-site frame, loadURL fires will-prevent-unload and the page stays', u3.fired !== null && urlNow().includes('/stay.html'), `fired ${u3.fired}, url ${urlNow()}`)

    // U-4: armed by the page itself, no gesture.
    await loadStay('?armed=1')
    const u4 = await attempt('U-4', () => wc.loadURL(`${base}index.html`), false)
    info(`U-4 (no user gesture, handler set by the page): the event ${u4.fired === null ? 'does NOT fire' : 'fires'}; url ${urlNow()}`)

    // U-5: reload and back.
    await loadStay()
    await clickTop('#arm')
    const u5a = await attempt('U-5a (reload)', () => wc.reload(), false)
    const reloadOk = u5a.fired !== null && urlNow().includes('/stay.html')
    const allowOnce = (event) => event.preventDefault()
    wc.on('will-prevent-unload', allowOnce)
    await withTimeout(wc.loadURL(`${base}index.html`), 'load index.html').catch(() => {})
    wc.off('will-prevent-unload', allowOnce)
    await loadStay()
    await clickTop('#arm')
    const u5b = await attempt('U-5b (goBack)', () => wc.navigationHistory.goBack(), false)
    const backOk = u5b.fired !== null && urlNow().includes('/stay.html')
    check('U-5: after a click on #arm, reload() and goBack() fire will-prevent-unload and the page stays', reloadOk && backOk, `reload fired ${u5a.fired}, goBack fired ${u5b.fired}, url ${urlNow()}`)

    // U-6: closing the web contents.
    await loadStay()
    await clickTop('#arm')
    const closed = new Promise((resolve) => wc.once('destroyed', () => resolve(true)))
    let fired6 = false
    wc.on('will-prevent-unload', () => (fired6 = true))
    const t6 = Date.now()
    wc.close()
    const destroyed = await Promise.race([closed, sleep(1000).then(() => false)])
    info(`U-6 webContents.close() after a click on #arm: will-prevent-unload ${fired6 ? 'fires' : 'does not fire'}; destroyed ${destroyed ? `within ${Date.now() - t6} ms` : 'NOT within 1,000 ms'}; isDestroyed ${wc.isDestroyed()}`)
    if (!destroyed && !wc.isDestroyed()) wc.close({ waitForBeforeUnload: false })
  } catch (error) {
    check('probe ran to the end', false, message(error))
  } finally {
    clearTimeout(kill)
    try {
      if (wc && !wc.isDestroyed()) wc.debugger.detach()
    } catch {
      // already detached
    }
    server?.close()
  }
  console.log(`RESULT: ${results.filter(Boolean).length} of ${results.length} checks ok`)
  app.exit(results.every(Boolean) ? 0 : 1)
}

app.on('window-all-closed', () => {})
app.whenReady().then(main)
