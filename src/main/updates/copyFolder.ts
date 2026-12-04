import * as nodeFs from 'node:fs'

/**
 * Electron's unpatched fs. The patched `node:fs` takes `resources/app.asar` for a folder: `cp` fails on it ("Invalid package")
 * and Electron keeps the archive open, so the later delete of the download folder fails with EPERM until the app quits.
 * `original-fs` is not in the bundler's builtin list, hence `getBuiltinModule` instead of an import; plain Node falls back to fs.
 */
const fs = (process.getBuiltinModule('original-fs') as typeof nodeFs | undefined) ?? nodeFs

/** Slice 118 B11: the Windows copy of the verified folder to the stage. */
export function copyFolder(from: string, to: string): Promise<void> {
  return fs.promises.cp(from, to, { recursive: true })
}
