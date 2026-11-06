import { execFile, type ExecFileException } from 'node:child_process'
import { log } from '../platform/log'

/**
 * Slice 47 (decisions 358-365): opens a folder in VS Code with `/usr/bin/open -b com.microsoft.VSCode <folder>`, no shell. `open` passes the
 * caller's environment on (decision 291), so the child gets an empty one: nothing of the app's environment reaches VS Code. The folder is an
 * absolute real path from the files service, so it cannot be read as a flag. Rejection texts are for the user and never hold stderr or the path.
 */

export type OpenRunner = (
  file: string,
  args: readonly string[],
  options: { env: NodeJS.ProcessEnv; timeout: number },
  callback: (error: ExecFileException | null, stdout: string, stderr: string) => void
) => void

const VSCODE_BUNDLE_ID = 'com.microsoft.VSCode'
const TIMEOUT_MS = 10_000

export function openFolderInVsCode(folder: string, run: OpenRunner = execFile): Promise<void> {
  return new Promise((resolve, reject) => {
    run('/usr/bin/open', ['-b', VSCODE_BUNDLE_ID, folder], { env: {}, timeout: TIMEOUT_MS }, (error, _stdout, stderr) => {
      if (!error) return resolve()
      if (stderr.includes('LSCopyApplicationURLsForBundleIdentifier')) return reject(new Error('VS Code is not installed.'))
      // stderr can hold the path ("The file <path> does not exist."), so it is replaced before it is logged.
      log('warn', 'files', 'VS Code could not be opened', { code: error.code, killed: error.killed, stderr: stderr.split(folder).join('<folder>') })
      reject(new Error('VS Code could not be opened.'))
    })
  })
}
