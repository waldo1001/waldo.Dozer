// Built-in browser, probe of slice 253 (B0): does a session cookie (no expiry) survive a restart once `keepLogins` has given it one?
// Usage: npx electron scripts/probe-browser-logins.mjs --user-data-dir="$(mktemp -d)"
// Loads only pages of its own server on 127.0.0.1 (no outside network), a hidden window, sandboxed views. One line per check ("ok" or "FAIL"), then
// "RESULT ok" (exit 0) or "RESULT FAIL" (exit 1). The script starts itself again for every part of a run, so that each part is a real start of
// Electron on the same user data: --run=1 sets the cookies, --run=2 reads them after the restart, --run=3 sets one and kills itself, --run=4 reads it.
import { spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, WebContentsView, session } from 'electron'
// The rule under test is the app's own file, not a copy of it: it imports nothing, and Electron's Node strips its types.
import { KEEP_LOGIN_SECONDS, keepLogins } from '../src/main/browser/keepLogins.ts'

const STEP_TIMEOUT_MS = 10_000
const script = fileURLToPath(import.meta.url)
const flag = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const userData = flag('user-data-dir')
const run = flag('run')
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const check = (name, ok, detail = '') => console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` | ${String(detail).slice(0, 200)}` : ''}`)

/** The pages that set a session cookie and take it back or replace it at once: in one response, by script, and over a redirect. */
const AT_ONCE = {
  '/delete': ['sess=old; Path=/', 'sess=; Path=/; Max-Age=0'],
  '/replace': ['sess=old; Path=/', 'sess=new; Path=/; Max-Age=3600'],
  '/twice': ['sess=s1; Path=/', 'sess=s1; Path=/'],
}
const AT_ONCE_JS = {
  '/js-delete': "document.cookie='sess=old; path=/';document.cookie='sess=; path=/; max-age=0'",
  '/js-replace': "document.cookie='sess=old; path=/';document.cookie='sess=new; path=/; max-age=3600'",
}
const SET_JS = `<!doctype html><title>js</title><script>document.cookie='js=j1; path=/'</script>`

function startServer(port) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      res.setHeader('content-type', 'text/html')
      if (req.url === '/set') res.setHeader('set-cookie', ['sess=s1; Path=/; HttpOnly; SameSite=Lax', 'keep=k1; Path=/; Max-Age=3600'])
      if (req.url === '/set-one') res.setHeader('set-cookie', ['sess=s1; Path=/; HttpOnly; SameSite=Lax'])
      if (Object.hasOwn(AT_ONCE, req.url)) res.setHeader('set-cookie', AT_ONCE[req.url])
      if (req.url === '/redirect') {
        res.writeHead(302, { 'set-cookie': 'sess=old; Path=/', location: '/logout' })
        return res.end()
      }
      if (Object.hasOwn(AT_ONCE_JS, req.url)) return res.end(`<!doctype html><title>js</title><script>${AT_ONCE_JS[req.url]}</script>`)
      if (req.url === '/logout') res.setHeader('set-cookie', ['sess=; Path=/; Max-Age=0'])
      if (req.url === '/echo') return res.end(`<!doctype html><title>echo</title><body>${req.headers.cookie ?? 'none'}`)
      res.end(req.url === '/js' ? SET_JS : '<!doctype html><title>ok</title>')
    })
    server.listen(port, '127.0.0.1', () => resolve(server))
  })
}

/** A sandboxed view on its own persistent jar, with or without the rule. `sets` counts the calls of `set` the rule made. */
function makeJar(window, name, keep) {
  const ses = session.fromPartition(`persist:probe-${name}`)
  const counter = { sets: 0 }
  if (keep) {
    keepLogins({
      on: (event, listener) => ses.cookies.on(event, listener),
      set: (details) => {
        counter.sets++
        return ses.cookies.set(details)
      },
      flushStore: () => ses.cookies.flushStore(),
    })
  }
  const view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false } })
  window.contentView.addChildView(view)
  const load = async (url) => {
    await Promise.race([view.webContents.loadURL(url), wait(STEP_TIMEOUT_MS).then(() => Promise.reject(new Error(`timeout: ${url}`)))])
    // Longer than the settle time and the flush of the rule together.
    await wait(1_200)
  }
  const echo = async (base) => {
    await load(`${base}/echo`)
    return view.webContents.executeJavaScript('document.body.textContent')
  }
  return { cookies: ses.cookies, counter, load, echo }
}

const JARS = [['plain', false], ['kept', true], ['js', true], ['logout', true]]

async function part(base, window) {
  if (run === '1') {
    const [plain, kept, js, logout] = JARS.map(([name, keep]) => makeJar(window, name, keep))
    await plain.load(`${base}/set`)
    await kept.load(`${base}/set`)
    const now = Date.now() / 1000
    const [sess] = await kept.cookies.get({ name: 'sess' })
    check(
      'L3 the kept cookie has an expiry and keeps its flags',
      sess !== undefined && sess.session === false && sess.httpOnly === true && sess.sameSite === 'lax' && sess.hostOnly === true && Math.abs(sess.expirationDate - (now + KEEP_LOGIN_SECONDS)) <= 60,
      sess && JSON.stringify({ session: sess.session, httpOnly: sess.httpOnly, sameSite: sess.sameSite, hostOnly: sess.hostOnly, days: (sess.expirationDate - now) / 86400 }),
    )
    await js.load(`${base}/js`)
    await logout.load(`${base}/set`)
    await logout.load(`${base}/logout`)
    const out = await logout.echo(base)
    check('L5 a logout of the site removes a kept cookie', !out.includes('sess'), out)
    const once = makeJar(window, 'once', true)
    await once.load(`${base}/set-one`)
    check('L6 one set for one Set-Cookie', once.counter.sets === 1, `${once.counter.sets} set calls`)
    const atOnce = [
      ['L8 set and deleted in one response stays deleted', '/delete', 'none'],
      ['L9 set and replaced in one response keeps the new value', '/replace', 'sess=new'],
      ['L10 set and deleted by script stays deleted', '/js-delete', 'none'],
      ['L11 set and replaced by script keeps the new value', '/js-replace', 'sess=new'],
      ['L12 set, redirect, delete stays deleted', '/redirect', 'none'],
    ]
    for (const [name, path, expected] of atOnce) {
      const jar = makeJar(window, path.slice(1), true)
      await jar.load(`${base}${path}`)
      const got = await jar.echo(base)
      check(name, got === expected, got)
    }
    const twice = makeJar(window, 'twice', true)
    await twice.load(`${base}/twice`)
    const [same] = await twice.cookies.get({ name: 'sess' })
    check('L13 the same session cookie set twice is still kept', same?.session === false, `session: ${same?.session}`)
    return
  }
  if (run === '2') {
    const [plain, kept, js, logout] = JARS.map(([name, keep]) => makeJar(window, name, keep))
    const l1 = await plain.echo(base)
    check('L1 without the rule a session cookie is gone after a restart', l1 === 'keep=k1', l1)
    const l2 = await kept.echo(base)
    check('L2 with the rule it survives a restart', l2.split('; ').sort().join('; ') === 'keep=k1; sess=s1', l2)
    const l4 = await js.echo(base)
    check('L4 a document.cookie cookie survives a restart', l4.split('; ').includes('js=j1'), l4)
    const l5 = await logout.echo(base)
    check('L5 the logged out cookie stays gone after a restart', !l5.includes('sess'), l5)
    return
  }
  if (run === '3') {
    const killed = makeJar(window, 'kill', true)
    await killed.load(`${base}/set-one`)
    await wait(1_500)
    process.kill(process.pid, 'SIGKILL')
    await wait(STEP_TIMEOUT_MS)
    return
  }
  const l7 = await makeJar(window, 'kill', true).echo(base)
  check('L7 the cookie is on disk 1.5 s after it was set, also after a kill', l7.split('; ').includes('sess=s1'), l7)
}

if (userData === undefined) {
  console.log('usage: npx electron scripts/probe-browser-logins.mjs --user-data-dir="$(mktemp -d)"')
  app.exit(64)
} else if (run === undefined) {
  app.dock?.hide()
  const lines = []
  let port = 0
  const server = await startServer(0)
  port = server.address().port
  await new Promise((resolve) => server.close(resolve))
  for (const n of ['1', '2', '3', '4']) {
    const child = spawnSync(process.execPath, [script, `--user-data-dir=${userData}`, `--run=${n}`, `--port=${port}`], { encoding: 'utf8', timeout: 60_000 })
    const out = (child.stdout ?? '').split('\n').filter((line) => /^(ok  |FAIL)/.test(line))
    for (const line of out) console.log(line)
    lines.push(...out)
    // Part 3 ends by killing itself; every other part must end well.
    const ended = n === '3' ? child.signal === 'SIGKILL' : child.status === 0
    if (!ended) {
      const line = `FAIL part ${n} ended with status ${child.status}, signal ${child.signal}`
      console.log(line)
      lines.push(line)
    }
  }
  const ok = lines.length === 13 + 1 && lines.every((line) => line.startsWith('ok'))
  console.log(`RESULT ${ok ? 'ok' : 'FAIL'}`)
  app.exit(ok ? 0 : 1)
} else {
  app.dock?.hide()
  app.on('window-all-closed', () => {})
  app.whenReady().then(async () => {
    let code = 0
    try {
      const server = await startServer(Number(flag('port')))
      const window = new BrowserWindow({ width: 800, height: 600, show: false })
      await part(`http://127.0.0.1:${server.address().port}`, window)
      await wait(500)
      server.close()
    } catch (error) {
      code = 1
      console.log(`FAIL part ${run} | ${String(error).slice(0, 200)}`)
    }
    // A normal quit, so that the jars are written as they are when the app quits.
    process.exitCode = code
    app.quit()
  })
}
