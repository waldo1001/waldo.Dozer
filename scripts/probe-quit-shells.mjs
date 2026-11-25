// Slice 106, probe B1: does a quit with live node-pty shells abort (SIGABRT in pty.node), and does waiting for them fix it?
// Usage: node_modules/.bin/electron scripts/probe-quit-shells.mjs --user-data-dir=<scratch> --mode=nowait|wait
// Everything happens in the scratch folder (scratch HOME for the shells). It never touches ~/.claude, an account or the running app.
//   nowait: at will-quit SIGHUP all 8 shells, nothing else (today's behaviour of endShellsOnQuit).
//   wait:   at the first will-quit preventDefault(), SIGHUP all, await every exit (2000 ms, SIGKILL, 2000 ms), then app.quit();
//           prints `Q2 before-quit=<n> will-quit=<n> exits=<n> ms=<n>` at the second will-quit.
import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const argOf = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
const scratch = argOf('user-data-dir')
if (!scratch) {
  console.error('Refused: pass --user-data-dir=<scratch folder>')
  process.exit(2)
}
const mode = argOf('mode')
if (mode !== 'nowait' && mode !== 'wait') {
  console.error('Refused: pass --mode=nowait|wait')
  process.exit(2)
}

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pty = require(join(root, 'node_modules', 'node-pty'))
const home = join(scratch, 'home')
mkdirSync(home, { recursive: true })

const SHELLS = 8
const WAIT_MS = 2000
const shells = []
let beforeQuit = 0
let willQuit = 0
let exits = 0
let started = 0

app.on('before-quit', () => {
  beforeQuit++
})

const hup = (shell) => {
  try {
    shell.pty.kill('SIGHUP')
  } catch {
    // already gone
  }
}

app.on('will-quit', (event) => {
  willQuit++
  if (mode === 'nowait') {
    for (const shell of shells) if (!shell.exited) hup(shell)
    return
  }
  if (willQuit === 1) {
    event.preventDefault()
    started = Date.now()
    const live = shells.filter((s) => !s.exited)
    for (const shell of live) hup(shell)
    const timers = []
    const finish = () => {
      for (const t of timers) clearTimeout(t)
      app.quit()
    }
    const check = () => {
      if (shells.every((s) => s.exited)) finish()
    }
    shells.forEach((s) => (s.onDone = check))
    timers.push(
      setTimeout(() => {
        for (const shell of shells) if (!shell.exited) shell.pty.kill('SIGKILL')
        timers.push(setTimeout(finish, WAIT_MS))
      }, WAIT_MS)
    )
    check()
    return
  }
  console.log(`Q2 before-quit=${beforeQuit} will-quit=${willQuit} exits=${exits} ms=${Date.now() - started}`)
})

app.whenReady().then(() => {
  for (let i = 0; i < SHELLS; i++) {
    const p = pty.spawn('/bin/zsh', ['-f'], { name: 'xterm-256color', cols: 80, rows: 24, cwd: scratch, env: { HOME: home, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TERM: 'xterm-256color' } })
    const shell = { pty: p, exited: false, onDone: undefined }
    p.onExit(() => {
      shell.exited = true
      exits++
      shell.onDone?.()
    })
    shells.push(shell)
  }
  setTimeout(() => app.quit(), 500)
})
