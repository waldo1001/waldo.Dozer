import { isAbsolute } from 'node:path'
import { PERMISSION_MODES, type NewSessionRequest, type PermissionAnswer, type PermissionMode } from '../../shared/contracts'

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

export function parseText(value: unknown, what = 'text'): string {
  if (typeof value !== 'string' || value.length > MAX_TEXT_LENGTH) throw new Error(`Invalid ${what}`)
  return value
}

export function parseMode(value: unknown): PermissionMode {
  if (typeof value !== 'string' || !(PERMISSION_MODES as readonly string[]).includes(value)) throw new Error('Invalid permission mode')
  return value as PermissionMode
}

export function parseAttachments(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.length > MAX_ATTACHMENTS) throw new Error('Invalid attachments')
  return value.map((item) => {
    if (typeof item !== 'string' || !item.startsWith('data:')) throw new Error('Attachments must be data URLs')
    if (item.length > MAX_ATTACHMENT_DATA_URL_LENGTH) throw new Error('An attachment is larger than 5 MB')
    return item
  })
}

export function parseNewSessionRequest(value: unknown): NewSessionRequest {
  if (!isObject(value)) throw new Error('Invalid session request')
  const projectPath = parseText(value['projectPath'], 'project path')
  if (!isAbsolute(projectPath)) throw new Error('The project path must be absolute')
  const request: NewSessionRequest = {
    profileId: parseId(value['profileId'], 'profile id'),
    projectPath
  }
  if (value['firstMessage'] !== undefined) request.firstMessage = parseText(value['firstMessage'], 'first message')
  const attachments = parseAttachments(value['attachments'])
  if (attachments.length > 0) request.attachments = attachments
  if (value['model'] !== undefined) request.model = parseId(value['model'], 'model')
  if (value['permissionMode'] !== undefined) request.permissionMode = parseMode(value['permissionMode'])
  if (value['resumeSessionId'] !== undefined) request.resumeSessionId = parseId(value['resumeSessionId'], 'session id')
  if (value['accountId'] !== undefined) request.accountId = parseId(value['accountId'], 'account id')
  return request
}

export function parseAnswer(value: unknown): PermissionAnswer {
  if (!isObject(value)) throw new Error('Invalid answer')
  switch (value['kind']) {
    case 'allow_once':
    case 'allow_session':
      return { kind: value['kind'] }
    case 'deny':
      if (value['note'] !== undefined && typeof value['note'] !== 'string') throw new Error('Invalid answer')
      return value['note'] === undefined ? { kind: 'deny' } : { kind: 'deny', note: value['note'] }
    case 'answer':
      if (!isObject(value['updatedInput'])) throw new Error('Invalid answer')
      return { kind: 'answer', updatedInput: value['updatedInput'] }
    default:
      throw new Error('Invalid answer')
  }
}
