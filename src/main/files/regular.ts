import type * as NodeFs from 'node:fs'

/**
 * Slice 17b, review round 2 (F3, F4): the only way the panel reads a file. One `open` with `O_NOFOLLOW | O_NONBLOCK`, then kind, size, mode
 * and bytes come from that descriptor (`O_NONBLOCK` makes `open` of a FIFO return at once instead of waiting for a writer; `fstat` then
 * says it is no file). `O_NOFOLLOW` covers only the last path component: a folder on the way swapped for a link is caught by the caller,
 * which compares the path with the open file (`id`) after the open and after the read. Node has no `openat`, so that comparison narrows
 * the window and does not close it.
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
  // Windows has no O_NOFOLLOW: a link at the last component is refused up front instead (lstat sees symlinks and junctions).
  if (fs.constants.O_NOFOLLOW === undefined) {
    try {
      if (fs.lstatSync(path).isSymbolicLink()) return null
    } catch {
      // missing or unreadable: the open below answers
    }
  }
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

/** Slice 153: an open file that can also be replaced in place. */
export interface WritableFile extends OpenedFile {
  /** `ftruncate(fd, 0)`, then writes every byte of `data` at position 0 and `fsync`s. Throws the fs error. */
  replace(data: Buffer): void
  /** A fresh `fstat` of the open descriptor. */
  statNow(): NodeFs.Stats
}

/**
 * Slice 153 (decision 1750): like `openRegular` (same refusals, `O_NOFOLLOW | O_NONBLOCK`, the Windows `lstat` check) but `O_RDWR`, and never
 * `O_TRUNC`: nothing is truncated before the caller has checked the file. `EACCES` and `EPERM` throw.
 */
export function openRegularForWrite(fs: typeof NodeFs, path: string): WritableFile | null {
  const flags = fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0)
  if (fs.constants.O_NOFOLLOW === undefined) {
    try {
      if (fs.lstatSync(path).isSymbolicLink()) return null
    } catch {
      // missing or unreadable: the open below answers
    }
  }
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
    replace(data) {
      fs.ftruncateSync(fd, 0)
      let done = 0
      while (done < data.length) done += fs.writeSync(fd, data, done, data.length - done, done)
      fs.fsyncSync(fd)
    },
    statNow: () => fs.fstatSync(fd),
    close: () => fs.closeSync(fd)
  }
}
