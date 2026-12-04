import { isAbsolute, join, resolve } from 'node:path'

/** Slice 152b (B1): where the user guide and the changelog are. */
export function helpPaths(input: { env: NodeJS.ProcessEnv; isPackaged: boolean; resourcesPath: string; mainDir: string }): { guideDir: string; changelogFile: string } {
  const override = input.env['CLAUNES_HELP_DIR']
  // Tests and smokes: a folder with `user/` and `CHANGELOG.md` in it.
  if (override !== undefined && override !== '' && isAbsolute(override)) return { guideDir: join(override, 'user'), changelogFile: join(override, 'CHANGELOG.md') }
  if (input.isPackaged) return { guideDir: join(input.resourcesPath, 'help', 'user'), changelogFile: join(input.resourcesPath, 'help', 'CHANGELOG.md') }
  // The built main process runs from `out/main`: the repo is two folders up.
  return { guideDir: resolve(input.mainDir, '../../docs/user'), changelogFile: resolve(input.mainDir, '../../CHANGELOG.md') }
}
