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
    for (const sub of ['', 'zsh', 'bash']) expect(statSync(join(dir, sub)).mode & 0o777).toBe(0o700)
    for (const rel of Object.keys(files)) expect(statSync(join(dir, rel)).mode & 0o777).toBe(0o600)
    writeFileSync(join(dir, 'zsh/.zshrc'), 'tampered')
    writeShellInit(dir)
    expect(readFileSync(join(dir, 'zsh/.zshrc'), 'utf8')).toBe(files['zsh/.zshrc'])
    expect(statSync(join(dir, 'zsh/.zshrc')).mode & 0o777).toBe(0o600)
  })
})
