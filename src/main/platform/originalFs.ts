import * as nodeFs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(__filename)

/**
 * Electron's `fs` treats an `.asar` file as a folder: `fs.cp` of an unpacked app fails with "Invalid package …\app.asar", and
 * `fs.rm` of a folder holding one fails with EPERM (and keeps the archive open, so even a later plain delete fails on
 * Windows). `original-fs` is the unpatched module; outside Electron (plain Node) it does not exist and `node:fs` is the same.
 * Use it for every copy or delete of a folder that holds an unpacked app (the update download and stage).
 */
export const originalFs: typeof nodeFs = process.versions['electron'] ? (require('original-fs') as typeof nodeFs) : nodeFs

/** A recursive copy that keeps every `.asar` a plain file (the Windows update stage, slice 118 B11). */
export function copyTree(from: string, to: string): Promise<void> {
  return originalFs.promises.cp(from, to, { recursive: true })
}
