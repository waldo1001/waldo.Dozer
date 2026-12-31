// Built-in browser, probe C0 of slice 254: what a tab a page opens can rely on.
// Usage: npx electron scripts/probe-browser-tabs.mjs --user-data-dir="$(mktemp -d)"
// Every view is made as `src/main/browser/electronHost.ts` makes it (sandboxed, no preload, no Node). Loads only pages of its own server on
// 127.0.0.1, an in-memory partition, a hidden window. Prints one line per check ("ok" or "FAIL"; "info" lines are findings, not checks), then
// "RESULT ok" and exit 0, or "RESULT FAIL" and exit 1.
// The N checks build their views by hand. The G checks run the app's REAL `ElectronPageHost` and `BrowserPages` (bundled into scratch), each case in its
// own child process: the guard they test failed by taking the whole main process down (SIGTRAP), and a child that dies is a FAIL.
// `--only=G` or `--only=<name,...>` runs a part of it.
import { app, BrowserWindow, WebContentsView, session } from 'electron'
import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createServer } from 'node:http'
import { mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const STEP_TIMEOUT_MS = 10_000
const CHUNKS = 40
const CHUNK = 65_536
const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` | ${String(detail).slice(0, 220)}` : ''}`)
}
const info = (name, detail) => console.log(`info ${name} | ${String(detail).slice(0, 220)}`)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const within = (promise, ms, label) => Promise.race([promise, sleep(ms).then(() => Promise.reject(new Error(`timeout after ${ms} ms: ${label}`)))])
const until = async (test, label) => {
  const end = Date.now() + STEP_TIMEOUT_MS
  while (Date.now() < end) {
    if (await test()) return
    await sleep(25)
  }
  throw new Error(`timeout: ${label}`)
}

const PAGES = {
  '/opener': `<!doctype html><title>opener</title><a id="blank" href="/target" target="_blank">t</a><a id="noopener" href="/target" target="_blank" rel="noopener">n</a><a id="file" href="/attach" target="_blank">f</a><a id="slow" href="/slow" target="_blank">s</a><script>addEventListener('message', (e) => { document.title = 'got:' + e.data })</script>`,
  '/popup': `<!doctype html><title>popup</title><script>document.title = 'popup-opener-' + (window.opener ? 'yes' : 'no'); if (window.opener) window.opener.postMessage('from-popup', '*')</script>`,
  '/target': `<!doctype html><title>target</title><script>document.title = 'target-opener-' + (window.opener ? 'yes' : 'no')</script>`
}

/** A one-page PDF with a correct cross-reference table. */
const PDF = (() => {
  const stream = 'BT /F1 24 Tf 40 100 Td (Probe PDF) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
  ]
  let body = '%PDF-1.4\n'
  const offsets = objects.map((object, i) => {
    const at = body.length
    body += `${i + 1} 0 obj\n${object}\nendobj\n`
    return at
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(body, 'latin1')
})()

function startServer() {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const path = req.url.split('?')[0]
      if (path === '/attach') {
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="a.bin"', 'content-length': '4' })
        return res.end('data')
      }
      if (path === '/slow') {
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="slow.bin"', 'content-length': String(CHUNKS * CHUNK) })
        let sent = 0
        const pump = () => {
          if (sent++ >= CHUNKS) return res.end()
          res.write(Buffer.alloc(CHUNK))
          setTimeout(pump, 50)
        }
        return pump()
      }
      if (path === '/f.pdf') {
        res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': String(PDF.length) })
        return res.end(PDF)
      }
      res.setHeader('content-type', 'text/html')
      res.end(PAGES[path] ?? PAGES['/target'])
    })
    server.listen(0, '127.0.0.1', () => resolve(server))
  })
}

// --- G: the real host and pages -------------------------------------------------------------------------------------------------

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const BLOB = "URL.createObjectURL(new Blob(['preview'], { type: 'text/html' }))"
/** What each case runs in the first tab (a page of the probe's own server), and what the addresses of all tabs must be afterwards. */
const PDF_BLOB = "fetch('/f.pdf').then((r) => r.arrayBuffer()).then((b) => window.open(URL.createObjectURL(new Blob([b], { type: 'application/pdf' }))))"
/** A sandboxed frame has the origin `null`, and so has a blob of its own. */
const NULL_FRAME = `<script>const b = URL.createObjectURL(new Blob(['x'], { type: 'text/html' })); window.open(b); parent.postMessage('asked', '*')</` + 'script>'
/** `blob`: the tab (0 or 1) that must end on a `blob:http` address; a second tab leaves the first on `/opener`. `pdf`: the last tab is a PDF and says so. */
const CASES = {
  'same-tab-blob': { blob: 0, code: () => `location.href = ${BLOB}; 1` },
  'same-tab-foo': { code: () => `location.href = 'foo://x'; 1` },
  'same-tab-mailto': { code: () => `location.href = 'mailto:nobody@example.invalid'; 1` },
  'popup-then-blob': { blob: 1, code: () => `const w = window.open(''); w.location = ${BLOB}; 1` },
  'popup-then-blob-later': { blob: 1, code: () => `const b = ${BLOB}; const w = window.open(''); setTimeout(() => (w.location = b), 100); 1` },
  'popup-page-then-blob': { blob: 1, code: () => `const b = ${BLOB}; const w = window.open('/target'); setTimeout(() => (w.location = b), 500); 1` },
  'popup-then-blob-claude': { blob: 1, claude: true, code: () => `const w = window.open(''); w.location = ${BLOB}; 1` },
  'popup-pdf': { blob: 1, pdf: true, code: () => `${PDF_BLOB}; 1` },
  'http-pdf': { expect: '/f.pdf', pdf: true, code: () => `location.href = '/f.pdf'; 1` },
  'popup-null-blob': { asked: true, code: () => `const f = document.createElement('iframe'); f.sandbox = 'allow-scripts allow-popups'; f.srcdoc = ${JSON.stringify(NULL_FRAME)}; document.body.appendChild(f); 1` },
  'popup-then-foo': { code: () => `const w = window.open(''); w.location = 'foo://x'; 1` },
  'popup-then-mailto': { code: () => `const w = window.open(''); w.location = 'mailto:nobody@example.invalid'; 1` },
  'blocked-then-http': { expect: '/target', code: () => `location.href = 'foo://x'; location.href = '/target'; 1` },
  // The next two may end on either page: main may not have heard of the http navigation yet when the stop runs, and then it is lost with the blocked one
  // (accepted; docs/SDK-FACTS.md, slice 254). What must hold: the process lives and nothing blocked loaded.
  'blocked-then-http-next-task': { either: true, expect: '/target', code: () => `location.href = 'foo://x'; setTimeout(() => (location.href = '/target'), 0); 1` },
  'blocked-then-app-load': { either: true, expect: '/target', code: () => `location.href = 'foo://x'; 1`, appLoad: '/target' },
  'cdp-file-is-stopped': { cdp: 'file:///etc/hosts' }
}

async function bundle(dir) {
  const { build } = await import('rolldown')
  const root = fileURLToPath(new URL('..', import.meta.url))
  const entry = join(dir, 'entry.mjs')
  writeFileSync(entry, ['electronHost', 'pages', 'readPage'].map((f) => `export * from ${JSON.stringify(join(root, 'src/main/browser', `${f}.ts`))}`).join('\n'))
  const file = join(dir, 'real.mjs')
  await build({ input: entry, platform: 'node', external: ['electron', /^node:/], output: { file, format: 'esm' }, logLevel: 'silent' })
  return file
}

/** One case, in a child: exit 0 with a JSON line, or the process dies. */
async function runCase(name) {
  const spec = CASES[name]
  const { ElectronPageHost, BrowserPages, READ_PAGE_SCRIPT } = await import(pathToFileURL(arg('bundle')).href)
  const server = await startServer()
  const base = `http://127.0.0.1:${server.address().port}`
  const pages = new BrowserPages({
    host: new ElectronPageHost({ mainWindow: () => undefined, ownWindow: () => undefined }),
    ownerOf: () => ({ kind: 'profile', id: 'probe' }),
    downloadDirOf: () => null,
    isViewed: () => false,
    publish: () => undefined,
    stagingRoot: join(app.getPath('userData'), 'downloads')
  })
  const page = await pages.ensure('s1')
  await page.view.load(`${base}/opener`)
  const run = () => page.view.send('Runtime.evaluate', { expression: `(() => { ${spec.code().replace(/1$/, 'return 1')} })()`, userGesture: true, returnByValue: true })
  if (spec.cdp) await page.view.send('Page.navigate', { url: spec.cdp })
  else if (spec.claude) await pages.act(page, run)
  else await run()
  // At once, while the stop of the blocked address is still to come.
  if (spec.appLoad) await new Promise((resolve) => setImmediate(resolve)).then(() => page.view.load(`${base}${spec.appLoad}`))
  await sleep(1_500)
  const tabs = pages.tabsOf('s1')
  const urls = tabs.map((p) => (p.view.url().startsWith(base) ? p.view.url().slice(base.length) : p.view.url()))
  const answers = (await page.view.send('Runtime.evaluate', { expression: '1+1', returnByValue: true })).result.value
  const pdf = spec.pdf ? (await tabs[tabs.length - 1].view.send('Runtime.evaluate', { expression: READ_PAGE_SCRIPT, returnByValue: true })).result.value.pdf : undefined
  const asked = spec.asked ? (await page.view.send('Runtime.evaluate', { expression: 'document.title', returnByValue: true })).result.value : undefined
  console.log(`CASE ${JSON.stringify({ urls, answers, pdf, asked })}`)
}

function child(name, file) {
  const args = [fileURLToPath(import.meta.url), `--case=${name}`, `--bundle=${file}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'probe-tabs-case-'))}`]
  return new Promise((resolve) => {
    execFile(process.execPath, args, { timeout: 30_000 }, (error, stdout) => {
      const line = stdout.split('\n').find((l) => l.startsWith('CASE '))
      resolve({ died: error ? (error.signal ?? `exit ${error.code}`) : null, result: line ? JSON.parse(line.slice(5)) : null })
    })
  })
}

async function guardChecks(only) {
  const file = await bundle(mkdtempSync(join(tmpdir(), 'probe-tabs-bundle-')))
  for (const [name, spec] of Object.entries(CASES)) {
    if (only && only !== 'G' && !only.split(',').includes(name)) continue
    const { died, result } = await child(name, file)
    const expected = spec.expect ?? '/opener'
    const isBlob = (url) => /^blob:http:\/\/127\.0\.0\.1:\d+\//.test(url ?? '')
    const allowed = (url) => url === '' || url === 'about:blank' || url.startsWith('/') || isBlob(url)
    const landed = spec.either ? [expected, '/opener'] : [expected]
    const first = spec.blob === 0 ? isBlob(result?.urls[0]) : landed.includes(result?.urls[0])
    const second = spec.blob !== 1 || isBlob(result?.urls[1])
    const said = (!spec.pdf || result?.pdf === true) && (!spec.asked || result?.asked === 'got:asked')
    const ok = died === null && result !== null && result.answers === 2 && first && second && said && result.urls.every(allowed)
    if (spec.either && ok) info(`G ${name}`, result.urls[0] === expected ? `the http address loaded (${expected})` : 'the http navigation was lost, the old page stayed (/opener)')
    const says = spec.blob !== undefined ? ', the preview loads' : spec.expect && !spec.either ? ', the http address is loaded' : ', the blocked address is not loaded'
    check(`G ${name}: the process lives${says}${spec.pdf ? ', read_page knows a PDF' : ''}`, ok, died ? `the process died: ${died}` : JSON.stringify(result))
  }
}

app.dock?.hide()
app.on('window-all-closed', () => undefined)
app.whenReady().then(async () => {
  if (arg('case')) {
    try {
      await runCase(arg('case'))
      app.exit(0)
    } catch (error) {
      console.log(`CASEERROR ${error?.stack ?? error}`)
      app.exit(3)
    }
    return
  }
  const only = arg('only')
  if (only) {
    await guardChecks(only)
    const ok = results.length > 0 && results.every(Boolean)
    console.log(ok ? 'RESULT ok' : 'RESULT FAIL')
    app.exit(ok ? 0 : 1)
    return
  }
  const server = await startServer()
  const base = `http://127.0.0.1:${server.address().port}`
  const window = new BrowserWindow({ width: 1280, height: 1600, show: false, skipTaskbar: true, focusable: false })
  const ses = session.fromPartition('probe-tabs')
  const dir = mkdtempSync(join(tmpdir(), 'probe-tabs-'))
  const made = [] // every view a page opened, newest last
  const asked = []
  const downloads = []
  let deny = false
  let exit = 1

  const send = (view, method, params = {}) => within(view.webContents.debugger.sendCommand(method, params), STEP_TIMEOUT_MS, method)
  const evaluate = async (view, expression) => (await send(view, 'Runtime.evaluate', { expression, returnByValue: true, userGesture: true })).result.value

  const wire = (view) => {
    const wc = view.webContents
    wc.on('will-prevent-unload', () => undefined)
    wc.setWindowOpenHandler(({ url, disposition }) => {
      asked.push({ url, disposition, from: view })
      if (deny) return { action: 'deny' }
      return {
        action: 'allow',
        outlivesOpener: true,
        createWindow: (options) => {
          const child = new WebContentsView({ webContents: options.webContents })
          wire(child)
          const entry = { view: child, url, enabled: null, destroyed: false, openerSession: wc.session }
          child.webContents.once('destroyed', () => (entry.destroyed = true))
          // What the pages do inside `tab-opened`: park the view, then attach the debugger, before anything was loaded.
          window.contentView.addChildView(child)
          child.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
          child.webContents.setZoomFactor(1)
          child.webContents.debugger.attach('1.3')
          const calls = [
            child.webContents.debugger.sendCommand('Runtime.enable'),
            child.webContents.debugger.sendCommand('Page.enable'),
            child.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true })
          ]
          entry.enabled = within(Promise.all(calls), 4_000, 'start-up calls').then(() => true, (error) => String(error.message))
          made.push(entry)
          return child.webContents
        }
      }
    })
  }

  const makeView = async (url) => {
    const view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } })
    wire(view)
    window.contentView.addChildView(view)
    view.setBounds({ x: 0, y: 0, width: 1280, height: 800 })
    await view.webContents.loadURL('about:blank')
    view.webContents.debugger.attach('1.3')
    await send(view, 'Runtime.enable')
    await view.webContents.loadURL(url)
    return view
  }

  const close = (view) => {
    const wc = view.webContents
    if (wc.debugger.isAttached()) wc.debugger.detach()
    window.contentView.removeChildView(view)
    wc.close()
  }

  const nextView = async (count) => {
    await until(() => made.length > count, 'a new view')
    return made[made.length - 1]
  }
  const loaded = async (entry, expected) => {
    await until(() => !entry.view.webContents.isLoading() && entry.view.webContents.getURL() === expected, `load ${expected}`)
  }

  ses.on('will-download', (_event, item, webContents) => {
    const entry = { item, from: webContents, urlAtStart: webContents?.getURL(), state: null }
    item.setSavePath(join(dir, `d${downloads.length}.bin`))
    item.once('done', (_e, state) => (entry.state = state))
    downloads.push(entry)
  })

  try {
    const opener = await makeView(`${base}/opener`)

    // N1, N2
    let n = made.length
    await evaluate(opener, `window.w = window.open(${JSON.stringify(`${base}/popup`)}); undefined`)
    const popup = await nextView(n)
    await loaded(popup, `${base}/popup`)
    await until(() => opener.webContents.getTitle() === 'got:from-popup', 'the postMessage')
    const enabled = await popup.enabled
    const hasOpener = await evaluate(popup.view, 'window.opener !== null')
    const leak = await evaluate(popup.view, "typeof require + ',' + typeof process")
    const prefs = popup.view.webContents.getLastWebPreferences()
    check(
      'N1: window.open makes a second view that reaches its opener, on the same jar, sandboxed and without preload or Node',
      popup.view.webContents.getTitle() === 'popup-opener-yes' && hasOpener === true && popup.view.webContents.session === opener.webContents.session && leak === 'undefined,undefined' &&
        prefs.sandbox === true && prefs.contextIsolation === true && prefs.nodeIntegration === false && !prefs.preload,
      `title ${popup.view.webContents.getTitle()}, sameSession ${popup.view.webContents.session === opener.webContents.session}, ${leak}, sandbox ${prefs.sandbox}, contextIsolation ${prefs.contextIsolation}, nodeIntegration ${prefs.nodeIntegration}, preload ${prefs.preload}`
    )
    check('N2: the debugger attaches inside createWindow and Runtime.enable answers within 4 s; 1+1 is 2 after the load', enabled === true && (await evaluate(popup.view, '1+1')) === 2, `start-up calls ${enabled}`)

    // N3
    n = made.length
    const before = asked.length
    await evaluate(opener, `window.w3 = window.open(''); window.w3.location = ${JSON.stringify(`${base}/target`)}; undefined`)
    const empty = await nextView(n)
    await loaded(empty, `${base}/target`)
    check("N3: window.open('') reaches the handler with about:blank and the view ends on the address set later", asked[before]?.url === 'about:blank', `asked ${asked[before]?.url}, ends on ${empty.view.webContents.getURL()}`)

    // N4
    n = made.length
    await evaluate(popup.view, `window.open(${JSON.stringify(`${base}/target`)}); undefined`)
    const third = await nextView(n)
    await loaded(third, `${base}/target`)
    check('N4: a popup opens a popup', third.view.webContents.getTitle() === 'target-opener-yes', third.view.webContents.getTitle())

    // N5
    const seen = []
    for (const id of ['blank', 'noopener']) {
      n = made.length
      const at = asked.length
      await evaluate(opener, `document.getElementById('${id}').click()`)
      const tab = await nextView(n)
      await loaded(tab, `${base}/target`)
      seen.push(`${id}: ${asked[at]?.disposition}, ${tab.view.webContents.getTitle()}`)
    }
    check('N5: a target=_blank link reaches the handler as foreground-tab, with and without rel=noopener', asked.slice(-2).every((a) => a.disposition === 'foreground-tab'), seen.join(' ; '))

    // N6
    n = made.length
    await evaluate(opener, `window.w6 = window.open(${JSON.stringify(`${base}/popup`)}); undefined`)
    const closing = await nextView(n)
    await loaded(closing, `${base}/popup`)
    const closingView = closing.view
    await evaluate(opener, 'window.w6.close()')
    await until(() => closing.destroyed, 'destroyed')
    check('N6: w.close() of the opener destroys the popup (destroyed fires)', closing.destroyed, `destroyed ${closing.destroyed}`)
    info('after destroyed, view.webContents', closingView.webContents === undefined || closingView.webContents === null ? String(closingView.webContents) : `an object, isDestroyed ${closingView.webContents.isDestroyed()}`)
    try {
      window.contentView.removeChildView(closingView)
      info('removeChildView of a destroyed view', 'no error')
    } catch (error) {
      info('removeChildView of a destroyed view', error.message)
    }

    // N7
    const owner = await makeView(`${base}/opener`)
    n = made.length
    await evaluate(owner, `window.open(${JSON.stringify(`${base}/popup`)}); undefined`)
    const orphan = await nextView(n)
    await loaded(orphan, `${base}/popup`)
    close(owner)
    await sleep(500)
    check('N7: closing the opener leaves the popup (outlivesOpener)', !orphan.destroyed && (await evaluate(orphan.view, '1+1')) === 2, `destroyed ${orphan.destroyed}`)

    // N8
    n = made.length
    let d = downloads.length
    await evaluate(opener, "document.getElementById('file').click()")
    const fileTab = await nextView(n)
    await until(() => downloads.length > d && downloads[d].state !== null, 'the download')
    check('N8: the download of a new-tab link comes from the new view, whose address is empty', downloads[d].from === fileTab.view.webContents && downloads[d].urlAtStart === '', `fromNewView ${downloads[d].from === fileTab.view.webContents}, url '${downloads[d].urlAtStart}', state ${downloads[d].state}`)

    // N9
    n = made.length
    d = downloads.length
    await evaluate(opener, "document.getElementById('slow').click()")
    const slowTab = await nextView(n)
    await until(() => downloads.length > d, 'the slow download')
    const slow = downloads[d]
    await sleep(300)
    const atClose = slow.item.getReceivedBytes()
    close(slowTab.view)
    await within(until(() => slow.state !== null, 'the end of the slow download'), 20_000, 'slow download')
    const size = statSync(join(dir, `d${d}.bin`)).size
    check('N9: the download goes on after its view closed', slow.state === 'completed' && size === CHUNKS * CHUNK && slowTab.destroyed, `at close ${atClose} bytes, state ${slow.state}, file ${size} of ${CHUNKS * CHUNK}, view destroyed ${slowTab.destroyed}`)

    // Findings for the host: a CDP click on a button that closes its own page (a sign-in window's Done button).
    n = made.length
    await evaluate(opener, `window.open(${JSON.stringify(`${base}/popup`)}); undefined`)
    const self = await nextView(n)
    await loaded(self, `${base}/popup`)
    await self.enabled
    await evaluate(self.view, "document.body.innerHTML = '<button style=\"position:fixed;left:0;top:0;width:200px;height:100px\" onclick=\"window.close()\">Done</button>'")
    await send(self.view, 'Runtime.evaluate', { expression: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))', awaitPromise: true })
    const dbg = self.view.webContents.debugger
    const outcome = (method, params) => within(dbg.sendCommand(method, params), 5_000, 'no answer in 5 s').then(() => 'answered', (error) => `rejected: ${error.message}`)
    const at = { x: 50, y: 50, button: 'left', clickCount: 1 }
    await outcome('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 50, y: 50 })
    info('mousePressed', await outcome('Input.dispatchMouseEvent', { type: 'mousePressed', ...at }))
    info('mouseReleased that closes the page', await outcome('Input.dispatchMouseEvent', { type: 'mouseReleased', ...at }))
    await sleep(300)
    info('the page after its own Done button', self.destroyed ? 'destroyed' : 'still there')

    // N10
    deny = true
    const isNull = await evaluate(opener, `window.open(${JSON.stringify(`${base}/popup`)}) === null`)
    check('N10: with deny, window.open returns null', isNull === true, `null ${isNull}`)

    await guardChecks()
    exit = results.every(Boolean) ? 0 : 1
  } catch (error) {
    check('probe ran to the end', false, String(error?.message ?? error))
  }
  console.log(`(${results.filter(Boolean).length}/${results.length} checks, electron ${process.versions.electron}, chrome ${process.versions.chrome})`)
  console.log(exit === 0 ? 'RESULT ok' : 'RESULT FAIL')
  server.close()
  app.exit(exit)
})
