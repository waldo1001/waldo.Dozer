import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PROMPT_MARKER } from '../src/main/terminal/output'
import { realSpawnPty } from '../src/main/terminal/ptyHost'
import { shellArgs } from '../src/main/terminal/shellEnv'

// Slice 116 (B3, B8): the REAL init text in a real PowerShell 7 on a pty, with a scratch HOME whose profile tries to leak a credential.
// No claude runs; the real HOME and ~/.claude are never touched. Skipped without pwsh; Windows is checked by probe-terminal-windows.cjs.
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
function findPwsh(): string | undefined {
  try {
    return execFileSync('which', ['pwsh'], { encoding: 'utf8' }).trim() || undefined
  } catch {
    return undefined
  }
}
// Interactive pwsh needs about 5 s to its first prompt on a quiet Mac and more under load (slice 123): the first prompt gets its own long wait
const FIRST_PROMPT_MS = 45_000
const STEP_MS = 20_000
// The prompt marker comes before PSReadLine reads input: a step typed in between is echoed by the tty and its Enter is lost (hosted x64,
// slice 203). So each step waits for PSReadLine's ESC[6n after the marker, then for SETTLE_MS (250 ms) of silence.
const SETTLE_MS = 250
const SETTLE_MAX_MS = 5_000
const pwsh = process.platform === 'win32' ? undefined : findPwsh()

/** A pwsh with the init, a scratch HOME holding `profile`; runs each step after the previous prompt and returns the whole output. */
async function session(profile: string, steps: string[], noHistory = false): Promise<{ out: string; markers: number; statuses: string[] }> {
  const home = mkdtempSync(join(tmpdir(), 'dozer-ps-'))
  const profileFile = join(home, '.config', 'powershell', 'profile.ps1')
  mkdirSync(dirname(profileFile), { recursive: true })
  writeFileSync(profileFile, profile)
  const env: Record<string, string> = {
    HOME: home,
    PATH: `${dirname(pwsh!)}:/usr/bin:/bin`,
    TERM: 'xterm-256color',
    LANG: 'en_US.UTF-8',
    DOZER_CONFIG_DIR: '/acct/a1',
    CLAUDE_CONFIG_DIR: '/acct/a1'
  }
  const pty = realSpawnPty(pwsh!, shellArgs('pwsh', '/unused', { noHistory }), { name: 'xterm-256color', cols: 200, rows: 40, cwd: home, env })
  let out = ''
  let lastData = Date.now()
  const count = (): number => out.split(PROMPT_MARKER).length - 1
  pty.onData((d) => {
    out += d
    lastData = Date.now()
    if (d.includes('\x1b[6n')) pty.write('\x1b[1;1R') // PSReadLine's cursor query
  })
  const waitFor = async (n: number, ms: number): Promise<void> => {
    for (const end = Date.now() + ms; count() < n && Date.now() < end; ) await sleep(50)
  }
  // PSReadLine's ESC[6n after the LAST prompt marker: it has started to read input (one before the marker, in the same chunk, does not count)
  const ready = async (ms: number): Promise<boolean> => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) {
      const at = out.lastIndexOf(PROMPT_MARKER)
      if (at !== -1 && out.indexOf('\x1b[6n', at + PROMPT_MARKER.length) !== -1) return true
    }
    return false
  }
  const settle = async (): Promise<void> => {
    for (const end = Date.now() + SETTLE_MAX_MS; Date.now() - lastData < SETTLE_MS && Date.now() < end; ) await sleep(25)
  }
  await waitFor(1, FIRST_PROMPT_MS)
  if (count() < 1) {
    try {
      pty.kill('SIGKILL')
    } catch {
      // gone
    }
    throw new Error('pwsh gave no first prompt in 45 s')
  }
  let n = 1
  for (const step of steps) {
    if (!(await ready(STEP_MS))) {
      try {
        pty.kill('SIGKILL')
      } catch {
        // gone
      }
      throw new Error(`pwsh was not ready after prompt ${count()} in 20 s`)
    }
    await settle()
    pty.write(step + '\r')
    await waitFor(++n, STEP_MS)
  }
  pty.write('exit\r')
  await sleep(300)
  try {
    pty.kill('SIGKILL')
  } catch {
    // gone
  }
  return { out, markers: count(), statuses: [...out.matchAll(/dozer-status;(\d+)\x07/g)].map((m) => m[1]!) }
}

describe.skipIf(pwsh === undefined)('the real PowerShell init (slice 116, B3, B8)', () => {
  it('a Set-StrictMode -Version Latest profile cannot keep a credential or drop the prompt marker', async () => {
    const r = await session('Set-StrictMode -Version Latest\n', ["$env:ANTHROPIC_API_KEY = 'leak'; Get-Item /nope", '"API=[$env:ANTHROPIC_API_KEY]"'])
    expect(r.out).toContain('API=[]')
    expect(r.out).not.toContain('API=[leak]')
    expect(r.markers).toBeGreaterThanOrEqual(3) // first prompt and one per command
  }, 120_000)

  it('undoes profile credentials and prefixes, keeps the account, reports a native status, survives a throwing profile', async () => {
    const profile = [
      "$env:ANTHROPIC_API_KEY = 'leak'",
      "$env:CLAUDE_CODE_X = '1'",
      "$env:claudecode = '1'",
      "$env:CLAUDE_CONFIG_DIR = '/evil'",
      "throw 'profile boom'"
    ].join('\n')
    const r = await session(profile, [
      '"A=[$env:ANTHROPIC_API_KEY] B=[$env:CLAUDE_CODE_X] C=[$env:claudecode] D=[$env:CLAUDE_CONFIG_DIR]"',
      'pwsh -NoProfile -Command exit 3',
      'Set-Variable -Name DozerConfigDir -Value x -Scope Global -ErrorAction SilentlyContinue; "K=[$global:DozerConfigDir]"',
      '"é──"'
    ])
    expect(r.out).toContain('A=[] B=[] C=[] D=[/acct/a1]')
    expect(r.out).toContain('profile boom')
    expect(r.out).toContain('K=[/acct/a1]')
    expect(r.out).toContain('é──')
    expect(r.statuses).toContain('3')
    expect(r.out).not.toContain('\x1b[?2004h') // no bracketed paste: a multi-line Run is typed line by line
    expect(r.markers).toBeGreaterThanOrEqual(5)
  }, 120_000)

  it('a user prompt that throws still prints the markers, and the scrub holds', async () => {
    const r = await session('Set-StrictMode -Version Latest\nfunction global:prompt { $undefinedVar + "> " }\n', [
      "$env:ANTHROPIC_API_KEY = 'leak'",
      '"API=[$env:ANTHROPIC_API_KEY]"'
    ])
    expect(r.markers).toBeGreaterThanOrEqual(3)
    expect(r.out).toContain('API=[]')
    expect(r.out).not.toContain('API=[leak]')
  }, 120_000)

  it('the test-copy init saves no history', async () => {
    const r = await session('', ['(Get-PSReadLineOption).HistorySaveStyle'], true)
    expect(r.out).toContain('SaveNothing')
  }, 120_000)
})
