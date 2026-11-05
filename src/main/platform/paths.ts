import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Decision 8. `CLAUNES_HOME` overrides the root so tests and smoke runs never touch ~/.claunes.
 * Every slice resolves paths through here; no slice hardcodes "~/.claunes".
 */
export function claunesHome(env: NodeJS.ProcessEnv = process.env): string {
  return env['CLAUNES_HOME'] ?? join(homedir(), '.claunes')
}

export const paths = {
  home: (env?: NodeJS.ProcessEnv) => claunesHome(env),
  profilesFile: (env?: NodeJS.ProcessEnv) => join(claunesHome(env), 'profiles.json'),
  profileConfigDir: (profileId: string, env?: NodeJS.ProcessEnv) => join(claunesHome(env), 'profiles', profileId, 'claude'),
  archive: (env?: NodeJS.ProcessEnv) => join(claunesHome(env), 'archive'),
  retros: (env?: NodeJS.ProcessEnv) => join(claunesHome(env), 'retros'),
  logs: (env?: NodeJS.ProcessEnv) => join(claunesHome(env), 'logs'),
  database: (env?: NodeJS.ProcessEnv) => join(claunesHome(env), 'claunes.db'),
  /** Decision 10: the adopted default profile's config dir. */
  defaultClaudeDir: () => join(homedir(), '.claude')
}
