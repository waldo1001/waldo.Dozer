import { MAX_FRAME_BYTES, type RemoteFrame } from '../../shared/remote'

/** One JSON object per line, UTF-8, ending in `\n` (slice 122, B2.4). */
export function encodeFrame(frame: RemoteFrame): string {
  return JSON.stringify(frame) + '\n'
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isString = (v: unknown): v is string => typeof v === 'string'
const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

/** The frame a line holds, or `null` for an unknown `t` or a field of the wrong type. */
export function parseFrame(line: string): RemoteFrame | null {
  let value: unknown
  try {
    value = JSON.parse(line)
  } catch {
    return null
  }
  if (!isObject(value)) return null
  switch (value['t']) {
    case 'hello':
      return typeof value['protocol'] === 'number' && isString(value['appVersion']) && isString(value['name']) && typeof value['testCopy'] === 'boolean' ? (value as RemoteFrame) : null
    case 'refused':
      return (value['reason'] === 'versions differ' || value['reason'] === 'too many clients' || value['reason'] === 'test copy') && isString(value['appVersion']) ? (value as RemoteFrame) : null
    case 'invoke':
      return isId(value['id']) && isString(value['channel']) && Array.isArray(value['args']) ? (value as RemoteFrame) : null
    case 'result':
      if (!isId(value['id'])) return null
      return value['ok'] === true || (value['ok'] === false && isString(value['error'])) ? (value as RemoteFrame) : null
    case 'result-part': {
      const seq = value['seq']
      const total = value['total']
      return isId(value['id']) && isId(seq) && isId(total) && seq >= 0 && seq < total && isString(value['data']) ? (value as RemoteFrame) : null
    }
    case 'event':
      return isString(value['event']) ? (value as RemoteFrame) : null
    case 'ping':
      return { t: 'ping' }
    case 'bye':
      return value['reason'] === 'host quit' || value['reason'] === 'slow client' ? (value as RemoteFrame) : null
    default:
      return null
  }
}

/**
 * Splits a byte stream into frames. A line longer than `MAX_FRAME_BYTES` is `frame too large` (reported as soon as the line is
 * known to be too long, without waiting for its end); an unknown or malformed line is `bad frame`. After either, the decoder
 * delivers nothing more: the caller closes the connection.
 */
export function createFrameDecoder(
  onFrame: (frame: RemoteFrame) => void,
  onBad: (reason: 'frame too large' | 'bad frame') => void
): { push(chunk: Buffer): void } {
  let pending: Buffer[] = []
  let pendingBytes = 0
  let dead = false
  const fail = (reason: 'frame too large' | 'bad frame'): void => {
    dead = true
    pending = []
    pendingBytes = 0
    onBad(reason)
  }
  const line = (bytes: Buffer): void => {
    if (bytes.length > MAX_FRAME_BYTES) return fail('frame too large')
    const frame = parseFrame(bytes.toString('utf8'))
    if (frame === null) return fail('bad frame')
    onFrame(frame)
  }
  return {
    push(chunk) {
      let rest = chunk
      while (!dead && rest.length > 0) {
        const nl = rest.indexOf(0x0a)
        if (nl === -1) {
          pending.push(rest)
          pendingBytes += rest.length
          if (pendingBytes > MAX_FRAME_BYTES) fail('frame too large')
          return
        }
        const head = rest.subarray(0, nl)
        rest = rest.subarray(nl + 1)
        const bytes = pending.length > 0 ? Buffer.concat([...pending, head]) : head
        pending = []
        pendingBytes = 0
        line(bytes)
      }
    }
  }
}
