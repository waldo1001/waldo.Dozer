import type { Profile } from '../../../shared/contracts'
import type { ArchiveRoot } from './copier'

/** Smoke-test hook: a config dir (holding a `projects/` folder) archived as profile `fixture`. */
export const FIXTURE_ROOT_ENV = 'CLAUNES_ARCHIVE_FIXTURE_ROOT'

/**
 * Where the archive copier reads from: every profile of the store, plus the smoke fixture root (honoured only when
 * `CLAUNES_HOME` is set too, so a fixture's archive can never land in the real `~/.claunes`). The copier only
 * reads these folders.
 *
 * The default profile (`~/.claude`, decision 10) is included ONLY while `CLAUNES_HOME` is unset, i.e. in the real
 * app. A run with a scratch home (tests, smoke, measurements) never imports the real 3.8 GB: it sees the other
 * profiles of its own scratch store and the fixture root. Its transcripts predate the install, so they are
 * attributed 'mixed' (decision 30; `attributionFor`).
 */
export function archiveRoots(
  env: NodeJS.ProcessEnv = process.env,
  profiles: () => Pick<Profile, 'id' | 'configDir' | 'isDefault'>[] = () => []
): ArchiveRoot[] {
  const roots: ArchiveRoot[] = []
  try {
    for (const p of profiles()) {
      if (p.isDefault && env['CLAUNES_HOME']) continue
      roots.push({ profileId: p.id, configDir: p.configDir })
    }
  } catch {
    // A broken profile list must never stop the archive; try again on the next rescan.
  }
  const fixture = env[FIXTURE_ROOT_ENV]
  if (fixture && env['CLAUNES_HOME']) roots.push({ profileId: 'fixture', configDir: fixture })
  return roots
}
