import { realpathSync } from 'node:fs'

/** Slice 218 (B1): the real path of a folder, so a session reached through a link stores what the CLI and the operators store; a path that cannot be resolved stays as given. */
export function realOrGiven(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}
