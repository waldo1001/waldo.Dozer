import type { OpenDialogOptions } from 'electron'
import type { PickedFile } from '../../shared/contracts'
import { log } from '../platform/log'
import { inspectPath } from './attachments'

/**
 * Decision 79: the native file picker, and the list of paths it handed out. Only a path in that list can be attached by
 * path (validate.ts asks `isGrantedPath`), so the renderer cannot make main read a file the user never picked.
 */

const MAX_GRANTS = 2000
const granted = new Set<string>()

export function isGrantedPath(path: string): boolean {
  return granted.has(path)
}

/** Slice 75a (P4): the path of a Codex picture is granted like a picked file, so the window can attach it to the next message. */
export function grantPath(path: string): void {
  if (granted.size >= MAX_GRANTS) granted.delete(granted.values().next().value as string) // oldest first
  granted.add(path)
}

export interface PickFilesDeps {
  env: NodeJS.ProcessEnv
  showOpenDialog: (options: OpenDialogOptions) => Promise<{ canceled: boolean; filePaths: string[] }>
}

/**
 * Opens the dialog (multiple selection) and returns what was picked, each file inspected. A picked path that is not a
 * readable regular file is left out. Smoke tests only: with CLAUNES_FAKE_SDK=1, CLAUNES_FAKE_PICK=<comma-separated
 * absolute paths> stands in for the dialog, which cannot be driven from a script.
 */
export async function pickFiles({ env, showOpenDialog }: PickFilesDeps): Promise<PickedFile[]> {
  let chosen: string[]
  if (env['CLAUNES_FAKE_SDK'] === '1' && env['CLAUNES_FAKE_PICK']) {
    chosen = env['CLAUNES_FAKE_PICK'].split(',').map((path) => path.trim()).filter((path) => path !== '')
    log('warn', 'sessions', 'CLAUNES_FAKE_PICK: the file dialog is replaced by a fixed list', { count: chosen.length })
  } else {
    const result = await showOpenDialog({ properties: ['openFile', 'multiSelections'], title: 'Attach files' })
    chosen = result.canceled ? [] : result.filePaths
  }
  const files: PickedFile[] = []
  for (const path of chosen) {
    const inspected = await inspectPath(path)
    if (!inspected.ok) continue
    grantPath(path)
    files.push(inspected.file)
  }
  return files
}
