import { appSettings } from '../appSettings/instance'
import { log } from '../platform/log'
import { whenChanged, type LinkComputer, type LinkMethod, type LinkReply } from '../../shared/remoteLinks'
import { createLinkServer, createRemoteLinks, type RemoteLinks } from './linkCalls'
import type { PeerSource } from './peers'

/**
 * Slice 258a: the wiring of the link calls. The host, the watch and the attach client register their side here, so this module imports
 * none of them.
 */
export interface LinkSide {
  sources(): PeerSource[]
  send(sourceKey: string, method: LinkMethod, payload: unknown): Promise<unknown>
}

const sides = new Map<string, LinkSide>()
let entries: () => Array<{ id: string; name: string }> = () => []

export function registerLinkSide(id: 'host' | 'watch' | 'client', side: LinkSide): void {
  sides.set(id, side)
}

export function registerLinkEntries(list: () => Array<{ id: string; name: string }>): void {
  entries = list
}

/** B4.8: per entry, the side that carries it and since when; another side is another connection, so it gets a new `since`. */
const carriers = new Map<string, { side: LinkSide; since: number }>()
let carried = 0

/** One source per key: while a switch is in flight the watch and the attach client can both have the same entry. */
function liveSources(): Array<PeerSource & { side: LinkSide }> {
  const found = new Map<string, PeerSource & { side: LinkSide }>()
  for (const side of sides.values()) for (const source of side.sources()) if (!found.has(source.key)) found.set(source.key, { ...source, side })
  return [...found.values()].map((source) => {
    if (source.kind !== 'entry') return source
    let carrier = carriers.get(source.key)
    if (carrier?.side !== source.side) carriers.set(source.key, (carrier = { side: source.side, since: ++carried }))
    return { ...source, since: carrier.since }
  })
}

const links: RemoteLinks = createRemoteLinks({
  sources: liveSources,
  entries: () => entries(),
  send: (sourceKey, method, payload) => {
    const source = liveSources().find((s) => s.key === sourceKey)
    return source ? source.side.send(sourceKey, method, payload) : Promise.reject(new Error('The connection was lost.'))
  },
  setTimer: (fn, ms) => {
    const timer = setTimeout(fn, ms)
    timer.unref()
    return () => clearTimeout(timer)
  }
})

/** What the manager and the link service get (from part 258b on). */
export const remoteLinks = (): RemoteLinks => links

/** Each method answers this until `setLinkServe` (the session manager's module) installs the handlers. */
let serve: (from: string, method: LinkMethod, payload: unknown) => Promise<unknown> = async (): Promise<LinkReply> => ({ text: 'Not available yet.', isError: true })

export function setLinkServe(next: typeof serve): void {
  serve = next
}

/** An incoming link call of the connection `sourceKey` (`entry:<hostId>` or `client:<clientKey>`). */
export const serveLink = createLinkServer({
  nameOf: (sourceKey) => links.nameOf(sourceKey),
  enabled: () => appSettings().remoteLinks,
  serve: (from, method, payload) => serve(from, method, payload)
})

let tell: () => void = () => undefined

/** Slice 258g (B10.7): `listener` gets `computers()` each time the list changes. */
export function onComputersChanged(listener: (list: LinkComputer[]) => void): void {
  tell = whenChanged(() => links.computers(), listener)
}

/** A connection came or went, or the Remote hosts entries changed. */
export function peersChanged(): void {
  try {
    links.refresh()
    tell()
  } catch (error) {
    log('warn', 'remote', 'the computers could not be listed', { error: error instanceof Error ? error.message : String(error) })
  }
}
