import { fromWire, toWire } from '../../shared/sessionLinks'
import { LINK_CALL_PREFIX, LINK_CALL_TIMEOUT_MS, LINK_METHODS, type LinkMethod, type RemoteLinksPort } from '../../shared/remoteLinks'
import { RESULT_PART_BYTES, type RemoteFrame } from '../../shared/remote'
import { resolvePeers, type PeerSource } from './peers'
import { encodeFrame } from './frames'

/** Slice 258a (B3): the two ends of a link call, on top of whatever connection carries it. Pure. */

const NOT_AVAILABLE = 'Not available from another computer.'
const CLASH_REPLY = { text: 'This computer cannot tell your computer apart from another one with the same name.', isError: true }
/** The fields of a payload or an answer that hold text a session reads: their links cross with the names of B1.7. */
const TEXT_KEYS: ReadonlySet<string> = new Set(['text', 'message', 'prompt', 'title'])

export const switchOffText = (name: string): string =>
  `${name} does not let other computers reach its sessions. Turn on "Let sessions on my other computers reach sessions here" in its Settings.`

function mapTexts(value: unknown, change: (text: string) => string): unknown {
  if (Array.isArray(value)) return value.map((v) => mapTexts(v, change))
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, typeof v === 'string' && TEXT_KEYS.has(key) ? change(v) : mapTexts(v, change)]))
}

export const outgoing = (value: unknown, peer: string): unknown => mapTexts(value, (text) => toWire(text, peer))
export const incoming = (value: unknown, peer: string): unknown => mapTexts(value, (text) => fromWire(text, peer))

export interface LinkServerDeps {
  /** The name under which a call of this connection is served (B2.6); null for a clash. */
  nameOf(sourceKey: string): string | null
  /** The switch `remoteLinks` (B3.7). */
  enabled(): boolean
  serve(from: string, method: LinkMethod, payload: unknown): Promise<unknown>
}

const isMethod = (method: string): method is LinkMethod => (LINK_METHODS as readonly string[]).includes(method)

/** The answer to an incoming call, on the host side and on the client side alike. */
export function createLinkServer(deps: LinkServerDeps): (sourceKey: string, method: string, payload: unknown) => Promise<unknown> {
  return async (sourceKey, method, payload) => {
    if (!isMethod(method)) throw new Error(NOT_AVAILABLE)
    // Notices for sends made earlier still arrive with the switch off (P20, rule 11).
    if (method !== 'notices' && !deps.enabled()) return { off: true }
    const from = deps.nameOf(sourceKey)
    if (from === null) return CLASH_REPLY
    return outgoing(await deps.serve(from, method, incoming(payload, from)), from)
  }
}

export interface RemoteLinksDeps {
  /** Every live connection that carries link calls. */
  sources(): PeerSource[]
  /** The Remote hosts entries, in the order of Settings. */
  entries(): Array<{ id: string; name: string }>
  send(sourceKey: string, method: LinkMethod, payload: unknown): Promise<unknown>
  setTimer(fn: () => void, ms: number): () => void
}

export interface RemoteLinks extends RemoteLinksPort {
  nameOf(sourceKey: string): string | null
  /** A connection came or went: the listeners of `onUp` are told of the computers that became reachable or whose connection changed (B4.8). */
  refresh(): void
}

export function createRemoteLinks(deps: RemoteLinksDeps): RemoteLinks {
  const listeners = new Set<(name: string) => void>()
  /** Per reachable computer (lower-cased name), the connection in use: its source key and `since`. */
  let up = new Map<string, string>()
  const resolve = (): ReturnType<typeof resolvePeers> => resolvePeers(deps.sources(), deps.entries())

  function withTimeout(promise: Promise<unknown>, name: string): Promise<unknown> {
    return new Promise((done, fail) => {
      const cancel = deps.setTimer(() => fail(new Error(`${name} did not answer.`)), LINK_CALL_TIMEOUT_MS)
      promise.then(
        (value) => {
          cancel()
          done(value)
        },
        (error: unknown) => {
          cancel()
          fail(error)
        }
      )
    })
  }

  return {
    computers: () => resolve().computers,
    find: (name) => resolve().reachable.get(name.toLowerCase())?.name ?? null,

    async call(name, method, payload) {
      const source = resolve().reachable.get(name.toLowerCase())
      if (source === undefined) throw new Error(`No computer called "${name}" is connected. Call list_sessions to see the connected computers.`)
      const value = await withTimeout(deps.send(source.key, method, outgoing(payload, source.name)), source.name)
      if (typeof value === 'object' && value !== null && (value as { off?: unknown }).off === true) throw new Error(switchOffText(source.name))
      return incoming(value, source.name)
    },

    onUp(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    nameOf(sourceKey) {
      const name = resolve().nameOf(sourceKey)
      if (name !== null) return name
      // A connection to an entry can call before it is live (its list is still on the way): it is that entry, never a clash.
      return deps.entries().find((e) => `entry:${e.id}` === sourceKey)?.name ?? null
    },

    refresh() {
      const { reachable } = resolve()
      const inUse = (s: PeerSource): string => `${s.key}|${s.since}`
      const fresh = [...reachable].filter(([key, s]) => up.get(key) !== inUse(s)).map(([, s]) => s.name)
      up = new Map([...reachable].map(([key, s]) => [key, inUse(s)]))
      for (const name of fresh) for (const listener of [...listeners]) listener(name)
    }
  }
}

/** B3.4, B3.6: the `result` a client writes for an `invoke` of its host. Only `links:` channels run; an answer over 1 MiB is an error. */
export async function answerLinkInvoke(
  frame: Extract<RemoteFrame, { t: 'invoke' }>,
  onLinkCall: ((method: string, payload: unknown) => Promise<unknown>) | undefined
): Promise<string> {
  const failed = (error: string): string => encodeFrame({ t: 'result', id: frame.id, ok: false, error })
  if (!frame.channel.startsWith(LINK_CALL_PREFIX) || onLinkCall === undefined) return failed(NOT_AVAILABLE)
  try {
    const value = await onLinkCall(frame.channel.slice(LINK_CALL_PREFIX.length), frame.args[0])
    const line = encodeFrame({ t: 'result', id: frame.id, ok: true, value })
    return Buffer.byteLength(line) > RESULT_PART_BYTES ? failed('The answer is too large.') : line
  } catch (error) {
    return failed(error instanceof Error ? error.message : String(error))
  }
}
