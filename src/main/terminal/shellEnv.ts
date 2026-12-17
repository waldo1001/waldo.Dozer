import { accessSync, constants, existsSync, realpathSync } from 'node:fs'
import { basename, isAbsolute, resolve, sep, win32 } from 'node:path'
import type { AccountProvider, LocalEndpoint } from '../../shared/contracts'
import { assertCodexScrubbed, buildCodexEnv, CODEX_TERMINAL_CLAUDE_DIR } from '../codex/env'
import { assertCopilotScrubbed, buildCopilotEnv, COPILOT_TERMINAL_CLAUDE_DIR, ensureCopilotGhStub } from '../copilot/env'
import { LOCAL_ENV_NAMES } from '../local/env'
import { assertScrubbed, buildSessionEnv } from '../profiles/env'
import { paths } from '../platform/paths'
import { assertNotSourceDir } from '../sessions/manager'
import { encodePowershellCommand, powershellInitScript } from './powershellInit'

export type ShellName = 'zsh' | 'bash' | 'pwsh' | 'powershell'

const isExecutable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * P6: the user's SHELL when it is an executable zsh or bash by absolute path; anything else gets /bin/zsh (the init files need a known rc mechanism).
 * Slice 116 (B1, P1): on Windows the first `pwsh.exe` of PATH, else the built-in Windows PowerShell 5.1 under SystemRoot.
 */
export function pickShell(
  shell: string | undefined,
  executable: (path: string) => boolean = isExecutable,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync
): { path: string; name: ShellName } {
  if (platform === 'win32') {
    const pathValue = env['PATH'] ?? env['Path'] ?? ''
    for (const dir of pathValue.split(';')) {
      if (!dir) continue
      const candidate = win32.join(dir, 'pwsh.exe')
      if (exists(candidate)) return { path: candidate, name: 'pwsh' }
    }
    const root = env['SystemRoot'] || 'C:\\Windows'
    return { path: win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), name: 'powershell' }
  }
  if (shell && isAbsolute(shell)) {
    const name = basename(shell)
    if ((name === 'zsh' || name === 'bash') && executable(shell)) return { path: shell, name }
  }
  return { path: '/bin/zsh', name: 'zsh' }
}

/**
 * B3.4: argv holds no secret and no env value, only the Claunes init location. Slice 116 (B2, P3, revises that for Windows): PowerShell gets
 * the init itself as `-EncodedCommand`; it holds no secret, no path and no env value either.
 */
export function shellArgs(name: ShellName, initDir: string, options: { noHistory?: boolean } = {}): string[] {
  if (name === 'pwsh' || name === 'powershell') {
    return ['-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand', encodePowershellCommand(powershellInitScript(options))]
  }
  return name === 'zsh' ? ['-l'] : ['--rcfile', `${initDir}/bash/bashrc`, '-i']
}

/** Decision 65 (B3.2): `~/.claude` is refused as a config dir, also through a symlink and when the home itself is behind a symlink. */
function refuseSourceDir(configDir: string): void {
  assertNotSourceDir(configDir)
  let real: string
  try {
    real = realpathSync(configDir)
  } catch {
    return // the account dir does not exist yet: nothing to resolve
  }
  assertNotSourceDir(real)
  let realSource: string
  try {
    realSource = realpathSync(paths.defaultClaudeDir())
  } catch {
    return
  }
  const dir = resolve(real)
  if (dir === realSource || dir.startsWith(realSource + sep)) assertNotSourceDir(paths.defaultClaudeDir()) // throws the manager's message
}

export interface ShellEnvInput {
  base: NodeJS.ProcessEnv
  configDir: string
  loginShellPath?: string
  initDir: string
  shellName: ShellName
  /** Slice 68 (P9): a Codex account's shell has `CODEX_HOME` and no Claude config dir. Slice 74b (P7): a Copilot account's has `COPILOT_HOME`. Absent = Claude. */
  provider?: AccountProvider
  /** Slice 186b (B7.6, P16): the endpoint of a local model account; its names travel as CLAUNES_LOCAL_<NAME> and the shell init exports them back. */
  local?: LocalEndpoint
}

/**
 * Decision 95: the session env of the account (credentials scrubbed) plus the terminal names; nothing else is added. Slice 68 (P9, decision 624):
 * for a Codex account the env is the Codex env (`CODEX_HOME` of the account, no OpenAI or Codex credential, no `CLAUDE_CONFIG_DIR`, and no
 * `CLAUNES_CONFIG_DIR` either, so the shell init has no Claude account to put back).
 */
export function buildShellEnv({ base, configDir, loginShellPath, initDir, shellName, provider, local }: ShellEnvInput): Record<string, string> {
  const codex = provider === 'codex'
  const copilot = provider === 'copilot'
  refuseSourceDir(configDir)
  // Slice 74b (B11.3, P7): a Copilot home never becomes a CLAUDE_CONFIG_DIR. Its env is the runtime's (`buildCopilotEnv`: the account's COPILOT_HOME,
  // no GitHub token) with the gh stand-in first on PATH (decision 753); the stand-in is made before it is named.
  let binDir: string | undefined
  if (copilot) {
    binDir = paths.copilotBin(base)
    ensureCopilotGhStub(binDir)
  }
  const localEndpoint = provider === 'local' ? local : undefined
  const env = copilot
    ? buildCopilotEnv({ base, copilotHome: configDir, cacheHome: paths.copilotCacheHome(base), loginShellPath, binDir })
    : codex
      ? buildCodexEnv({ base, codexHome: configDir, loginShellPath })
      : buildSessionEnv({ base, configDir, loginShellPath, ...(localEndpoint ? { local: localEndpoint } : {}) })
  if (localEndpoint) {
    // The init unsets every ANTHROPIC_* and CLAUDE_CODE_* name before each prompt, so the endpoint travels under another name and the init puts it back (shellInit.ts).
    for (const name of LOCAL_ENV_NAMES) {
      const value = env[name]
      if (value === undefined) continue
      delete env[name]
      env[`CLAUNES_LOCAL_${name}`] = value
    }
  }
  env['TERM'] = 'xterm-256color'
  env['COLORTERM'] = 'truecolor'
  env['TERM_PROGRAM'] = 'ClaunesAgents'
  env['CLAUNES_TERMINAL'] = '1'
  if (codex) env['CLAUNES_CODEX_HOME'] = configDir // the shell init puts CODEX_HOME back from this after the rc files (fix round 1)
  if (copilot) {
    // The shell init puts COPILOT_HOME and the stand-in folder back from these after the rc files (as for Codex).
    env['CLAUNES_COPILOT_HOME'] = configDir
    env['CLAUNES_COPILOT_BIN'] = binDir!
    // Decision 697, as for Codex: `claude` in this shell can never reach a real config dir.
    env['CLAUDE_CONFIG_DIR'] = COPILOT_TERMINAL_CLAUDE_DIR
    env['CLAUNES_COPILOT_NO_CLAUDE_DIR'] = COPILOT_TERMINAL_CLAUDE_DIR
  } else if (codex) {
    // Decision 697: `claude` in this shell can never reach a real config dir; the init puts it back from the read-only copy every prompt.
    env['CLAUDE_CONFIG_DIR'] = CODEX_TERMINAL_CLAUDE_DIR
    env['CLAUNES_CODEX_NO_CLAUDE_DIR'] = CODEX_TERMINAL_CLAUDE_DIR
  }
  else env['CLAUNES_CONFIG_DIR'] = configDir
  if (env['LANG'] === undefined) env['LANG'] = 'en_US.UTF-8'
  if (shellName === 'zsh') env['ZDOTDIR'] = `${initDir}/zsh`
  return copilot ? assertCopilotScrubbed(env) : codex ? assertCodexScrubbed(env) : assertScrubbed(env, localEndpoint ? { local: true } : undefined)
}
