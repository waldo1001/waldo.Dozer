import { join } from 'node:path'
import type { Account } from '../../../shared/contracts'
import { isCodexAccount, isCopilotAccount } from '../../../shared/provider'
import { paths } from '../../platform/paths'
import { SOURCE_ROOT_ID } from './attribution'
import type { ArchiveRoot } from './copier'

/** Smoke-test hook: a config dir (holding a `projects/` folder) archived as root `fixture`. */
export const FIXTURE_ROOT_ENV = 'CLAUNES_ARCHIVE_FIXTURE_ROOT'

export { SOURCE_ROOT_ID }

/**
 * Where the archive copier reads from (it only reads these folders; `ArchiveRoot.profileId` is the ROOT id, which is
 * the folder name in the archive and what the index stores as the account):
 *  - every live account's config dir, under the account id (decision 62; sessions there are attributed `exact`);
 *  - `~/.claude`, under `claude-home`, ONLY while `CLAUNES_HOME` is unset, i.e. in the real app. A run with a scratch
 *    home (tests, smoke, measurements) never imports the real 3.8 GB;
 *  - the smoke fixture root, honoured only together with `CLAUNES_HOME`, so a fixture's archive can never land in the
 *    real `~/.claunes`.
 */
export function archiveRoots(
  env: NodeJS.ProcessEnv = process.env,
  accounts: () => Pick<Account, 'id' | 'configDir' | 'provider'>[] = () => [],
  sourceDir: string = paths.defaultClaudeDir()
): ArchiveRoot[] {
  const roots: ArchiveRoot[] = []
  try {
    // Slice 77a (decision 808): a Codex home is a root with its own layout (rollouts and pictures only). Slice 80a (decision 667 narrowed again):
    // a Copilot home is a root too, with its own layout (the conversation files of `session-state/<id>/` only).
    for (const a of accounts()) {
      if (isCopilotAccount(a)) roots.push({ profileId: a.id, configDir: a.configDir, layout: 'copilot' })
      else roots.push(isCodexAccount(a) ? { profileId: a.id, configDir: a.configDir, layout: 'codex' } : { profileId: a.id, configDir: a.configDir })
    }
  } catch {
    // A broken account list must never stop the archive; try again on the next rescan.
  }
  if (!env['CLAUNES_HOME']) roots.push({ profileId: SOURCE_ROOT_ID, configDir: join(sourceDir) })
  const fixture = env[FIXTURE_ROOT_ENV]
  if (fixture && env['CLAUNES_HOME']) roots.push({ profileId: 'fixture', configDir: fixture })
  return roots
}
