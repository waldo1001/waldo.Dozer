// Slice 24a probes PT-1, PT-2, PT-3, PT-4 and PT-7 (docs/slices/24-terminal.md). Results go to docs/SDK-FACTS.md, "Terminal (slice 24a)".
// Run: ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/probe-terminal.mjs
// Everything happens in temp dirs (temp HOME with fixture rc files, temp cwd). It never reads ~/.claude and starts no `claude`.
// PT-5 (codesign of the packaged helper) and PT-6 (xterm in the window) are run on the built test copy, see the spec.
import { spawn as spawnChild } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pty = require('node-pty')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const out = (id, data) => console.log(`${id} ${JSON.stringify(data)}`)

const scratch = mkdtempSync(join(tmpdir(), 'claunes-probe-terminal-'))
const home = join(scratch, 'home')
const cwd = join(scratch, 'cwd')
mkdirSync(home)
mkdirSync(cwd)
const baseEnv = { HOME: home, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8', TERM: 'xterm-256color' }

function collect(term) {
  const state = { data: '' }
  term.onData((d) => (state.data += d))
  return state
}
async function until(state, test, ms = 8000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (test(state.data)) return true
    await sleep(25)
  }
  return false
}

// PT-1: loads under Electron's Node; where the native files are; the execute bit of spawn-helper.
{
  const pkgDir = join(root, 'node_modules', 'node-pty')
  const dirs = ['build/Release', ...(existsSync(join(pkgDir, 'prebuilds')) ? readdirSync(join(pkgDir, 'prebuilds')).map((d) => `prebuilds/${d}`) : [])]
  const helpers = {}
  for (const d of dirs) {
    const helper = join(pkgDir, d, 'spawn-helper')
    if (existsSync(helper)) helpers[d] = (statSync(helper).mode & 0o777).toString(8)
  }
  out('PT-1', { loaded: Object.keys(pty), electron: process.versions.electron, modules: process.versions.modules, helperModes: helpers, builtFromSource: existsSync(join(pkgDir, 'build/Release/pty.node')) })
}

// PT-2: the env node-pty hands to the child.
{
  const t = pty.spawn('/usr/bin/env', [], { name: 'xterm-256color', cols: 80, rows: 24, cwd, env: { ONLY_THIS: 'x' } })
  const s = collect(t)
  await new Promise((r) => t.onExit(r))
  const names = s.data.split(/\r?\n/).map((l) => l.split('=')[0]).filter(Boolean).sort()
  out('PT-2', names)
}

// PT-3 and PT-7 (zsh): pty.process names and bracketed paste.
writeFileSync(join(home, '.zshrc'), '')
{
  const t = pty.spawn('/bin/zsh', ['-l'], { name: 'xterm-256color', cols: 80, rows: 24, cwd, env: baseEnv })
  const s = collect(t)
  await until(s, (d) => d.includes('\x1b[?2004h'))
  await sleep(200)
  const idle = t.process
  const bracketedBeforePrompt = s.data.includes('\x1b[?2004h')
  t.write('sleep 2\r')
  await sleep(600)
  const running = t.process
  await sleep(2500)
  const afterIdle = t.process
  // PT-7: a bracketed multi-line paste where line 1 is `read x`: line 2 must not be fed to `read`.
  s.data = ''
  t.write('\x1b[200~read x\recho "got=$x"\x1b[201~\r')
  await sleep(800)
  t.write('typed\r')
  await sleep(800)
  out('PT-3 zsh', { idle, running, afterIdle })
  out('PT-7 zsh', { bracketedBeforePrompt, pasteOutput: s.data.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '') })
  t.kill('SIGHUP')
  await sleep(300)
}

// PT-3 and PT-7 (bash 3.2): pty.process, no ?2004h, PROMPT_COMMAND marker.
{
  const rc = join(scratch, 'bashrc')
  writeFileSync(rc, 'PROMPT_COMMAND=\'printf "\\033]6973;claunes-prompt\\007"\'\n')
  const t = pty.spawn('/bin/bash', ['--rcfile', rc, '-i'], { name: 'xterm-256color', cols: 80, rows: 24, cwd, env: baseEnv })
  const s = collect(t)
  await until(s, (d) => d.includes('claunes-prompt'))
  await sleep(200)
  const idle = t.process
  const markerSeen = s.data.includes('\x1b]6973;claunes-prompt\x07')
  const bracketed = s.data.includes('\x1b[?2004h')
  t.write('sleep 2\r')
  await sleep(600)
  const running = t.process
  out('PT-3 bash', { idle, running })
  out('PT-7 bash', { markerSeen, bracketed })
  t.kill('SIGHUP')
  await sleep(300)
}

// PT-4: a parent that owns a pty is SIGKILLed: are the shell and its foreground `sleep` gone within 2 s?
{
  const child = spawnChild(
    process.execPath,
    [
      '-e',
      `const pty=require(${JSON.stringify(join(root, 'node_modules', 'node-pty'))});` +
        `const t=pty.spawn('/bin/zsh',['-l'],{name:'xterm-256color',cols:80,rows:24,cwd:${JSON.stringify(cwd)},env:${JSON.stringify(baseEnv)}});` +
        `t.onData(()=>{});setTimeout(()=>{t.write('sleep 100\\r');setTimeout(()=>console.log('PIDS '+t.pid),500)},1500);setInterval(()=>{},1000)`
    ],
    { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'pipe', 'inherit'] }
  )
  const shellPid = await new Promise((resolve) => child.stdout.on('data', (d) => /PIDS (\d+)/.test(String(d)) && resolve(Number(/PIDS (\d+)/.exec(String(d))[1]))))
  const alive = (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  // The foreground child of the shell: its pid is the shell's child; ask `pgrep -P` (only the number is used, never printed).
  const sleepPid = await new Promise((resolve) => {
    const p = spawnChild('/usr/bin/pgrep', ['-P', String(shellPid)])
    let buf = ''
    p.stdout.on('data', (d) => (buf += d))
    p.on('close', () => resolve(Number(buf.trim().split('\n')[0]) || 0))
  })
  const before = { shell: alive(shellPid), sleep: sleepPid ? alive(sleepPid) : null }
  child.kill('SIGKILL')
  await sleep(2000)
  out('PT-4', { before, afterKill2s: { shell: alive(shellPid), sleep: sleepPid ? alive(sleepPid) : null } })
  for (const pid of [sleepPid, shellPid]) if (pid && alive(pid)) process.kill(pid, 'SIGKILL') // clean up only what this probe started
}

console.log('done')
process.exit(0)
