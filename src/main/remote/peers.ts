import type { LinkComputer } from '../../shared/remoteLinks'

/** Slice 258a (B2): which computers the live connections reach, and under which name. Pure. */
export interface PeerSource {
  key: string
  /** `entry`: the connection to a Remote hosts entry; `client`: a computer connected to this one's host socket. */
  kind: 'entry' | 'client'
  name: string
  announced: string
  since: number
}

/**
 * B4.9 (decision 2817): the name another computer announced, as it is kept: no control characters, line or paragraph separators, bidi controls
 * (slice 258d, B7.6) or lone surrogates (`encodeURIComponent` throws on one), trimmed, at most 40 code points; `Unnamed computer` when nothing is left.
 */
export function cleanComputerName(name: unknown): string {
  const text = typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]|\p{Cs}/gu, '').trim() : ''
  return Array.from(text).slice(0, 40).join('') || 'Unnamed computer'
}

export function resolvePeers(
  sources: readonly PeerSource[],
  entries: readonly { name: string }[]
): {
  reachable: Map<string, PeerSource> // key: lower-cased name
  computers: LinkComputer[]
  nameOf(sourceKey: string): string | null
} {
  const lower = (name: string): string => name.toLowerCase()
  const reachable = new Map<string, PeerSource>()
  const names = new Map<string, string | null>()
  /** announced (lower-cased) to the name its computer is reached by; null for a clash. */
  const announced = new Map<string, string | null>()
  const entryNames = new Map(entries.map((e) => [lower(e.name), e.name]))
  const clashes: string[] = []

  for (const source of sources) {
    if (source.kind !== 'entry') continue
    if (!reachable.has(lower(source.name))) reachable.set(lower(source.name), source)
    names.set(source.key, source.name)
    announced.set(lower(source.announced), source.name)
  }
  // Newest first (decision 2819): a computer that connected again is reached over its new connection, whether or not the old one dropped.
  // Of two with the same `since`, the later one in the list.
  for (const source of sources.filter((s) => s.kind === 'client').reverse().sort((a, b) => b.since - a.since)) {
    const same = announced.get(lower(source.announced))
    if (same !== undefined) {
      names.set(source.key, same)
    } else if (reachable.has(lower(source.name))) {
      clashes.push(source.name)
      names.set(source.key, null)
      announced.set(lower(source.announced), null)
    } else {
      const name = entryNames.get(lower(source.name)) ?? source.name
      reachable.set(lower(name), { ...source, name })
      names.set(source.key, name)
      announced.set(lower(source.announced), name)
    }
  }

  const computers: LinkComputer[] = entries.map((e) => ({ name: e.name, connected: reachable.has(lower(e.name)), note: null }))
  const others = [...reachable.entries()].filter(([key]) => !entryNames.has(key)).map(([, s]) => s.name)
  for (const name of others.sort((a, b) => a.localeCompare(b))) computers.push({ name, connected: true, note: null })
  for (const name of clashes) computers.push({ name, connected: false, note: `Two connected computers are called "${name}". Only the first can be reached.` })

  return { reachable, computers, nameOf: (key) => names.get(key) ?? null }
}
