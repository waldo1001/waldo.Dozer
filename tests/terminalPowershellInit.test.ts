import { describe, expect, it } from 'vitest'
import { powershellInitScript, encodePowershellCommand } from '../src/main/terminal/powershellInit'
import { SCRUBBED_ENV_NAMES } from '../src/main/profiles/env'

const script = powershellInitScript({})
const at = (needle: string): number => {
  const i = script.indexOf(needle)
  expect(i, `missing: ${needle}`).toBeGreaterThanOrEqual(0)
  return i
}

describe('the PowerShell init (slice 116, B3)', () => {
  it('captures CLAUNES_CONFIG_DIR as a constant before the first profile line', () => {
    const first = script.split(/\r?\n/).find((l) => l.trim() !== '' && !l.trim().startsWith('#'))!
    expect(first).toContain('Set-Variable -Name ClaunesConfigDir -Scope Global -Option Constant')
    expect(first).toContain('$env:CLAUNES_CONFIG_DIR')
    expect(at('ClaunesConfigDir')).toBeLessThan(at('$PROFILE'))
  })

  it('dot-sources the four profiles in order, each in try/catch with Write-Warning', () => {
    const names = ['AllUsersAllHosts', 'AllUsersCurrentHost', 'CurrentUserAllHosts', 'CurrentUserCurrentHost']
    const positions = names.map((n) => at(`$PROFILE.${n}`))
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)
    expect(script).toMatch(/Test-Path/)
    expect(script).toMatch(/try \{ \. \$p \} catch \{ Write-Warning "Claunes: profile \$p failed: \$_" \}/)
  })

  it('removes every scrubbed name and loops over the CLAUDECODE and CLAUDE_CODE_ prefixes, never CLAUDE_CONFIG_DIR', () => {
    for (const name of SCRUBBED_ENV_NAMES) expect(script).toContain(name)
    expect(script).toContain("'CLAUDECODE'")
    expect(script).toContain("'CLAUDE_CODE_'")
    expect(script).not.toContain("'CLAUDE_CONFIG_DIR'")
    expect(script).toContain('-ErrorAction SilentlyContinue')
  })

  it('the prompt starts with $ok = $?, then returns status OSC, prompt marker, user prompt', () => {
    const body = script.slice(at('function global:prompt'))
    const statements = body.split(/\r?\n/).slice(1).map((l) => l.trim()).filter((l) => l !== '')
    expect(statements[0]).toBe('$ok = $?')
    const enforce = body.indexOf('_claunes_enforce')
    expect(enforce).toBeGreaterThan(body.indexOf('$rc ='))
    const status = body.indexOf(']6973;claunes-status;')
    const marker = body.indexOf(']6973;claunes-prompt')
    const user = body.indexOf('$up', marker)
    expect(status).toBeGreaterThan(enforce)
    expect(marker).toBeGreaterThan(status)
    expect(user).toBeGreaterThan(marker)
  })

  it('the account goes back even when computing the status throws (strict-mode profiles)', () => {
    const body = script.slice(at('function global:prompt'))
    expect(body).toContain('Test-Path variable:global:LASTEXITCODE')
    expect(body).toMatch(/\} catch \{ \$rc = 1 \} finally \{ _claunes_enforce \}/)
  })

  it('a throwing user prompt still gets the markers out (the user prompt runs in try/catch before them)', () => {
    const body = script.slice(at('function global:prompt'))
    const tryAt = body.indexOf('$up = try { & $global:_claunes_user_prompt } catch {')
    expect(tryAt).toBeGreaterThan(-1)
    expect(tryAt).toBeLessThan(body.indexOf(']6973;claunes-status;'))
    expect(body).not.toMatch(/\+ \(& \$global:_claunes_user_prompt\)/)
  })

  it('noHistory adds -HistorySaveStyle SaveNothing, the default does not', () => {
    expect(powershellInitScript({ noHistory: true })).toContain('-HistorySaveStyle SaveNothing')
    expect(script).not.toContain('-HistorySaveStyle SaveNothing')
  })

  it('switches to UTF-8 without BOM after the profile lines', () => {
    const utf8 = at('[Console]::OutputEncoding')
    expect(utf8).toBeGreaterThan(at('$PROFILE.CurrentUserCurrentHost'))
    expect(script).toContain('[Console]::InputEncoding')
    expect(script).toContain('$global:OutputEncoding')
    expect(script).toContain('System.Text.UTF8Encoding $false')
  })

  it('holds no path and no env value other than CLAUNES_CONFIG_DIR', () => {
    expect(script).not.toMatch(/C:\\/)
    expect(script).not.toContain('/Users/')
    const envReads = [...script.matchAll(/\$env:([A-Za-z_]+)/g)].map((m) => m[1])
    for (const name of envReads) expect(['CLAUNES_CONFIG_DIR', 'CLAUDE_CONFIG_DIR']).toContain(name)
  })

  it('encodes as base64 UTF-16LE', () => {
    expect(encodePowershellCommand('a')).toBe(Buffer.from('a', 'utf16le').toString('base64'))
  })
})
