import { accessSync, constants, realpathSync } from 'node:fs'
import { basename, isAbsolute, resolve, sep } from 'node:path'
import { assertScrubbed, buildSessionEnv } from '../profiles/env'
import { paths } from '../platform/paths'
import { assertNotSourceDir } from '../sessions/manager'

export type ShellName = 'zsh' | 'bash'

const isExecutable = (path: string): boolean => {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/** P6: the user's SHELL when it is an executable zsh or bash by absolute path; anything else gets /bin/zsh (the init files need a known rc mechanism). */
export function pickShell(shell: string | undefined, executable: (path: string) => boolean = isExecutable): { path: string; name: ShellName } {
  if (shell && isAbsolute(shell)) {
    const name = basename(shell)
    if ((name === 'zsh' || name === 'bash') && executable(shell)) return { path: shell, name }
  }
  return { path: '/bin/zsh', name: 'zsh' }
}

/** B3.4: argv holds no secret and no env value, only the Claunes init location. */
export function shellArgs(name: ShellName, initDir: string): string[] {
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
}

/** Decision 95: the session env of the account (credentials scrubbed) plus the terminal names; nothing else is added. */
export function buildShellEnv({ base, configDir, loginShellPath, initDir, shellName }: ShellEnvInput): Record<string, string> {
  refuseSourceDir(configDir)
  const env = buildSessionEnv({ base, configDir, loginShellPath })
  env['TERM'] = 'xterm-256color'
  env['COLORTERM'] = 'truecolor'
  env['TERM_PROGRAM'] = 'ClaunesAgents'
  env['CLAUNES_TERMINAL'] = '1'
  env['CLAUNES_CONFIG_DIR'] = configDir
  if (env['LANG'] === undefined) env['LANG'] = 'en_US.UTF-8'
  if (shellName === 'zsh') env['ZDOTDIR'] = `${initDir}/zsh`
  return assertScrubbed(env)
}
