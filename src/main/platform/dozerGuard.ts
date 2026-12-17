import { join } from 'node:path'

/**
 * Slice 190b (P11): once the data has moved to `~/.dozer`, this bridge (still called Claunes Agents) must not start on the old
 * folder: it would run beside a Dozer that owns the data. A launch with `CLAUNES_HOME` set (a test copy or a scratch run) is not
 * the real data and goes on. Pure; the caller passes `existsSync`. The text is for the error box of src/main/index.ts.
 */
export function movedRefusal(env: NodeJS.ProcessEnv, home: string, exists: (path: string) => boolean): string | null {
  if (env['CLAUNES_HOME'] !== undefined) return null
  return exists(join(home, '.dozer')) ? 'Your data has moved to Dozer. Open Dozer instead.' : null
}
