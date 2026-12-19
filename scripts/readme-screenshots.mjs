// Takes the README screenshots from a scratch TEST COPY with the fake SDK (slice 197).
// Usage: node scripts/readme-screenshots.mjs [--probe] [--port <n>]     (default port 9341; exit 0 ok, 1 failed step, 2 usage)
//   SMOKE_APP="<path to a Dozer.app>"   use that bundle instead of the dist build scripts/smoke.sh makes.
// --probe: capture the hidden main window once and report whether the PNG is blank (P-1).
// Without it: writes docs/images/chat.png, needs-me.png and accounts.png.
// Safety: a fresh scratch DOZER_HOME, Test-* names, DOZER_FAKE_SDK=1; only the pid this script started is stopped.
// It never touches ~/.claude, ~/.dozer, /Applications or a running Dozer. Nothing is built here.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const IMAGES = join(ROOT, 'docs', 'images')
const args = process.argv.slice(2)
let probe = false
let port = 9341
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--probe') probe = true
  else if (args[i] === '--port' && /^\d+$/.test(args[i + 1] ?? '')) port = Number(args[++i])
  else {
    console.error('Usage: node scripts/readme-screenshots.mjs [--probe] [--port <n>]')
    process.exit(2)
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let step = 'start'
let pid = null
let scratch = null
let ollamaChild = null
let keepScratch = false

const fail = (message) => {
  console.error(`readme-screenshots: step "${step}" failed: ${message}`)
  cleanup()
  process.exit(1)
}

function cleanup() {
  if (ollamaChild !== null) {
    ollamaChild.kill()
    ollamaChild = null
  }
  if (pid !== null) {
    const own = pid
    pid = null
    // Wait (synchronously, at most 20 s) until it has exited: the next run must not meet it on the same port.
    // The app asks before it quits while a session waits or works, so the signal is repeated every 2 s.
    for (let i = 0; i < 80; i++) {
      if (i % 8 === 0) {
        try {
          process.kill(own)
        } catch {
          break
        }
      }
      try {
        process.kill(own, 0)
      } catch {
        break
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
    }
  }
  if (scratch !== null && !keepScratch) {
    rmSync(scratch, { recursive: true, force: true })
    scratch = null
  }
}

// --- start the test copy through smoke.sh (it hides the window and keeps only its own pid) ---

/** Never drive a copy that is already there: when the debugging port answers, something else owns it. */
async function refuseBusyPort() {
  step = 'check the debugging port'
  const answered = await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(1500) }).then(
    () => true,
    () => false
  )
  if (answered) fail(`port ${port} already answers on 127.0.0.1; it is not this script's copy, so nothing was started (use --port <n>)`)
}

async function startCopy() {
  await refuseBusyPort()
  step = 'start the test copy'
  scratch = mkdtempSync(join(tmpdir(), 'dozer-readme-'))
  const home = join(scratch, 'home')
  mkdirSync(home)
  const out = await new Promise((res, rej) => {
    const child = spawn('/bin/zsh', [join(ROOT, 'scripts', 'smoke.sh'), String(port)], {
      cwd: ROOT,
      env: { ...process.env, DOZER_HOME: home, SMOKE_KEEP: '1', DOZER_FAKE_SDK: '1', DOZER_FAKE_LOGIN: '1' },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let text = ''
    child.stdout.on('data', (d) => (text += d))
    child.stderr.on('data', (d) => (text += d))
    child.on('close', (code) => (code === 0 ? res(text) : rej(new Error(`smoke.sh exited ${code}: ${text.slice(-400)}`))))
  }).catch((e) => {
    // The pid of a copy smoke.sh may have launched is unknown: keep the scratch folder (it could be in use) and say where it is.
    keepScratch = true
    return fail(`${e.message}; scratch folder kept: ${scratch}`)
  })
  const m = /app left running, pid (\d+)/.exec(out)
  if (m === null) {
    keepScratch = true
    fail(`smoke.sh did not report a pid: ${out.slice(-300)}; scratch folder kept: ${scratch}`)
  }
  pid = Number(m[1])
  return home
}

// --- CDP over the main window's page target ---

async function connect() {
  step = 'connect to the main window'
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const page = targets.find((t) => t.type === 'page')
  if (page === undefined) fail('no page target')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  let id = 0
  const waiting = new Map()
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data)
    const w = waiting.get(msg.id)
    if (w !== undefined) {
      waiting.delete(msg.id)
      msg.error ? w.rej(new Error(msg.error.message)) : w.res(msg.result)
    }
  }
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const mid = ++id
      waiting.set(mid, { res, rej })
      ws.send(JSON.stringify({ id: mid, method, params }))
    })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description ?? ''}`.trim())
    return r.result.value
  }
  return { send, evaluate, close: () => ws.close() }
}

/** Width, height and the share of sampled pixels that differ from the first pixel (decoded inside the page). */
async function describePng(cdp, base64) {
  return cdp.evaluate(`(async () => {
    const img = new Image()
    img.src = 'data:image/png;base64,${base64}'
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.naturalWidth
    c.height = img.naturalHeight
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0)
    const d = g.getImageData(0, 0, c.width, c.height).data
    const first = [d[0], d[1], d[2]]
    let samples = 0
    let differ = 0
    for (let y = 0; y < c.height; y += 8) {
      for (let x = 0; x < c.width; x += 8) {
        const o = (y * c.width + x) * 4
        samples++
        if (Math.abs(d[o] - first[0]) + Math.abs(d[o + 1] - first[1]) + Math.abs(d[o + 2] - first[2]) > 12) differ++
      }
    }
    return { width: c.width, height: c.height, differing: differ / samples }
  })()`)
}

async function capture(cdp, clip) {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip } : {}) })
  return shot.data
}

async function runProbe() {
  await startCopy()
  const cdp = await connect()
  step = 'capture the hidden window'
  await sleep(1500)
  const data = await capture(cdp).catch((e) => fail(e.message))
  const info = await describePng(cdp, data)
  const out = join(tmpdir(), `dozer-readme-probe-${process.pid}.png`)
  writeFileSync(out, Buffer.from(data, 'base64'))
  const visible = await cdp.evaluate("JSON.stringify({ hidden: document.hidden, text: document.body.innerText.slice(0, 80) })")
  console.log(`probe: ${info.width} x ${info.height}, ${(info.differing * 100).toFixed(1)} % of sampled pixels differ from the first, page ${visible}`)
  const pass = info.differing > 0.05
  console.log(`probe: ${pass ? 'PASS' : 'FAIL'} (${statSync(out).size} bytes, ${out})`)
  cdp.close()
  cleanup()
  process.exit(pass ? 0 : 1)
}

// --- the three pictures ---

const WIDTH = 1440
const HEIGHT = 900
const ACCOUNTS_HEIGHT = 410
const MAX_BYTES = 600 * 1024
const HIDE = "document.head.insertAdjacentHTML('beforeend','<style>.test-copy-banner{display:none}.fake-sdk-row{display:none}</style>')"

async function waitFor(cdp, what, expression, ms = 20000) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (await cdp.evaluate(expression).catch(() => false)) return
    await sleep(250)
  }
  fail(`timed out waiting for ${what}`)
}

/** A fake Ollama on 127.0.0.1 (the repo's own scripts/fake-ollama.mjs): the Local model account is created against it, never against a real server. */
async function startFakeOllama(ollamaPort) {
  step = 'start the fake Ollama'
  const child = spawn(process.execPath, [join(ROOT, 'scripts', 'fake-ollama.mjs'), '--port', String(ollamaPort), '--model', 'test-tools:1b:tools'], { stdio: ['ignore', 'pipe', 'pipe'] })
  await new Promise((res, rej) => {
    child.stdout.on('data', (d) => /fake ollama on/.test(String(d)) && res())
    child.on('close', (code) => rej(new Error(`fake-ollama exited ${code}`)))
  }).catch((e) => fail(e.message))
  ollamaChild = child
  return child
}

async function shoot(cdp, name, clip) {
  step = `capture ${name}`
  await cdp.evaluate(HIDE)
  await sleep(700)
  const data = await capture(cdp, clip)
  const file = join(IMAGES, name)
  writeFileSync(file, Buffer.from(data, 'base64'))
  if (statSync(file).size > MAX_BYTES) {
    await new Promise((res, rej) => spawn('sips', ['-Z', '1600', file], { stdio: 'ignore' }).on('close', (c) => (c === 0 ? res() : rej(new Error('sips failed')))))
  }
  const info = await describePng(cdp, readFileSync(file).toString('base64'))
  if (info.differing < 0.05) fail(`${name} is blank`)
  console.log(`${file} (${info.width} x ${info.height}, ${statSync(file).size} bytes)`)
}

const clickText = (selector, text) =>
  `(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.innerText.includes(${JSON.stringify(text)})); if (!el) return false; el.click(); return true })()`

async function runShots() {
  mkdirSync(IMAGES, { recursive: true })
  await startFakeOllama(port + 1)
  try {
    const home = await startCopy()
    const cdp = await connect()
    step = 'size the window'
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: 1, mobile: false })
    const demo = join(home, '..', 'Demo')
    mkdirSync(demo)

    step = 'create the accounts, the profile and the space'
    await cdp.evaluate('window.dozer.settings.update({ seasonalDecorations: false }).then(() => true)')
    const work = await cdp.evaluate('window.dozer.accounts.create({ label: "Test-Work" }).then((a) => a.id)')
    const local = await cdp.evaluate(`window.dozer.accounts.createLocal({ baseUrl: "http://127.0.0.1:${port + 1}", token: "ollama", contextWindow: 65536, models: ["test-tools:1b"] }).then((l) => l[0].id)`)
    await cdp.evaluate(`window.dozer.accounts.update(${JSON.stringify(local)}, { label: "Test-Local" }).then(() => true)`)
    const profile = await cdp.evaluate(`window.dozer.profiles.create({ name: "Test-Demo", color: "#4f8cff", icon: "D", accountId: ${JSON.stringify(work)} }).then((p) => p.id)`)

    step = 'start the three sessions'
    const ids = await cdp.evaluate(`(async () => {
      const out = {}
      for (const [title, text] of [["Plan the release", "Draft a release checklist for version 2.0"], ["Fix the login test", "permission"], ["Tidy the docs", "permission"]]) {
        const s = await window.dozer.sessions.start({ profileId: ${JSON.stringify(profile)}, projectPath: ${JSON.stringify(demo)}, firstMessage: text })
        await window.dozer.sessions.rename(s.id, title)
        out[title] = s.id
      }
      return out
    })()`)
    await waitFor(
      cdp,
      'two waiting sessions and a finished one',
      `window.dozer.sessions.list().then((l) => l.filter((s) => s.status === 'waiting').length === 2 && l.every((s) => s.status !== 'working'))`
    )
    await cdp.evaluate(`window.dozer.sessions.markRead(${JSON.stringify(ids['Plan the release'])}).then(() => true)`)
    // The sidebar read the profiles and accounts before they existed: a reload shows the real state (main keeps it).
    step = 'reload the window'
    await cdp.evaluate('setTimeout(() => location.reload(), 50), true')
    await sleep(1500)
    await waitFor(cdp, 'the sidebar', `document.querySelectorAll('.nm-row').length >= 2`)

    step = 'open the chat'
    await cdp.evaluate(clickText('.sp-session', 'Plan the release'))
    await waitFor(cdp, 'the chat', `document.querySelector('.detail').innerText.includes('Draft a release checklist')`)
    await shoot(cdp, 'chat.png')

    step = 'open the Needs me queue'
    await cdp.evaluate(clickText('.nm-row', 'Fix the login test'))
    await waitFor(cdp, 'the permission card', `document.querySelector('.detail').innerText.toLowerCase().includes('bash')`)
    await shoot(cdp, 'needs-me.png')

    step = 'open Settings'
    await cdp.evaluate(clickText('.footer-row', 'Settings'))
    await waitFor(cdp, 'the accounts list', `document.querySelector('.detail').innerText.includes('Test-Local')`)
    // Only the top of Settings (the profiles and the accounts), without the sidebar and the scrollbar: the picture is cut off above the theme cards, which carry a name that is not for the README.
    await shoot(cdp, 'accounts.png', { x: 260, y: 0, width: 1160, height: ACCOUNTS_HEIGHT, scale: 1 })

    cdp.close()
  } finally {
    cleanup()
  }
}

if (probe) await runProbe()
else {
  try {
    await runShots()
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error))
  }
  process.exit(0)
}
