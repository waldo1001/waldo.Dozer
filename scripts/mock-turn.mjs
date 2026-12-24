#!/usr/bin/env node
// Slice 225 (decision 2604): one real turn of a packaged TEST COPY through the real SDK and its bundled CLI, on a Local model account whose
// address is scripts/mock-local-model.mjs on 127.0.0.1. No login, no secret, no network beyond 127.0.0.1.
//
//   node scripts/mock-turn.mjs --app <path to Dozer.app> [--port <debug port>]      exit 0 pass, 1 a step failed, 2 bad arguments
//
// Everything lives in one scratch folder: DOZER_HOME, HOME, the project folder, and a shell that puts a stub `security` first on the
// PATH the app takes for its sessions, so the CLI never reaches the real keychain (decision 114). The copy is launched and restarted only
// through scripts/smoke.sh, and only the pid it printed is ever stopped.
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resultLine, STEPS, stepLine } from './lib/mockTurn.mjs'

const STEP_MS = 60_000
const here = dirname(fileURLToPath(import.meta.url))

const usage = () => {
  console.error('usage: node scripts/mock-turn.mjs --app <path to Dozer.app> [--port <debug port>]')
  process.exit(2)
}
const args = process.argv.slice(2)
let app
let port = 9340
for (let i = 0; i < args.length; i += 2) {
  if (args[i] === '--app' && args[i + 1]) app = resolve(args[i + 1])
  else if (args[i] === '--port' && args[i + 1]) port = Number(args[i + 1])
  else usage()
}
if (!app || !existsSync(join(app, 'Contents/MacOS/Dozer')) || !Number.isInteger(port) || port < 1 || port > 65535) usage()

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'mock-turn-')))
const project = join(scratch, 'Test-project')
const stubs = join(scratch, 'stubs')
const shell = join(scratch, 'shell')
for (const dir of ['home', 'stubs', 'Test-project']) mkdirSync(join(scratch, dir))
writeFileSync(join(stubs, 'security'), '#!/bin/sh\nexit 44\n')
writeFileSync(shell, `#!/bin/sh\nprintf '%s' '${stubs}:/usr/bin:/bin:/usr/sbin:/sbin'\n`)
for (const file of [join(stubs, 'security'), shell]) chmodSync(file, 0o755)

let mock
let mockUrl = ''
let appPid
let page

async function startMock() {
  mock = spawn(process.execPath, [join(here, 'mock-local-model.mjs'), '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] })
  mockUrl = await new Promise((done, fail) => {
    let out = ''
    mock.stdout.on('data', (chunk) => {
      out += chunk
      const found = /mock local model on (http:\/\/127\.0\.0\.1:\d+)/.exec(out)
      if (found) done(found[1])
    })
    mock.on('exit', (code) => fail(new Error(`the mock exited with ${code}`)))
  })
}
const mockState = async () => (await fetch(`${mockUrl}/__state`)).json()

/** smoke.sh with a minimal environment: nothing of the caller's session (tokens, config dirs, fakes) reaches the copy. */
async function launch(restartPid) {
  const env = {
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
    HOME: join(scratch, 'home'),
    USER: userInfo().username,
    SHELL: shell,
    TMPDIR: tmpdir(),
    LANG: 'en_US.UTF-8',
    DOZER_HOME: join(scratch, 'dozer'),
    SMOKE_APP: app,
    SMOKE_KEEP: '1',
    ...(restartPid ? { SMOKE_RESTART: String(restartPid) } : {})
  }
  const child = spawn(join(here, 'smoke.sh'), [String(port)], { env, stdio: ['ignore', 'pipe', 'inherit'] })
  let out = ''
  child.stdout.on('data', (chunk) => (out += chunk))
  const code = await new Promise((done, fail) => {
    child.on('error', fail)
    child.on('close', done)
  })
  const found = /app left running, pid (\d+)/.exec(out)
  if (found) appPid = Number(found[1])
  if (code !== 0 || !found) throw new Error(`smoke.sh exited ${code} without a running app`)
  if (!out.includes('Test copy — not your real app')) throw new Error('the window shows no test copy banner')
  page = await connect()
}

async function connect() {
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
  const target = targets.find((t) => t.type === 'page')
  if (!target) throw new Error('the app has no page target')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((done, fail) => {
    ws.onopen = done
    ws.onerror = () => fail(new Error('the debugging socket did not open'))
  })
  const waiting = new Map()
  let next = 0
  ws.onmessage = (m) => {
    const reply = JSON.parse(m.data)
    waiting.get(reply.id)?.(reply)
    waiting.delete(reply.id)
  }
  const send = (method, params) =>
    new Promise((done) => {
      const id = ++next
      waiting.set(id, done)
      ws.send(JSON.stringify({ id, method, params }))
    })
  // The window is hidden: without this a focus() raises no focus event and the `/` menu never opens.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  const evaluate = async (expression) => {
    const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    const failed = reply.result?.exceptionDetails
    if (failed) throw new Error(failed.exception?.description ?? failed.text)
    return reply.result?.result?.value
  }
  return { evaluate, close: () => ws.close() }
}

/** Polls until `read` answers something truthy; the step's own limit ends it. */
async function until(what, read, ms = STEP_MS) {
  const end = Date.now() + ms
  let last = ''
  while (Date.now() < end) {
    try {
      const value = await read()
      if (value) return value
    } catch (error) {
      last = `: ${error.message}`
    }
    await sleep(250)
  }
  throw new Error(`timed out waiting for ${what}${last}`)
}

const js = (value) => JSON.stringify(value)
const inPage = (expression) => page.evaluate(expression)
const click = (selector) => inPage(`(() => { const el = document.querySelector(${js(selector)}); if (!el || el.disabled) return false; el.click(); return true })()`)
const clickWhenThere = (what, selector) => until(what, () => click(selector))
/** Types into the message field the way React hears it. */
const setMessage = (text) =>
  inPage(`(() => {
    const el = document.querySelector('textarea[aria-label="Message"]')
    if (!el || el.disabled) return false
    el.focus()
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, ${js(text)})
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
async function send(text) {
  await until('the message field', () => setMessage(text))
  await clickWhenThere('the send button', 'button.send-button')
}
const doneReplies = () => inPage(`[...document.querySelectorAll('.assistant')].filter((el) => el.innerText.trim() === 'done').length`)
const turnOver = () => inPage(`!document.querySelector('button.stop-button')`)
const openSession = () => clickWhenThere('the session row in the sidebar', 'button.sp-session:not(.done)')

const steps = {
  async account() {
    await until('window.dozer', () => inPage(`typeof window.dozer === 'object'`))
    const label = await inPage(`(async () => {
      const [account] = await window.dozer.accounts.createLocal({ baseUrl: ${js(mockUrl)}, token: 'ollama', contextWindow: 65536, models: ['mock-tools:1b'] })
      await window.dozer.accounts.update(account.id, { label: 'Test-Mock' })
      const profile = await window.dozer.profiles.create({ name: 'Test-Mock', color: '#888888', icon: 'T', accountId: account.id })
      await window.dozer.sessions.start({ profileId: profile.id, projectPath: ${js(project)}, permissionMode: 'default' })
      return (await window.dozer.accounts.list()).find((a) => a.id === account.id)?.label
    })()`)
    if (label !== 'Test-Mock') throw new Error(`the account is called ${label}`)
    return `Test-Mock on ${mockUrl}`
  },

  async turn() {
    await openSession()
    await send('hello')
    const card = await until('the approval card', () => inPage(`document.querySelector('.permission.pending')?.innerText`))
    if (!card.includes('touch dozer-mock-turn.txt')) throw new Error(`the card does not show the command: ${card}`)
    await until('the Allow once button', () =>
      inPage(`(() => { const button = [...document.querySelectorAll('.permission.pending button')].find((b) => b.innerText.trim() === 'Allow once'); button?.click(); return Boolean(button) })()`)
    )
    await until('the reply done', doneReplies)
    await until('the end of the turn', turnOver)
    const { toolResults } = await mockState()
    if (!toolResults.some((r) => r.includes('dozer-mock-turn'))) throw new Error(`the mock saw no dozer-mock-turn: ${js(toolResults)}`)
    if (!existsSync(join(project, 'dozer-mock-turn.txt'))) throw new Error('the command left no file in the project folder')
    return 'approval card, Allow once, reply done, the mock saw dozer-mock-turn'
  },

  async stop() {
    await send('slow')
    await until('the slow answer', () => inPage(`document.querySelector('.chat-scroll')?.innerText.includes('tick')`))
    await clickWhenThere('the Stop button', 'button.stop-button[aria-label="Stop"]')
    // The mock would stream for a minute, so only Stop can end the turn this soon. A stopped session is `idle` (the state table).
    await until('the end of the turn', turnOver, 20_000)
    await until('the idle badge', () => inPage(`document.querySelector('.sv-title')?.innerText.includes('⚪')`), 20_000)
    return 'the turn ended on Stop, the session shows idle'
  },

  async menu() {
    await until('the message field', () => setMessage('/'))
    const rows = await until('the / menu', () => inPage(`document.querySelectorAll('.slash-menu [role="option"]').length`))
    await setMessage('')
    return `${rows} entries`
  },

  async meter() {
    // One click: a second one would close the panel again.
    if (!(await inPage(`Boolean(document.querySelector('.po-section'))`))) await clickWhenThere('the panel button', '[aria-label*="Show or hide the panel"]')
    await until('the Context section', () => inPage(`Boolean(document.querySelector('.po-section .ctx-head, .po-section .ctx-empty'))`))
    const text = await until('the Context reading', () => inPage(`document.querySelector('.ctx-head')?.innerText`))
    const found = /(\d+)% used\s*([\d.]+[kM]?) \/ ([\d.]+[kM]?)/.exec(text.replace(/\s+/g, ' '))
    // The mock reports 32000 input tokens (plus 34 out): anything else is the CLI's own estimate, not the model's usage.
    if (found?.[2] !== '32.0k') throw new Error(`the Context section does not show the mock's usage (32.0k): ${text}`)
    return `${found[1]}% used, ${found[2]} / ${found[3]}`
  },

  async restart() {
    page.close()
    await launch(appPid)
    await openSession()
    const before = await until('the earlier reply', doneReplies)
    await send('again')
    await until('the mock to see again after hello', async () => (await mockState()).prompts.some((p) => p.includes('hello') && p.includes('again')))
    await until('the reply done', async () => (await doneReplies()) > before)
    return 'resumed: the request holds hello and again'
  }
}

/** Only our own pid: the one smoke.sh printed for our launch. */
async function quit() {
  page?.close()
  if (appPid) {
    const alive = () => {
      try {
        process.kill(appPid, 0)
        return true
      } catch {
        return false
      }
    }
    if (alive()) process.kill(appPid)
    for (let i = 0; i < 40 && alive(); i++) await sleep(250)
  }
  mock?.kill()
}

const results = []
try {
  await startMock()
  await launch()
  for (const name of STEPS) {
    let ok = false
    let detail = 'not run: an earlier step failed'
    if (results.every((r) => r.ok)) {
      try {
        detail = await Promise.race([
          steps[name](),
          sleep(STEP_MS).then(() => Promise.reject(new Error('the step took too long')))
        ])
        ok = true
      } catch (error) {
        detail = error.message
        const seen = await inPage('document.body.innerText').catch(() => '')
        console.error(`window at the failure of ${name}:\n${String(seen).slice(-1500)}`)
      }
    }
    results.push({ name, ok })
    console.log(stepLine(name, ok, detail))
  }
} catch (error) {
  console.error(`mock-turn: ${error.message}`)
} finally {
  await quit()
}
const line = resultLine(results)
console.log(line)
const passed = line.endsWith('pass')
if (passed) rmSync(scratch, { recursive: true, force: true })
else console.error(`scratch folder kept: ${scratch}`)
process.exit(passed ? 0 : 1)
