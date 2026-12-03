// Slice 138, B0: the Electron facts that the frame slices (139 to 143) build on. Answered before any product code, on the fixture of
// scripts/fixtures/browser-frames/ (a page with a same-site `srcdoc` frame and a frame on another site).
//   F-1 .. F-9: the checks that slices 139 to 142 need; the probe exits 0 only when all of them pass.
//   X-1 .. X-5: what a frame of another site gives over its own CDP session; recorded as "info", never a failure (a later slice, 144).
// Usage: npx electron scripts/probe-browser-frames.mjs --user-data-dir=$(mktemp -d)
// Pages only from servers of its own on 127.0.0.1 and localhost; one hidden 1280x800 window. Prints "ok"/"FAIL" per check, then RESULT; exits 0 when all F checks passed,
// 1 when one failed, 2 when the probe itself ran longer than 60 s.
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
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` | ${String(detail).slice(0, 300)}` : ''}`)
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

const serve = (handler, host) =>
  new Promise((resolve) => {
    const server = createServer(handler)
    server.listen(0, host, () => resolve(server))
  })
const page = (name) => readFileSync(join(FIXTURE, name), 'utf8')

async function main() {
  const kill = setTimeout(() => {
    console.log('FAIL the probe ran longer than 60 s')
    process.exit(2)
  }, 60_000)
  const servers = []
  let wc
  try {
    const serverB = await serve((req, res) => {
      res.setHeader('content-type', 'text/html')
      res.end(page('cross.html'))
    }, 'localhost')
    const serverC = await serve((req, res) => {
      res.setHeader('content-type', 'text/html')
      res.end(page('cross.html'))
    }, '127.0.0.1')
    const portB = serverB.address().port
    const portC = serverC.address().port
    const serverA = await serve((req, res) => {
      res.setHeader('content-type', 'text/html')
      const name = req.url.startsWith('/signin') ? 'signin.html' : 'index.html'
      res.end(page(name).replace('http://localhost:8765/cross.html', `http://localhost:${portB}/cross.html`))
    }, '127.0.0.1')
    servers.push(serverA, serverB, serverC)
    const base = `http://127.0.0.1:${serverA.address().port}/`
    info(`servers: fixture ${base}, other site http://localhost:${portB}/, same-site spare http://127.0.0.1:${portC}/`)

    const window = new BrowserWindow({ show: false, width: 1280, height: 800 })
    const view = new WebContentsView({ webPreferences: { partition: `frames-${Math.random()}`, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } })
    window.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
    wc = view.webContents
    await withTimeout(wc.loadURL('about:blank'), 'load about:blank')
    wc.debugger.attach('1.3')

    // Events: execution contexts, and the targets that auto-attach finds.
    const contexts = new Map()
    const attached = []
    const detached = []
    wc.debugger.on('message', (_event, method, params) => {
      if (method === 'Runtime.executionContextCreated') contexts.set(params.context.id, params.context)
      else if (method === 'Runtime.executionContextDestroyed') contexts.delete(params.executionContextId)
      else if (method === 'Runtime.executionContextsCleared') contexts.clear()
      else if (method === 'Target.attachedToTarget') attached.push(params)
      else if (method === 'Target.detachedFromTarget') detached.push(params)
    })
    const send = (method, params = {}, sessionId) =>
      withTimeout(sessionId ? wc.debugger.sendCommand(method, params, sessionId) : wc.debugger.sendCommand(method, params), method)
    const evalTop = async (expression, extra = {}) => {
      const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, ...extra })
      if (answer.exceptionDetails) throw new Error(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text))
      return answer.result.value
    }
    const evalIn = async (sessionId, expression) => {
      const answer = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId)
      if (answer.exceptionDetails) throw new Error(String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text))
      return answer.result.value
    }
    const frames2 = () => evalTop('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
    const click = async (x, y) => {
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
      await sleep(150)
    }
    const APP = "document.getElementById('app')"
    const IN = `${APP}.contentDocument`
    const box = (id) => `(() => { const f = document.getElementById('${id}'); const r = f.getBoundingClientRect(); return { x: r.left + f.clientLeft, y: r.top + f.clientTop } })()`
    const centre = (selector) => `(() => { const r = ${IN}.querySelector('${selector}').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`

    await send('Runtime.enable')
    await send('Page.enable')
    await send('Emulation.setFocusEmulationEnabled', { enabled: true })

    const loaded = Date.now()
    await withTimeout(wc.loadURL(base), 'load the fixture')
    const afterLoad = Date.now()
    await frames2()

    // F-9 first, because it is a clock: the frame has no rows at the end of loadURL, and they appear 1.0 to 3.0 s later.
    let rowsAtLoad = -1
    try {
      rowsAtLoad = await evalTop(`${IN}.querySelectorAll('tbody tr').length`)
    } catch (error) {
      info(`F-9 rows at load: ${message(error)}`)
    }
    let appeared = -1
    for (let i = 0; i < 20 && appeared < 0; i += 1) {
      await sleep(200)
      if (await evalTop(`${IN}.body.innerText.includes('USER.A')`).catch(() => false)) appeared = Date.now() - afterLoad
    }
    check('F-9: no rows at the end of loadURL; they appear 1,000 to 3,000 ms later', rowsAtLoad === 0 && appeared >= 1000 && appeared <= 3000, `rows at load ${rowsAtLoad}, rows after ${appeared} ms (loadURL took ${afterLoad - loaded} ms)`)

    // F-1, F-2.
    const title = await evalTop(`${IN}.title`).catch((error) => `throws: ${message(error)}`)
    check('F-1: a top-level evaluate reads the title of the srcdoc frame', title === 'Inner app', title)
    const cross = await evalTop("(() => { try { return String(document.getElementById('xo').contentDocument) } catch (e) { return 'throws: ' + e.message } })()").catch((error) => `throws: ${message(error)}`)
    check('F-2: contentDocument of the frame on another site is null or throws', cross === 'null' || cross.startsWith('throws'), cross)
    info(`F-2 recorded: ${cross}`)

    // F-3: a CDP click through the frame.
    await evalTop('window.scrollTo(0, 0)')
    const fb = await evalTop(box('app'))
    const err = await evalTop(centre('#err'))
    await click(Math.round(fb.x + err.x), Math.round(fb.y + err.y))
    const clicks = await evalTop(`JSON.stringify(${APP}.contentWindow.clicks)`)
    check('F-3: a CDP click at the frame box plus the centre of #err pushes "err" to the frame', clicks.includes('"err"'), clicks)
    await evalTop(`${IN}.getElementById('d').style.display = 'none'`)

    // F-4: the wheel over the scroll container of the frame.
    const wrap = await evalTop(centre('.wrap'))
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(fb.x + wrap.x), y: Math.round(fb.y + wrap.y), deltaX: 3000, deltaY: 0 })
    await sleep(500)
    const scroll = await evalTop(`({ left: ${IN}.querySelector('.wrap').scrollLeft, sx: scrollX, sy: scrollY })`)
    check('F-4: mouseWheel deltaX 3000 over .wrap scrolls it by 3000 and the window stays at (0, 0)', scroll.left === 3000 && scroll.sx === 0 && scroll.sy === 0, JSON.stringify(scroll))

    // F-5: scrollIntoView centres a checkbox that is far out of sight, then a CDP click flips it.
    await evalTop(`window.scrollTo(0, 300); ${IN}.querySelector('.wrap').scrollLeft = 0`)
    await sleep(200)
    await evalTop(`${IN}.querySelector('tbody tr:nth-child(10) input[type=checkbox]').scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })`)
    await frames2()
    const fb5 = await evalTop(box('app'))
    const cb = await evalTop(centre('tbody tr:nth-child(10) input[type=checkbox]'))
    const page5 = { x: Math.round(fb5.x + cb.x), y: Math.round(fb5.y + cb.y) }
    const inside = page5.x >= 0 && page5.x < 1280 && page5.y >= 0 && page5.y < 800
    const hit = await evalTop(`(() => { const e = ${IN}.elementFromPoint(${cb.x}, ${cb.y}); return e ? e.tagName + ':' + e.type : 'none' })()`)
    const before = await evalTop(`${IN}.querySelector('tbody tr:nth-child(10) input[type=checkbox]').checked`)
    if (inside) await click(page5.x, page5.y)
    const after = await evalTop(`${IN}.querySelector('tbody tr:nth-child(10) input[type=checkbox]').checked`)
    check('F-5: scrollIntoView centre/centre puts the checkbox inside 1280x800, elementFromPoint finds it and a CDP click flips it', inside && hit === 'INPUT:checkbox' && before === true && after === false, `page (${page5.x}, ${page5.y}), hit ${hit}, checked ${before} -> ${after}`)
    await evalTop('window.scrollTo(0, 0)')

    // F-6: console mode.
    const plain = async (code) => send('Runtime.evaluate', { expression: code })
    await plain('const d = 1; d')
    const second = await plain('const d = 1; d')
    const detail6a = String(second.exceptionDetails?.exception?.description ?? second.exceptionDetails?.text ?? 'no exception')
    check('F-6a: without replMode a second "const d = 1; d" is a SyntaxError', /SyntaxError/.test(detail6a), detail6a.split('\n')[0])
    const repl = (code, extra = {}) => send('Runtime.evaluate', { expression: code, replMode: true, returnByValue: false, userGesture: true, timeout: 10_000, ...extra })
    const e1 = await repl('const e = 1; e')
    const e2 = await repl('const e = 2; e')
    const e3 = await repl('const r = await Promise.resolve(7); r + 1')
    check('F-6b: replMode redeclares a const, keeps the last expression and awaits a top-level await', e1.result?.value === 1 && e2.result?.value === 2 && e3.result?.value === 8, `${e1.result?.value}, ${e2.result?.value}, ${e3.result?.value}`)
    const p = await repl("new Promise((r) => setTimeout(() => r('late'), 50))")
    let late = null
    let rejected = null
    if (p.result?.objectId) late = await send('Runtime.awaitPromise', { promiseObjectId: p.result.objectId, returnByValue: true })
    const bad = await repl("Promise.reject(new Error('boom'))")
    if (bad.result?.objectId) rejected = await send('Runtime.awaitPromise', { promiseObjectId: bad.result.objectId, returnByValue: true })
    check(
      'F-6c: a promise as the last expression comes back as a promise object; awaitPromise gives its value, a rejection gives exceptionDetails',
      p.result?.subtype === 'promise' && typeof p.result.objectId === 'string' && late?.result?.value === 'late' && rejected?.exceptionDetails !== undefined,
      `subtype ${p.result?.subtype}, late ${late?.result?.value}, rejected ${rejected?.exceptionDetails ? 'exceptionDetails' : 'none'}`
    )
    const obj = await repl('({ a: [1, 2] })')
    const viaCall = obj.result?.objectId ? await send('Runtime.callFunctionOn', { objectId: obj.result.objectId, functionDeclaration: 'function () { return this }', returnByValue: true }) : null
    const two = await repl('1 + 1')
    const undef = await repl('undefined')
    check(
      'F-6d: an object has an objectId and callFunctionOn returns it by value; 1 + 1 is value 2 without objectId; undefined is type undefined',
      JSON.stringify(viaCall?.result?.value) === '{"a":[1,2]}' && two.result?.value === 2 && two.result?.objectId === undefined && undef.result?.type === 'undefined',
      `${JSON.stringify(viaCall?.result?.value)}, ${two.result?.value}, ${undef.result?.type}`
    )
    const started = Date.now()
    let outcome = 'pending'
    try {
      const spin = await withTimeout(repl('while (true) {}', { timeout: 2000 }), 'while(true)', 3000)
      outcome = `resolved with ${spin.exceptionDetails ? `exceptionDetails "${String(spin.exceptionDetails.exception?.description ?? spin.exceptionDetails.text).split('\n')[0]}"` : JSON.stringify(spin.result)}`
    } catch (error) {
      outcome = `rejected: ${message(error)}`
    }
    const spent = Date.now() - started
    const still = await repl('1 + 1').catch(() => null)
    info(`F-6e recorded: ${outcome} after ${spent} ms`)
    check('F-6e: while (true) {} with timeout 2000 settles within 3,000 ms and the page answers 2 afterwards', spent <= 3000 && !outcome.startsWith('rejected: timeout') && still?.result?.value === 2, `${outcome}; ${spent} ms; after ${still?.result?.value}`)

    // F-7: the execution context of the frame.
    const own = await send('Runtime.evaluate', { expression: APP, returnByValue: false })
    const node = own.result?.objectId ? await send('DOM.describeNode', { objectId: own.result.objectId }) : null
    const frameId = node?.node?.frameId
    const ctx = [...contexts.values()].find((c) => c.auxData?.frameId === frameId && c.auxData?.isDefault === true)
    let ctxTitle = null
    if (ctx) ctxTitle = (await repl('document.title', { contextId: ctx.id })).result?.value
    check('F-7: the default execution context of #app has its frame id (DOM.describeNode) and answers with the title "Inner app"', frameId !== undefined && ctx !== undefined && ctxTitle === 'Inner app', `frameId ${frameId}, context ${ctx?.id}, title ${ctxTitle}`)

    // F-8: a covered button.
    const cov = await evalTop(centre('#cov'))
    const top = await evalTop(`${IN}.elementFromPoint(${cov.x}, ${cov.y}).id`)
    check('F-8: elementFromPoint at the centre of #cov is #lid', top === 'lid', top)

    // X: the frame on another site.
    await send('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true })
    attached.length = 0
    const reloaded = new Promise((resolve) => wc.once('did-finish-load', resolve))
    wc.reload()
    await withTimeout(reloaded, 'reload', 10_000).catch((error) => info(`X-1 reload: ${message(error)}`))
    for (let i = 0; i < 25 && !attached.some((a) => a.targetInfo?.type === 'iframe'); i += 1) await sleep(200)
    const target = attached.find((a) => a.targetInfo?.type === 'iframe')
    info(`X-1 recorded: targets attached ${attached.map((a) => a.targetInfo?.type).join(',') || 'none'}`)
    let x1 = null
    if (target) x1 = await evalIn(target.sessionId, 'document.title').catch((error) => `throws: ${message(error)}`)
    info(`X-1 ${target ? 'an iframe target attached' : 'NO iframe target attached'}; document.title in its session: ${x1}`)
    const xo = await send('Runtime.evaluate', { expression: "document.getElementById('xo')", returnByValue: false })
    const xoNode = xo.result?.objectId ? await send('DOM.describeNode', { objectId: xo.result.objectId }) : null
    info(`X-2 DOM.describeNode(#xo).frameId ${xoNode?.node?.frameId}; targetInfo.targetId ${target?.targetInfo?.targetId}; equal ${xoNode?.node?.frameId === target?.targetInfo?.targetId}`)
    if (target) {
      const xb = await evalTop(box('xo'))
      const c = await evalIn(target.sessionId, "(() => { const r = document.getElementById('c').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()")
      const at = { x: Math.round(xb.x + c.x), y: Math.round(xb.y + c.y) }
      await sleep(500) // the browser needs the hit-test data of the frame before a click is routed into it
      await click(at.x, at.y)
      info(`X-4 clicked at (${at.x}, ${at.y}); the frame box is (${xb.x}, ${xb.y}), the button's centre in the frame (${c.x}, ${c.y})`)
      info(`X-4 window.hit in the other-site frame after a CDP click at its button: ${await evalIn(target.sessionId, 'window.hit').catch((error) => `throws: ${message(error)}`)}`)
      await evalIn(target.sessionId, "document.body.style.height = '3000px'; 0")
      await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: Math.round(xb.x + 100), y: Math.round(xb.y + 20), deltaX: 0, deltaY: 100 })
      await sleep(500)
      info(`X-5 scrollY of the other-site frame after mouseWheel deltaY 100 over it: ${await evalIn(target.sessionId, 'scrollY').catch((error) => `throws: ${message(error)}`)}; top scrollY ${await evalTop('scrollY')}`)
    }
    // X-3: the same frame element pointed at a page on the same host (127.0.0.1) but another port.
    const attachedBefore = attached.length
    const detachedBefore = detached.length
    await evalTop(`document.getElementById('xo').src = 'http://127.0.0.1:${portC}/cross.html'; 0`)
    await sleep(1500)
    const same = [...contexts.values()].filter((c) => String(c.origin).includes(`127.0.0.1:${portC}`))
    info(`X-3 after src to ${portC}: new targets ${attached.length - attachedBefore}, detached targets ${detached.length - detachedBefore}, contexts of the main session with that origin ${same.map((c) => `${c.id}(frameId ${c.auxData?.frameId}, default ${c.auxData?.isDefault})`).join(' ') || 'none'}`)
    const xo3 = await send('Runtime.evaluate', { expression: "document.getElementById('xo')", returnByValue: false })
    const xo3Node = xo3.result?.objectId ? await send('DOM.describeNode', { objectId: xo3.result.objectId }) : null
    info(`X-3 DOM.describeNode(#xo).frameId now ${xo3Node?.node?.frameId}; contentDocument readable from the top: ${await evalTop("String(document.getElementById('xo').contentDocument && document.getElementById('xo').contentDocument.title)").catch((error) => `throws: ${message(error)}`)}`)
  } catch (error) {
    check('probe ran to the end', false, message(error))
  } finally {
    clearTimeout(kill)
    try {
      wc?.debugger.detach()
    } catch {
      // already detached
    }
    for (const server of servers) server.close()
  }
  console.log(`RESULT: ${results.filter(Boolean).length} of ${results.length} checks ok`)
  app.exit(results.every(Boolean) ? 0 : 1)
}

app.on('window-all-closed', () => {})
app.whenReady().then(main)
