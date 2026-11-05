import type { ArchiveSearchQuery } from '../../../shared/contracts'

/** The renderer is untrusted input: `api.archive.search` passes through here before it reaches the database. */

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

function optionalString(value: unknown, what: string, max = 1000): string | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'string' || value.length > max) throw new Error(`Invalid ${what}`)
  return value
}

function optionalInt(value: unknown, what: string, max: number): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) throw new Error(`Invalid ${what}`)
  return value
}

export function parseSearchQuery(value: unknown): ArchiveSearchQuery {
  if (!isObject(value)) throw new Error('Invalid search query')
  const text = value['text']
  if (typeof text !== 'string' || text.length > 2000) throw new Error('Invalid search text')
  const query: ArchiveSearchQuery = { text }
  const profileIds = value['profileIds']
  if (profileIds !== undefined && profileIds !== null) {
    if (!Array.isArray(profileIds) || profileIds.length > 100 || profileIds.some((id) => typeof id !== 'string' || id.length > 200)) {
      throw new Error('Invalid profile ids')
    }
    query.profileIds = profileIds as string[]
  }
  const accountIds = value['accountIds']
  if (accountIds !== undefined && accountIds !== null) {
    if (!Array.isArray(accountIds) || accountIds.length > 100 || accountIds.some((id) => typeof id !== 'string' || id.length === 0 || id.length > 200)) {
      throw new Error('Invalid account ids')
    }
    query.accountIds = accountIds as string[]
  }
  const sessionIds = value['sessionIds']
  if (sessionIds !== undefined && sessionIds !== null) {
    if (!Array.isArray(sessionIds) || sessionIds.length > 100 || sessionIds.some((id) => typeof id !== 'string' || id.length === 0 || id.length > 200)) {
      throw new Error('Invalid session ids')
    }
    query.sessionIds = sessionIds as string[]
  }
  const projectPath = optionalString(value['projectPath'], 'project path', 4000)
  if (projectPath !== undefined) query.projectPath = projectPath
  const alsoProjectPaths = value['alsoProjectPaths']
  if (alsoProjectPaths !== undefined && alsoProjectPaths !== null) {
    if (!Array.isArray(alsoProjectPaths) || alsoProjectPaths.length > 500 || alsoProjectPaths.some((p) => typeof p !== 'string' || p.length === 0 || p.length > 4000)) {
      throw new Error('Invalid project paths')
    }
    query.alsoProjectPaths = alsoProjectPaths as string[]
  }
  const from = optionalString(value['from'], 'from date', 64)
  if (from !== undefined) query.from = from
  const to = optionalString(value['to'], 'to date', 64)
  if (to !== undefined) query.to = to
  const limit = optionalInt(value['limit'], 'limit', 500)
  if (limit !== undefined) query.limit = limit
  const offset = optionalInt(value['offset'], 'offset', 1_000_000)
  if (offset !== undefined) query.offset = offset
  return query
}
