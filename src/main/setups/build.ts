import { existsSync, mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Profile } from '../../shared/contracts'
import { log } from '../platform/log'
import { paths } from '../platform/paths'
import { inspectPath, readLinkTarget } from '../profiles/links'

/**
 * Decision 63: a profile's setup is a local plugin folder at `<home>/profiles/<id>/setup`. Its `skills`, `agents` and
 * `commands` link to the source (`~/.claude`), so the items show up namespaced as `shared:` (decision 64). `CLAUDE.md`
 * is linked too and loaded through `additionalDirectories`. `plugins` and `settings.json` are passed as session options
 * (options.ts), never linked. Nothing is ever linked into an account's config dir, and the source is only read.
 */
export const SETUP_PLUGIN_NAME = 'shared'

/** The items that live as links inside the setup folder. */
const LINKED_ITEMS = ['skills', 'agents', 'commands', 'CLAUDE.md'] as const

export const setupDirFor = (profileId: string, env?: NodeJS.ProcessEnv): string => join(paths.home(env), 'profiles', profileId, 'setup')

const MANIFEST = JSON.stringify({ name: SETUP_PLUGIN_NAME, version: '1.0.0', description: 'Shared from ~/.claude' }, null, 2) + '\n'

/**
 * Creates or repairs the setup folder of a profile and returns its path. Idempotent. Links only what the profile
 * shares and the source has; removes our own symlink of an item that is switched off; never touches a real file or
 * folder that sits where a link belongs (it is logged and left alone).
 */
export function ensureSetupDir(
  profile: Pick<Profile, 'id' | 'sharedItems'>,
  sourceDir: string,
  env?: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform
): string {
  const dir = setupDirFor(profile.id, env)
  mkdirSync(join(dir, '.claude-plugin'), { recursive: true })
  const manifest = join(dir, '.claude-plugin', 'plugin.json')
  let current: string | undefined
  try {
    current = readFileSync(manifest, 'utf8')
  } catch {
    current = undefined
  }
  if (current !== MANIFEST) writeFileSync(manifest, MANIFEST)

  for (const item of LINKED_ITEMS) {
    const path = join(dir, item)
    const target = join(sourceDir, item)
    const wanted = (profile.sharedItems as readonly string[]).includes(item) && existsSync(target)
    if (item === 'CLAUDE.md' && platform === 'win32') {
      copyMemoryFile(profile.id, dir, path, target, wanted)
      continue
    }
    const kind = inspectPath(path)
    if (!wanted) {
      if (kind === 'symlink') unlinkSync(path)
      continue
    }
    if (kind === 'real') {
      log('warn', 'setups', 'a real file or folder is in the way of a link; left alone', { profileId: profile.id, item })
      continue
    }
    if (kind === 'symlink') {
      if (readLinkTarget(path) === target) continue
      unlinkSync(path)
    }
    // Windows: a symlink needs Developer Mode or admin rights; a directory junction needs neither (lstat and readlink see it as a link).
    symlinkSync(target, path, platform === 'win32' ? 'junction' : undefined)
  }
  return dir
}

/** Marks the setup folder's `CLAUDE.md` as Claunes' own copy (Windows), so a real file someone else put there is still left alone. */
export const MEMORY_COPY_MARKER = '.CLAUDE.md.claunes-copy'

/**
 * Windows: a file cannot be a junction, and a file symlink needs Developer Mode or admin rights. The shared CLAUDE.md is
 * copied at every setup (every session start) instead. Switched off or gone from the source, our copy is emptied, never
 * deleted, so nothing stale is loaded. An old symlink is replaced; a real file that is not our copy is left alone.
 */
function copyMemoryFile(profileId: string, dir: string, path: string, target: string, wanted: boolean): void {
  const marker = join(dir, MEMORY_COPY_MARKER)
  const kind = inspectPath(path)
  const ours = existsSync(marker)
  if (kind === 'real' && !ours) {
    if (wanted) log('warn', 'setups', 'a real file or folder is in the way of the CLAUDE.md copy; left alone', { profileId })
    return
  }
  if (kind === 'symlink') unlinkSync(path)
  if (!wanted && kind !== 'real') return
  let content = ''
  if (wanted) {
    try {
      content = readFileSync(target, 'utf8')
    } catch (error) {
      log('warn', 'setups', 'the shared CLAUDE.md could not be read; the copy is emptied', { profileId, error: String(error) })
    }
  }
  let current: string | undefined
  try {
    current = kind === 'real' ? readFileSync(path, 'utf8') : undefined
  } catch {
    current = undefined
  }
  if (current !== content) writeFileSync(path, content)
  if (!ours) writeFileSync(marker, '')
}
