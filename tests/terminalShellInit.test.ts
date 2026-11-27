import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SCRUBBED_ENV_NAMES } from '../src/main/profiles/env'
import { shellInitFiles, writeShellInit } from '../src/main/terminal/shellInit'

describe('shell init files (T6)', () => {
  const files = shellInitFiles()

  it('.zshrc unsets every scrubbed name, hooks precmd and prints the marker', () => {
    const zshrc = files['zsh/.zshrc']!
    for (const name of SCRUBBED_ENV_NAMES) expect(zshrc).toContain(name)
    expect(zshrc).toMatch(/unset .*ANTHROPIC_API_KEY/)
    expect(zshrc).toContain('precmd_functions+=')
    expect(zshrc).toContain('\\033]6973;claunes-prompt\\007')
    expect(zshrc).toContain('CLAUDE_CODE_*')
    expect(zshrc).toContain('CLAUDECODE*')
  })

  it('bashrc sets PROMPT_COMMAND last and holds every name', () => {
    const bashrc = files['bash/bashrc']!
    expect(bashrc).toContain('PROMPT_COMMAND=')
    expect(bashrc).toContain('_claunes_enforce;_claunes_prompt')
    expect(bashrc).toContain('compgen -v CLAUDE_CODE_')
    for (const name of SCRUBBED_ENV_NAMES) expect(bashrc).toContain(name)
  })

  it('the zsh files load the user files and move the init dir back', () => {
    expect(Object.keys(files).sort()).toEqual(['bash/bashrc', 'zsh/.zlogin', 'zsh/.zprofile', 'zsh/.zshenv', 'zsh/.zshrc'])
    expect(files['zsh/.zshenv']).toContain('typeset -rx CLAUNES_CONFIG_DIR')
    for (const content of Object.values(files)) expect(content).toContain('# Claunes Agents terminal (decision 95). Generated; do not edit.')
    // No secret and no account path: the dir comes from CLAUNES_CONFIG_DIR at run time.
    for (const content of Object.values(files)) expect(content).not.toMatch(/\/accounts\//)
  })

  it('writeShellInit makes dirs 0700 and files 0600 and overwrites on a second call', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'claunes-init-')), 'terminal', 'init')
    writeShellInit(dir)
    if (process.platform !== 'win32') for (const sub of ['', 'zsh', 'bash']) expect(statSync(join(dir, sub)).mode & 0o777).toBe(0o700)
    if (process.platform !== 'win32') for (const rel of Object.keys(files)) expect(statSync(join(dir, rel)).mode & 0o777).toBe(0o600)
    writeFileSync(join(dir, 'zsh/.zshrc'), 'tampered')
    writeShellInit(dir)
    expect(readFileSync(join(dir, 'zsh/.zshrc'), 'utf8')).toBe(files['zsh/.zshrc'])
    if (process.platform !== 'win32') expect(statSync(join(dir, 'zsh/.zshrc')).mode & 0o777).toBe(0o600) // Unix file modes do not exist on Windows
  })
})

describe('the status OSC (slice 94a, B2)', () => {
  const files = shellInitFiles()

  it('.zshrc and .zlogin put _claunes_status first in precmd_functions', () => {
    const line = 'precmd_functions=(_claunes_status ${precmd_functions:#_claunes_status})'
    expect(files['zsh/.zshrc']).toContain(line)
    expect(files['zsh/.zlogin']).toContain(line)
    // zlogin: after its re-append of the other hooks.
    expect(files['zsh/.zlogin']!.indexOf(line)).toBeGreaterThan(files['zsh/.zlogin']!.indexOf('precmd_functions+=(_claunes_enforce _claunes_prompt)'))
    expect(files['zsh/.zshrc']!.indexOf(line)).toBeGreaterThan(files['zsh/.zshrc']!.indexOf('precmd_functions+=(_claunes_enforce _claunes_prompt)'))
  })

  it('bashrc runs _claunes_status first in PROMPT_COMMAND', () => {
    const line = files['bash/bashrc']!.split('\n').find((l) => l.startsWith('PROMPT_COMMAND='))
    expect(line).toBeDefined()
    expect(line!.startsWith('PROMPT_COMMAND="_claunes_status;')).toBe(true)
    expect(line).toContain('_claunes_enforce;_claunes_prompt')
  })

  it('both shells keep the prompt marker byte-identical and print the status OSC before it', () => {
    for (const rel of ['zsh/.zshrc', 'bash/bashrc']) {
      const content = files[rel]!
      expect(content).toContain('_claunes_status() { _claunes_rc=$?; return $_claunes_rc; }')
      expect(content).toContain("printf '\\033]6973;claunes-status;%s\\007' \"${_claunes_rc:-0}\"")
      expect(content).toContain("printf '\\033]6973;claunes-prompt\\007'")
      expect(content.indexOf('claunes-status;%s')).toBeLessThan(content.indexOf('claunes-prompt'))
    }
  })
})

describe('test copies write no shell history (round 1)', () => {
  const files = shellInitFiles()

  it('by default the init files never touch HISTSIZE or SAVEHIST and do not null HISTFILE', () => {
    for (const content of Object.values(files)) expect(content).not.toContain('/dev/null')
    expect(files['zsh/.zshrc']).not.toContain('SAVEHIST')
  })

  it('noHistory: zsh sets HISTFILE=/dev/null and SAVEHIST=0 after the user files (.zshrc and .zlogin), bash after the user bashrc', () => {
    const quiet = shellInitFiles({ noHistory: true })
    const zshrc = quiet['zsh/.zshrc']!
    expect(zshrc.indexOf('HISTFILE=/dev/null')).toBeGreaterThan(zshrc.indexOf('source "$ZDOTDIR/.zshrc"'))
    expect(zshrc).toContain('SAVEHIST=0')
    const zlogin = quiet['zsh/.zlogin']!
    expect(zlogin.indexOf('HISTFILE=/dev/null')).toBeGreaterThan(zlogin.indexOf('source "$ZDOTDIR/.zlogin"'))
    expect(zlogin).toContain('SAVEHIST=0')
    const bashrc = quiet['bash/bashrc']!
    expect(bashrc.indexOf('HISTFILE=/dev/null')).toBeGreaterThan(bashrc.indexOf('. "$HOME/.profile"'))
    // The other files do not change.
    expect(quiet['zsh/.zshenv']).toBe(files['zsh/.zshenv'])
    expect(quiet['zsh/.zprofile']).toBe(files['zsh/.zprofile'])
  })

  it('writeShellInit(dir, { noHistory }) writes the quiet files', () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'claunes-init-')), 'init')
    writeShellInit(dir, { noHistory: true })
    expect(readFileSync(join(dir, 'zsh/.zshrc'), 'utf8')).toContain('HISTFILE=/dev/null')
    writeShellInit(dir)
    expect(readFileSync(join(dir, 'zsh/.zshrc'), 'utf8')).not.toContain('HISTFILE=/dev/null')
  })
})

