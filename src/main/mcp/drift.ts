import type { McpServerDrift } from '../../shared/contracts'
import { serverHasSecrets } from './secrets'

export interface DriftSource {
  id: string
  servers: Record<string, unknown>
}

/** Pure. For every server name found in any source: where it is, where it is not. Sorted by name; never carries values. */
export function computeDrift(sources: DriftSource[]): McpServerDrift[] {
  const names = new Set<string>()
  for (const source of sources) for (const name of Object.keys(source.servers)) names.add(name)
  return [...names]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((name) => {
      const holders = sources.filter((s) => Object.prototype.hasOwnProperty.call(s.servers, name))
      return {
        name,
        presentIn: holders.map((s) => s.id),
        missingIn: sources.filter((s) => !holders.includes(s)).map((s) => s.id),
        hasSecrets: holders.some((s) => serverHasSecrets(s.servers[name]))
      }
    })
}
