import type { LocalEndpoint } from '../../shared/contracts'
import { ProfileError } from '../profiles/store'

/**
 * Slice 186a (B2, B3): the address, the stored endpoint and the automatic label of a local model account. Pure: no network, no files.
 * The token is never part of a message or a log line here.
 */

const ADDRESS_TEXT = 'The address must look like http://host:port.'
const NAME_MAX = 40 // the account label limit of the profile store
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/

/** Trim and drop trailing slashes; `http:` or `https:`, a host, no path, query, hash or user info. Else throws the address text. */
export function normalizeBaseUrl(input: string): string {
  const text = typeof input === 'string' ? input.trim().replace(/\/+$/, '') : ''
  let url: URL
  try {
    url = new URL(text)
  } catch {
    throw new ProfileError(ADDRESS_TEXT)
  }
  const plain = (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== '' && url.pathname === '/' && url.search === '' && url.hash === '' && url.username === '' && url.password === ''
  // `new URL('http://h?q')` has an empty search only when there was no `?`, so a bare `?` still shows in the text.
  if (!plain || /[?#]/.test(text)) throw new ProfileError(ADDRESS_TEXT)
  return text
}

/** B2.2: the stored endpoint. The address must already be normalized. Throws the text of the first rule that fails. */
export function validateLocalEndpoint(local: LocalEndpoint): void {
  if (typeof local.baseUrl !== 'string' || normalizeBaseUrl(local.baseUrl) !== local.baseUrl) throw new ProfileError(ADDRESS_TEXT)
  if (typeof local.model !== 'string' || local.model.length < 1 || local.model.length > 200 || CONTROL.test(local.model)) throw new ProfileError('Pick a model.')
  if (typeof local.token !== 'string' || local.token.length < 1 || local.token.length > 500 || CONTROL.test(local.token)) throw new ProfileError('The token needs 1 to 500 characters.')
  if (!Number.isInteger(local.contextWindow) || local.contextWindow < 4096 || local.contextWindow > 2000000) throw new ProfileError('The context window must be between 4096 and 2000000 tokens.')
}

/**
 * B3.5 (P12): `<model> @ <host>`, at most 40 characters (the model part is shortened from the end), then ` 2`, ` 3` ... until the label is
 * not in `taken` (compared without case, like the profile store does).
 */
export function labelFor(model: string, host: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((t) => t.toLowerCase()))
  const build = (suffix: string): string => {
    const tail = ` @ ${host}${suffix}`
    const room = NAME_MAX - tail.length
    if (room < 1) return `${model} @ ${host}`.slice(0, NAME_MAX - suffix.length) + suffix // a very long host: the whole label is cut
    return `${model.slice(0, room)}${tail}`
  }
  let label = build('')
  for (let n = 2; lower.has(label.toLowerCase()); n += 1) label = build(` ${n}`)
  return label
}
