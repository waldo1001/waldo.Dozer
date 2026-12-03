import type { BrowserWindow } from 'electron'
import { isTestCopy } from '../../shared/testCopy'

/** Slice 148 (B7): the question waldo's toolbar asks when a page asks to stay. A test copy never shows it. */

export interface LeaveBox {
  type: 'question'
  message: string
  detail: string
  buttons: string[]
  defaultId: number
  cancelId: number
  noLink: boolean
}

const BOX: LeaveBox = { type: 'question', message: 'Leave this page?', detail: 'Changes you made may not be saved.', buttons: ['Leave', 'Stay'], defaultId: 1, cancelId: 1, noLink: true }

/** A test copy answers without a dialog: Stay, or Leave with `CLAUNES_BROWSER_LEAVE=leave`. Outside a test copy there is no such answer (null): the dialog shows. */
export function leaveAnswer(env: NodeJS.ProcessEnv): boolean | null {
  if (!isTestCopy(env)) return null
  return env['CLAUNES_BROWSER_LEAVE'] === 'leave'
}

/** true is Leave. `show` is `dialog.showMessageBox`; it never blocks the main process. */
export async function confirmLeave(
  parent: BrowserWindow | undefined,
  env: NodeJS.ProcessEnv,
  show: (parent: BrowserWindow | undefined, box: LeaveBox) => Promise<{ response: number }>
): Promise<boolean> {
  const decided = leaveAnswer(env)
  if (decided !== null) return decided
  const { response } = await show(parent, { ...BOX, buttons: [...BOX.buttons] })
  return response === 0
}
