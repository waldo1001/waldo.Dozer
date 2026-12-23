import { isAbsolute } from 'node:path'
import { CODEX_MODES, COPILOT_MODES, PERMISSION_MODES, type AttachmentKind, type CodexMode, type CopilotMode, type FileAttachment, type NewChatRequest, type NewSessionRequest, type PermissionAnswer, type PermissionMode, type SendAttachment } from '../../shared/contracts'

/** The renderer is untrusted input: every argument of api.sessions.* passes through here before it reaches the manager. */

/** Decision 47: 5 MB per attachment; a data URL is about 4/3 of the file plus its header. */
export const MAX_ATTACHMENT_DATA_URL_LENGTH = Math.ceil((5 * 1024 * 1024 * 4) / 3) + 256
const MAX_TEXT_LENGTH = 1_000_000
const MAX_ATTACHMENTS = 20

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseId(value: unknown, what = 'id'): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) throw new Error(`Invalid ${what}`)
  return value
}

/** Slice 21a: a list of at most `max` session ids (the sessions on screen), each valid by `parseId`. */
export function parseIdList(value: unknown, max = 8, what = 'session ids'): string[] {
  if (!Array.isArray(value) || value.length > max) throw new Error(`Invalid ${what}`)
  return value.map((item) => {
    try {
      return parseId(item)
    } catch {
      throw new Error(`Invalid ${what}`)
    }
  })
}

export function parseText(value: unknown, what = 'text'): string {
  if (typeof value !== 'string' || value.length > MAX_TEXT_LENGTH) throw new Error(`Invalid ${what}`)
  return value
}

export function parseMode(value: unknown): PermissionMode {
  if (typeof value !== 'string' || !(PERMISSION_MODES as readonly string[]).includes(value)) throw new Error('Invalid permission mode')
  return value as PermissionMode
}

/** Slice 68 (B6.5): the mode of a Codex session. */
export function parseCodexMode(value: unknown): CodexMode {
  if (typeof value !== 'string' || !(CODEX_MODES as readonly string[]).includes(value)) throw new Error('Unknown Codex mode.')
  return value as CodexMode
}

/** Slice 74a (B6.5): the mode of a Copilot session. */
export function parseCopilotMode(value: unknown): CopilotMode {
  if (typeof value !== 'string' || !(COPILOT_MODES as readonly string[]).includes(value)) throw new Error('Unknown Copilot mode.')
  return value as CopilotMode
}

/** Slice 68 (B6.5): the reasoning effort of a Codex session or chat: null (the model's default) or 1-20 lowercase letters. */
export function parseEffort(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || !/^[a-z]{1,20}$/.test(value)) throw new Error('Unknown effort.')
  return value
}

const ATTACHMENT_KINDS: readonly AttachmentKind[] = ['image', 'pdf', 'text', 'other']

function parseDataUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('data:')) throw new Error('Attachments must be data URLs')
  if (value.length > MAX_ATTACHMENT_DATA_URL_LENGTH) throw new Error('An attachment is larger than 5 MB')
  return value
}

function parseFileAttachment(item: Record<string, unknown>, isGranted: (path: string) => boolean): FileAttachment {
  const name = item['name']
  const kind = item['kind']
  if (typeof name !== 'string' || name.length === 0 || name.length > 500) throw new Error('Invalid attachment name')
  if (typeof kind !== 'string' || !(ATTACHMENT_KINDS as readonly string[]).includes(kind)) throw new Error('Invalid attachment kind')
  const file: FileAttachment = { name, kind: kind as AttachmentKind }
  if (item['path'] !== undefined) {
    const path = item['path']
    if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('An attachment path must be absolute')
    // Decision 79: main reads only files the user picked (or dropped and handed over as data).
    if (!isGranted(path)) throw new Error('That file was not picked')
    file.path = path
  } else if (item['dataUrl'] !== undefined) {
    file.dataUrl = parseDataUrl(item['dataUrl'])
  } else {
    throw new Error('An attachment needs a path or a data URL')
  }
  return file
}

/**
 * Old form: bare data URL strings. New form (decision 79): `{ path | dataUrl, name, kind }`. A path is accepted only
 * when `isGranted` says the picker handed it out; without a check no path is accepted.
 */
export function parseAttachments(value: unknown, isGranted: (path: string) => boolean = () => false): SendAttachment[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.length > MAX_ATTACHMENTS) throw new Error('Invalid attachments')
  return value.map((item): SendAttachment => (isObject(item) ? parseFileAttachment(item, isGranted) : parseDataUrl(item)))
}

export function parseNewSessionRequest(value: unknown, isGranted?: (path: string) => boolean): NewSessionRequest {
  if (!isObject(value)) throw new Error('Invalid session request')
  const projectPath = parseText(value['projectPath'], 'project path')
  if (!isAbsolute(projectPath)) throw new Error('The project path must be absolute')
  const request: NewSessionRequest = {
    profileId: parseId(value['profileId'], 'profile id'),
    projectPath
  }
  if (value['firstMessage'] !== undefined) request.firstMessage = parseText(value['firstMessage'], 'first message')
  const attachments = parseAttachments(value['attachments'], isGranted)
  if (attachments.length > 0) request.attachments = attachments
  if (value['model'] !== undefined) request.model = parseId(value['model'], 'model')
  if (value['permissionMode'] !== undefined) request.permissionMode = parseMode(value['permissionMode'])
  if (value['resumeSessionId'] !== undefined) request.resumeSessionId = parseId(value['resumeSessionId'], 'session id')
  if (value['accountId'] !== undefined) request.accountId = parseId(value['accountId'], 'account id')
  if (value['codexMode'] !== undefined) request.codexMode = parseCodexMode(value['codexMode'])
  if (value['effort'] !== undefined) request.effort = parseEffort(value['effort'])
  if (value['copilotMode'] !== undefined) request.copilotMode = parseCopilotMode(value['copilotMode'])
  return request
}

/** Slice 45: a chat has an account and nothing else of a session's identity. Unknown keys (a profile, a folder) are dropped, never passed on. */
export function parseNewChatRequest(value: unknown, isGranted?: (path: string) => boolean): NewChatRequest {
  if (!isObject(value)) throw new Error('Invalid chat request')
  const request: NewChatRequest = { accountId: parseId(value['accountId'], 'account id') }
  if (value['firstMessage'] !== undefined) request.firstMessage = parseText(value['firstMessage'], 'first message')
  const attachments = parseAttachments(value['attachments'], isGranted)
  if (attachments.length > 0) request.attachments = attachments
  if (value['model'] !== undefined) request.model = parseId(value['model'], 'model')
  if (value['resumeSessionId'] !== undefined) request.resumeSessionId = parseId(value['resumeSessionId'], 'session id')
  if (value['effort'] !== undefined) request.effort = parseEffort(value['effort'])
  return request
}

export function parseAnswer(value: unknown): PermissionAnswer {
  if (!isObject(value)) throw new Error('Invalid answer')
  switch (value['kind']) {
    case 'allow_once':
    case 'allow_session':
    case 'allow_always': // slice 111
    case 'allow_everything': // slice 201
    case 'allow_space': // slice 212
      return { kind: value['kind'] }
    case 'deny':
      if (value['note'] !== undefined && typeof value['note'] !== 'string') throw new Error('Invalid answer')
      return value['note'] === undefined ? { kind: 'deny' } : { kind: 'deny', note: value['note'] }
    case 'answer':
      if (!isObject(value['updatedInput'])) throw new Error('Invalid answer')
      return { kind: 'answer', updatedInput: value['updatedInput'] }
    case 'stop': // slice 68: Codex cards only (the manager refuses it for any other request)
      return { kind: 'stop' }
    default:
      throw new Error('Invalid answer')
  }
}
