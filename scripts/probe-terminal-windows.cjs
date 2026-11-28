// Slice 116, B8: probes PowerShell (pwsh when on PATH, else 5.1) through node-pty's ConPTY on Windows. Windows only.
// Run: ELECTRON_RUN_AS_NODE=1 node_modules/.bin/electron scripts/probe-terminal-windows.cjs   (or plain `node` when node-pty matches it)
// Checks: the status and prompt markers pass through ConPTY; `cmd /c exit 3` gives status 3; an -EncodedCommand init runs; PSReadLine version;
// bracketed paste on or off; UTF-8 output. Prints one JSON line per fact. Touches nothing but a child shell in a scratch cwd.
const { existsSync, mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, delimiter } = require('node:path')

if (process.platform !== 'win32') {
  console.log('probe-terminal-windows: Windows only, nothing to do')
  process.exit(0)
}
const pty = require('node-pty')
const dirs = (process.env.PATH || process.env.Path || '').split(delimiter)
const pwsh = dirs.map((d) => join(d, 'pwsh.exe')).find((p) => d(p))
function d(p) { return existsSync(p) }
const shell = pwsh || join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

const E = '$([char]27)'
const init = [
  '[Console]::InputEncoding = [Console]::OutputEncoding = $global:OutputEncoding = New-Object System.Text.UTF8Encoding $false',
  'function global:prompt { $ok = $?; $rc = if ($ok) { 0 } elseif ($global:LASTEXITCODE) { $global:LASTEXITCODE } else { 1 }',
  `  "${E}]6973;claunes-status;$rc$([char]7)${E}]6973;claunes-prompt$([char]7)" + "PS> " }`
].join('\n')
const encoded = Buffer.from(init, 'utf16le').toString('base64')

const p = pty.spawn(shell, ['-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand', encoded], {
  name: 'xterm-256color', cols: 100, rows: 30, cwd: mkdtempSync(join(tmpdir(), 'claunes-probe-')), env: process.env, useConptyDll: true
})
let out = ''
p.onData((x) => { out += x })
const steps = [
  'cmd /c exit 3',
  '$PSVersionTable.PSVersion.ToString()',
  '(Get-Module PSReadLine).Version.ToString()',
  '"hé ──"',
  'exit'
]
let i = 0
const timer = setInterval(() => { if (i < steps.length) p.write(steps[i++] + '\r') }, 1500)
p.onExit(() => {
  clearInterval(timer)
  const fact = (name, value) => console.log(JSON.stringify({ fact: name, value }))
  fact('shell', shell)
  fact('statusMarkerSeen', out.includes('\x1b]6973;claunes-status;'))
  fact('promptMarkerSeen', out.includes('\x1b]6973;claunes-prompt\x07'))
  fact('statusAfterCmdExit3', /claunes-status;3\x07/.test(out))
  fact('bracketedPasteOn', out.includes('\x1b[?2004h'))
  fact('utf8', out.includes('hé ──'))
  fact('versions', out.match(/\n(\d+\.\d+\.\d+(\.\d+)?)\r/g))
  process.exit(0)
})
setTimeout(() => { try { p.kill() } catch {} }, 15000)
