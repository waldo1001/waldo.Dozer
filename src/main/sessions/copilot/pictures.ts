import { createHash, randomBytes } from 'node:crypto'
import * as fs from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { imageMediaType } from '../../../shared/attachmentKinds'
import type { ChatEvent } from '../../../shared/contracts'
import { SESSION_DIR } from '../../archive/copy/copilotLayout'
import { log } from '../../platform/log'
import { renameWithRetry } from '../../platform/renameRetry'
import { MAX_PICTURE_BYTES, pictureSize } from '../codex/pictures'
import type { CopilotEvent } from './translate'

/**
 * Slice 85a (P1 to P11): the pictures a Copilot session makes. Copilot sends the bytes inline (a `session.binary_asset`, and/or the result of the
 * `image_generation` tool); Claunes writes them itself into `<CLAUNES_HOME>/pictures/<account id>/<Copilot session id>/<sha256>.<ext>`, never into a
 * Copilot home (decisions 62, 63), and shows them through the generic picture route. No base64 ever goes into a `ChatEvent`, the log or IPC.
 */

/** P5 [inferred] from the runtime's strings: the name of the image generation tool; the `picture asset` log line lets M1 confirm it. */
export const IMAGE_TOOL = 'image_generation'
/** P11: the longest base64 text that can decode to `MAX_PICTURE_BYTES` (4 * ceil(20 MiB / 3)); anything longer is refused unread. */
export const MAX_PICTURE_BASE64 = 27_962_028
export const PICTURE_ID = /^[0-9a-f]{64}$/
const HEAD_BYTES = 262_144
const EXT: Record<string, 'png' | 'jpg' | 'webp'> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

export const unshownText = (reason: string): string => `Copilot made a picture that cannot be shown: ${reason}.`
const TOO_BIG = 'it is larger than 20 MB'
const NOT_A_PICTURE = 'it is not a PNG, JPEG or WebP picture'
const NOT_SAVED = 'it could not be saved'

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const nonEmpty = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null)

/** B2.4: `<root>/<session id>` for a plain session id (80a's `SESSION_DIR`), else null. */
export function copilotPictureDir(root: string, copilotSessionId: string | null | undefined): string | null {
  return typeof copilotSessionId === 'string' && SESSION_DIR.test(copilotSessionId) ? join(root, copilotSessionId) : null
}

/**
 * B2.4 (P4): writes `<dir>/<pictureId>.<ext>` and returns the final path; throws on any failure. `dir` must lie inside `root` and, after the folders are
 * made (0700), its real path inside the real path of `root` (a link on the way is refused). A regular file that already has the name is kept as it is
 * (content-addressed); anything else of that name is refused. Else the bytes go to a temp file (flag `wx`, 0600) and are renamed. A temp file left by a
 * crash stays (no deletes) and is never read.
 */
export function storeCopilotPicture(root: string, dir: string, pictureId: string, ext: 'png' | 'jpg' | 'webp', bytes: Buffer): string {
  if (!PICTURE_ID.test(pictureId) || !['png', 'jpg', 'webp'].includes(ext)) throw new Error('bad picture id')
  const base = resolve(root)
  const target = resolve(dir)
  if (!target.startsWith(base + sep)) throw new Error('outside the pictures folder')
  fs.mkdirSync(base, { recursive: true, mode: 0o700 })
  fs.mkdirSync(target, { recursive: true, mode: 0o700 })
  const realRoot = fs.realpathSync(base)
  const realDir = fs.realpathSync(target)
  if (!realDir.startsWith(realRoot + sep)) throw new Error('outside the pictures folder')
  const name = `${pictureId}.${ext}`
  const final = join(realDir, name)
  try {
    if (fs.lstatSync(final).isFile()) return join(target, name)
    throw new Error('not a regular file')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const temp = join(realDir, `.${name}.${process.pid}-${randomBytes(4).toString('hex')}.tmp`)
  fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 })
  renameWithRetry(temp, final)
  return join(target, name)
}

export interface CopilotPictureSink {
  /** The chat events one session event gives: a picture or a notice, else none. `at` is the time stamp the event gets. */
  observe(event: CopilotEvent, at: string): ChatEvent[]
}

interface ImageCall {
  toolCallId: string
  prompt: string | null
}

/**
 * B2: one sink per session lifetime (a runner, one history read, one archive replay). It sees every event in order and never keeps base64 past the
 * event it came in. `dir` is the session's folder (null while there is no session id yet); `root` the account's picture folder.
 */
export function createCopilotPictures(deps: { dir: () => string | null; root: string; now?: () => Date; write?: typeof storeCopilotPicture }): CopilotPictureSink {
  const write = deps.write ?? storeCopilotPicture
  const inputs = new Set<string>() // asset ids of the user's own attachments
  const seen = new Set<string>() // asset ids met so far
  const shown = new Set<string>() // picture ids already emitted
  const refusedCalls = new Set<string>() // calls whose candidate was refused: not tried again through the other carrier
  let imageCall: ImageCall | null = null
  let lastTool: string | null = null

  interface Result {
    event?: ChatEvent
    shown: boolean
    reason?: string
    bytes?: number
  }

  /** B2.3 to B2.6 for one candidate's base64 text. */
  function candidate(data: string, caption: string | null, at: string): Result {
    const notice = (reason: string): Result => ({ shown: false, reason, event: { type: 'notice', level: 'warning', text: unshownText(reason), at } })
    if (data.length > MAX_PICTURE_BASE64) return notice(TOO_BIG)
    const bytes = Buffer.from(data, 'base64')
    if (bytes.length > MAX_PICTURE_BYTES) return notice(TOO_BIG)
    const mime = bytes.length === 0 ? null : imageMediaType(bytes.subarray(0, 16))
    const ext = mime ? EXT[mime] : undefined
    if (!ext) return notice(NOT_A_PICTURE)
    const pictureId = createHash('sha256').update(bytes).digest('hex')
    if (shown.has(pictureId)) return { shown: false, reason: 'already shown', bytes: bytes.length }
    const folder = deps.dir()
    if (folder === null) return { ...notice(NOT_SAVED), bytes: bytes.length }
    try {
      write(deps.root, folder, pictureId, ext, bytes)
    } catch {
      return { ...notice(NOT_SAVED), bytes: bytes.length }
    }
    shown.add(pictureId)
    const size = pictureSize(bytes.subarray(0, HEAD_BYTES))
    const stamp = at || (deps.now ?? ((): Date => new Date()))().toISOString()
    return { shown: true, bytes: bytes.length, event: { type: 'copilot_picture', pictureId, bytes: bytes.length, width: size?.width ?? null, height: size?.height ?? null, prompt: caption, at: stamp } }
  }

  /** B2.7: never `data`, `description`, the prompt or a path. */
  const logAsset = (type: unknown, mimeType: unknown, byteLength: number | null, result: { shown: boolean; reason?: string }): void => {
    log('info', 'copilot', 'picture asset', {
      type: typeof type === 'string' ? type : null,
      mimeType: typeof mimeType === 'string' ? mimeType : null,
      byteLength,
      toolName: lastTool,
      shown: result.shown,
      ...(result.reason !== undefined ? { reason: result.reason } : {})
    })
  }

  return {
    observe(event, at) {
      const data = isObject(event.data) ? event.data : {}
      switch (event.type) {
        case 'user.message': {
          imageCall = null
          lastTool = null
          if (Array.isArray(data['attachments'])) {
            for (const attachment of data['attachments']) {
              const id = isObject(attachment) ? attachment['assetId'] : undefined
              if (typeof id === 'string') {
                inputs.add(id)
                seen.add(id)
              }
            }
          }
          return []
        }
        case 'tool.execution_start': {
          const name = typeof data['toolName'] === 'string' ? data['toolName'] : null
          lastTool = name
          if (name === IMAGE_TOOL) imageCall = { toolCallId: typeof data['toolCallId'] === 'string' ? data['toolCallId'] : '', prompt: nonEmpty(isObject(data['arguments']) ? data['arguments']['prompt'] : undefined) }
          return []
        }
        case 'session.binary_asset': {
          const assetId = typeof data['assetId'] === 'string' ? data['assetId'] : null
          const known = assetId !== null && seen.has(assetId)
          if (assetId !== null) seen.add(assetId)
          const declared = typeof data['byteLength'] === 'number' ? data['byteLength'] : null
          const raw = data['data']
          if (data['type'] !== 'image' || typeof raw !== 'string') {
            logAsset(data['type'], data['mimeType'], declared, { shown: false, reason: 'not an image' })
            return []
          }
          if (!imageCall || known) {
            logAsset(data['type'], data['mimeType'], declared, { shown: false, reason: known ? 'an attachment or an asset met before' : 'no image generation call' })
            return []
          }
          const call: ImageCall = imageCall
          const result = candidate(raw, call.prompt ?? nonEmpty(data['description']), at)
          if (result.event?.type === 'notice') refusedCalls.add(call.toolCallId)
          logAsset(data['type'], data['mimeType'], result.bytes ?? declared, result)
          return result.event ? [result.event] : []
        }
        case 'tool.execution_complete': {
          const call = imageCall
          if (!call || data['toolCallId'] !== call.toolCallId || data['success'] !== true || refusedCalls.has(call.toolCallId)) return []
          const result = isObject(data['result']) ? data['result'] : {}
          const out: ChatEvent[] = []
          for (const key of ['contents', 'binaryResultsForLlm']) {
            const entries = result[key]
            if (!Array.isArray(entries)) continue
            for (const entry of entries) {
              if (!isObject(entry) || entry['type'] !== 'image' || typeof entry['data'] !== 'string') continue
              const outcome = candidate(entry['data'], call.prompt ?? nonEmpty(entry['description']), at)
              if (outcome.event?.type === 'notice') refusedCalls.add(call.toolCallId)
              logAsset(entry['type'], entry['mimeType'], outcome.bytes ?? null, outcome)
              if (outcome.event) out.push(outcome.event)
            }
          }
          return out
        }
        default:
          return []
      }
    }
  }
}
