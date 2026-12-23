/**
 * Slice 220b: the env of the child that `scripts/probe-models.ts` starts, in its own file so a test can import it (the probe runs on import).
 * The fixture mode switches the CLI's other traffic off; `--config-dir` mode runs as a session does, so the key is removed there.
 */
const KEY = 'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'

export function modelsChildEnv(sessionEnv: Record<string, string | undefined>, configDirMode: boolean): Record<string, string | undefined> {
  if (!configDirMode) return { ...sessionEnv, [KEY]: '1' }
  const env = { ...sessionEnv }
  delete env[KEY]
  return env
}
