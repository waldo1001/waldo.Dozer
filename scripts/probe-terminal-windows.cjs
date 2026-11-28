// Slice 116, B8: probes PowerShell (pwsh when on PATH, else 5.1) through node-pty (ConPTY on Windows) with the REAL init text of
// src/main/terminal/powershellInit.ts, with -HistorySaveStyle SaveNothing so the typed commands never reach your own history file.
// Run on Windows: ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/probe-terminal-windows.cjs   (PROBE_ALLOW_POSIX=1 runs it on a Mac with pwsh).
// Prints one JSON line per fact: markers, status 3 after a native exit 3, credential scrubbed, bracketed paste, UTF-8, versions.
// Touches nothing but a child shell in a scratch cwd; the credential is a fake set inside that shell.
const { existsSync, mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, delimiter } = require('node:path')

const windows = process.platform === 'win32'
if (!windows && !process.env.PROBE_ALLOW_POSIX) {
  console.log('probe-terminal-windows: Windows only, nothing to do')
  process.exit(0)
}
const pty = require('node-pty')
const exe = windows ? 'pwsh.exe' : 'pwsh'
const found = (process.env.PATH || process.env.Path || '').split(delimiter).map((dir) => join(dir, exe)).find((candidate) => existsSync(candidate))
const shell = found || join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

// The real init text, bundled on the fly with the rolldown that vite already brings.
async function realInit() {
  // rolldown is vite's bundler (vite 8.3.6, pinned by the lockfile), not a declared dependency: a vite bump may need this line revisited.
  const { rolldown } = require('rolldown')
  const bundle = await rolldown({ input: join(__dirname, '..', 'src', 'main', 'terminal', 'powershellInit.ts') })
  const code = (await bundle.generate({ format: 'cjs' })).output[0].code
  const mod = { exports: {} }
  new Function('module', 'exports', 'require', code)(mod, mod.exports, require)
  return mod.exports
}

async function main() {
  const real = await realInit()
  const encoded = real.encodePowershellCommand(real.powershellInitScript({ noHistory: true }))
  const env = { ...process.env, CLAUNES_CONFIG_DIR: join(tmpdir(), 'claunes-probe-acct') }
  const p = pty.spawn(shell, ['-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand', encoded], {
    name: 'xterm-256color', cols: 100, rows: 30, cwd: mkdtempSync(join(tmpdir(), 'claunes-probe-')), env, ...(windows ? { useConptyDll: true } : {})
  })
  let out = ''
  p.onData((x) => {
    out += x
    if (x.includes('\x1b[6n')) p.write('\x1b[1;1R') // PSReadLine's cursor query
  })
  const steps = [
    "$env:ANTHROPIC_API_KEY = 'leak'",
    '"API=[$env:ANTHROPIC_API_KEY]"',
    windows ? 'cmd /c exit 3' : "sh -c 'exit 3'",
    '"PSV=$($PSVersionTable.PSVersion) RL=$((Get-Module PSReadLine).Version)"',
    '(Get-PSReadLineOption).HistorySaveStyle',
    '"hé ──"',
    'exit'
  ]
  let i = 0
  const timer = setInterval(() => { if (i < steps.length) p.write(steps[i++] + '\r') }, 1500)
  p.onExit(() => {
    clearInterval(timer)
    const fact = (name, value) => console.log(JSON.stringify({ fact: name, value }))
    fact('shell', shell)
    fact('promptMarkers', out.split('\x1b]6973;claunes-prompt\x07').length - 1)
    fact('statuses', [...out.matchAll(/claunes-status;(\d+)\x07/g)].map((m) => m[1]))
    fact('credentialScrubbed', out.includes('API=[]') && !out.includes('API=[leak]'))
    fact('bracketedPasteOn', out.includes('\x1b[?2004h'))
    fact('historySaveNothing', out.includes('SaveNothing'))
    fact('utf8', out.includes('hé ──'))
    fact('versions', out.match(/PSV=\d[^\r\n]*RL=[\d.]*/g))
    process.exit(0)
  })
  setTimeout(() => { try { p.kill() } catch { /* gone */ } }, 20000)
}
main().catch((e) => {
  console.log(JSON.stringify({ fact: 'error', value: String(e) }))
  process.exit(1)
})
