import type * as NodeFs from 'node:fs'

/**
 * Slice 17b, review round 2 (F3, F4): the only way the panel reads a file. One `open` with `O_NOFOLLOW | O_NONBLOCK`, then every decision
 * and every byte comes from that descriptor, so a file swapped for a link, a FIFO or a device between the check and the read cannot
 * lead anywhere (`O_NONBLOCK` makes `open` of a FIFO return at once instead of waiting for a writer; `fstat` then says it is no file).
 */
export interface OpenedFile {
  fd: number
  stat: NodeFs.Stats
  /** `dev:ino` of the open file, as `boundary.ts` compares identities. */
  id: string
  /** Reads up to `length` bytes from `position`. */
  read(length: number, position?: number): Buffer
  close(): void
}

/** The open file when `path` is a regular file; `null` for a missing path, a folder, a link, a FIFO, a device (all closed again). Other errors throw. */
export function openRegular(fs: typeof NodeFs, path: string): OpenedFile | null {
  const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)
  let fd: number
  try {
    fd = fs.openSync(path, flags)
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR' || code === 'ELOOP' || code === 'ENXIO' || code === 'EISDIR') return null
    throw error
  }
  let stat: NodeFs.Stats
  try {
    stat = fs.fstatSync(fd)
  } catch (error) {
    fs.closeSync(fd)
    throw error
  }
  if (!stat.isFile()) {
    fs.closeSync(fd)
    return null
  }
  const exact = fs.fstatSync(fd, { bigint: true })
  return {
    fd,
    stat,
    id: `${exact.dev}:${exact.ino}`,
    read(length, position = 0) {
      const buffer = Buffer.alloc(Math.max(0, length))
      const read = fs.readSync(fd, buffer, 0, buffer.length, position)
      return buffer.subarray(0, read)
    },
    close: () => fs.closeSync(fd)
  }
}
