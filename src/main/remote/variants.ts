import { EXPORT_SECRETS_NOTE } from '../../shared/archiveNotes'
import type { Space } from '../../shared/contracts'
import type { ApiHandler } from '../ipc/router'

/**
 * Slice 122e, B5.3: the three calls that need this Mac's dialog or window but the host's data. The forwarder (`forwarderFor`) calls them for
 * class `variant`; each asks the host for the data and does the native part here.
 */
export interface VariantDeps {
  host(channel: string, args: unknown[]): Promise<unknown>
  /** `message` is the dialog's note (the export's secrets note, decision 53). */
  saveDialog(defaultName: string, filter: { name: string; extensions: string[] }, message?: string): Promise<string | undefined>
  /** `options.mode` is the mode of a file the write creates (the export is private, 0600, like the local save). */
  writeFile(path: string, data: Buffer | string, options?: { mode: number }): Promise<void>
  openDiffWindow(path: string, name: string, branch: string | null): void
}

const PICTURE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }

function text(value: unknown, what: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096) throw new Error(`Invalid ${what}`)
  return value
}

/** `data:<type>;base64,<data>` into its bytes and the file extension of its type (`png` when the type is not one of the four). */
export function decodePictureUrl(dataUrl: unknown): { ext: string; bytes: Buffer } {
  const match = typeof dataUrl === 'string' ? /^data:([^;,]*)(?:;[^,]*)?;base64,([\s\S]*)$/.exec(dataUrl) : null
  if (!match) throw new Error('This picture is no longer available.')
  return { ext: PICTURE_EXT[(match[1] ?? '').toLowerCase()] ?? 'png', bytes: Buffer.from(match[2] ?? '', 'base64') }
}

export function createVariants(deps: VariantDeps): Record<string, ApiHandler> {
  return {
    'sessions:savePicture': async (id, itemId) => {
      const picture = (await deps.host('sessions:picture', [text(id, 'session id'), text(itemId, 'item id')])) as { dataUrl?: unknown }
      const { ext, bytes } = decodePictureUrl(picture?.dataUrl)
      const target = await deps.saveDialog(`picture.${ext}`, { name: ext.toUpperCase(), extensions: [ext] })
      if (target === undefined) return { saved: false, path: null }
      await deps.writeFile(target, bytes)
      return { saved: true, path: target }
    },
    'archive:saveExport': async (sessionId) => {
      const id = text(sessionId, 'session id')
      const markdown = await deps.host('archive:exportMarkdown', [id])
      if (typeof markdown !== 'string') throw new Error('The host sent no export.')
      const target = await deps.saveDialog(`session-${id.slice(0, 8)}.md`, { name: 'Markdown', extensions: ['md'] }, EXPORT_SECRETS_NOTE)
      if (target === undefined) return { saved: false, path: null }
      await deps.writeFile(target, markdown, { mode: 0o600 })
      return { saved: true, path: target }
    },
    'git:openDiffWindow': async (path) => {
      const asked = text(path, 'path')
      const spaces = (await deps.host('sessions:spaces', [])) as Space[]
      const space = Array.isArray(spaces) ? spaces.find((candidate) => candidate.path === asked) : undefined
      if (space === undefined) throw new Error('Not a space: the path is not in the Spaces list')
      deps.openDiffWindow(asked, space.name, space.branch ?? null)
    }
  }
}
