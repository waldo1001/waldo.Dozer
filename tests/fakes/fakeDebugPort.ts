import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'

/** What the page does at one read: an answer with its text (or without one, as while it has no body), no answer at all, or no page yet. */
export type FakeRead = { text?: string } | 'silent' | 'no page'

/**
 * A fake of the app's remote debugging port on 127.0.0.1 and a free port: `/json` with one page target and a WebSocket that answers
 * `Runtime.evaluate`. `answer` gets the number of the read, from 1; `reads()` is how many there were.
 */
export async function fakeDebugPort(answer: (read: number) => FakeRead): Promise<{ port: number; reads(): number; stop(): Promise<void> }> {
  let reads = 0
  let now: FakeRead = 'no page'
  const sockets = new Set<Duplex>()
  const server = createServer((_request, response) => {
    now = answer(++reads)
    const page = { type: 'page', webSocketDebuggerUrl: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/page` }
    response.setHeader('content-type', 'application/json')
    response.end(JSON.stringify(now === 'no page' ? [] : [page]))
  })
  server.on('upgrade', (request, socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    socket.on('error', () => undefined)
    const accept = createHash('sha1').update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`)
    // The client sends one text frame (its one request) and later a close frame; the low four bits of the first byte tell them apart.
    socket.on('data', (frame: Buffer) => {
      if (((frame[0] ?? 0) & 0x0f) !== 1) return void socket.end(Buffer.from([0x88, 0]))
      if (typeof now === 'string') return
      const body = Buffer.from(JSON.stringify({ id: 1, result: { result: { type: 'string', value: now.text } } }))
      if (body.length > 125) throw new Error('the fake sends short texts only')
      socket.write(Buffer.concat([Buffer.from([0x81, body.length]), body]))
    })
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  return {
    port: (server.address() as AddressInfo).port,
    reads: () => reads,
    stop: () => {
      for (const socket of sockets) socket.destroy()
      server.closeAllConnections()
      return new Promise((done) => server.close(() => done()))
    }
  }
}
