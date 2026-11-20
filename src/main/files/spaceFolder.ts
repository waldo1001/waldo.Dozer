/**
 * Slice 89 (decisions 1032-1039): Reveal in Finder and Open in VS Code for a space folder. Main acts only on a path that equals a listed space
 * (as `ipc/git.ts`), then on a folder that still exists. No Electron import: the shell and the VS Code launcher come in as deps.
 */

export const NOT_A_SPACE = 'Not a space: the path is not in the Spaces list'
export const FOLDER_GONE = 'That folder no longer exists'

export interface SpaceFolderDeps {
  spaces(): ReadonlyArray<{ path: string }>
  isDirectory(path: string): boolean
  showItemInFolder(path: string): void
  openFolderInVsCode(folder: string): Promise<void>
}

export interface SpaceFolderActions {
  reveal(path: unknown): Promise<void>
  openInVsCode(path: unknown): Promise<void>
}

export function createSpaceFolderActions(deps: SpaceFolderDeps): SpaceFolderActions {
  /** The guard (P6, exact string compare) and then the directory check (P4). */
  function checked(path: unknown): string {
    if (typeof path !== 'string' || !deps.spaces().some((space) => space.path === path)) throw new Error(NOT_A_SPACE)
    if (!deps.isDirectory(path)) throw new Error(FOLDER_GONE)
    return path
  }
  return {
    reveal: async (path) => {
      deps.showItemInFolder(checked(path))
    },
    openInVsCode: async (path) => deps.openFolderInVsCode(checked(path))
  }
}
