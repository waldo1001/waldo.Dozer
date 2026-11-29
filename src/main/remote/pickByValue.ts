import { constants, promises as fs } from 'node:fs'
import { basename } from 'node:path'
import type { OpenDialogOptions } from 'electron'
import type { PickedValueFiles } from '../../shared/contracts'

/** Decision 1440: a picked file goes by value up to this size (the same cap as a dropped file). */
export const MAX_VALUE_BYTES = 5 * 1024 * 1024

export interface PickByValueDeps {
  showOpenDialog(options: OpenDialogOptions): Promise<{ canceled: boolean; filePaths: string[] }>
}

/**
 * Slice 122e, B5.2: the dialog of `pickFiles`, but the answer holds the bytes, never a path: no grant is made and the host never reads a path
 * of this Mac. Only regular files; a larger one is named in `tooLarge`. The size is read from the open handle, so a file that grows after
 * the dialog still stops at the cap.
 */
export async function pickByValue(deps: PickByValueDeps): Promise<PickedValueFiles> {
  const result = await deps.showOpenDialog({ properties: ['openFile', 'multiSelections'], title: 'Attach files' })
  const out: PickedValueFiles = { files: [], tooLarge: [] }
  if (result.canceled) return out
  for (const path of result.filePaths) {
    const name = basename(path)
    let handle: Awaited<ReturnType<typeof fs.open>> | undefined
    try {
      // O_NONBLOCK: opening a FIFO for reading would wait for a writer for ever; the isFile() check on the handle then leaves it out.
      handle = await fs.open(path, constants.O_RDONLY | constants.O_NONBLOCK)
      const stat = await handle.stat()
      if (!stat.isFile()) continue
      if (stat.size > MAX_VALUE_BYTES) {
        out.tooLarge.push(name)
        continue
      }
      const buffer = Buffer.alloc(MAX_VALUE_BYTES + 1)
      let read = 0
      for (;;) {
        const { bytesRead } = await handle.read(buffer, read, buffer.length - read, read)
        if (bytesRead === 0) break
        read += bytesRead
        if (read > MAX_VALUE_BYTES) break
      }
      if (read > MAX_VALUE_BYTES) {
        out.tooLarge.push(name)
        continue
      }
      out.files.push({ name, size: read, dataUrl: `data:application/octet-stream;base64,${buffer.subarray(0, read).toString('base64')}` })
    } catch {
      // not readable: left out, like `pickFiles`
    } finally {
      await handle?.close().catch(() => undefined)
    }
  }
  return out
}
