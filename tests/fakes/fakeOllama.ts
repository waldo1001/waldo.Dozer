/**
 * Slice 186a: a stand-in for an Ollama server, for tests only. It listens on 127.0.0.1 (a random port, never another address) and answers
 * the two requests Claunes makes of a local model server: `GET /api/tags` and `POST /api/show`. `scripts/fake-ollama.mjs` serves the same
 * answers for the smoke. Nothing here reads a file, a token or the environment.
 *
 * `requests` holds one entry per request: `METHOD path` plus the `Authorization` header value (empty when none), so a test can tell what
 * was sent and with which token.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface FakeOllamaModel {
  name: string
  capabilities: string[]
}
export type FakeOllamaMode = 'ok' | 'forbidden' | 'hang' | 'garbage'
export interface FakeOllama {
  /** `http://127.0.0.1:<port>`. */
  url: string
  close(): Promise<void>
  /** `METHOD path Authorization-value` of every request seen, in order. */
  requests: string[]
}

export async function startFakeOllama(options: { models: FakeOllamaModel[]; mode?: FakeOllamaMode }): Promise<FakeOllama> {
  const mode = options.mode ?? 'ok'
  const requests: string[] = []
  const json = (res: ServerResponse, status: number, body: unknown): void => {
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  const handle = (req: IncomingMessage, res: ServerResponse, raw: string): void => {
    const path = (req.url ?? '').split('?')[0] ?? ''
    requests.push(`${req.method} ${path} ${req.headers['authorization'] ?? ''}`.trimEnd())
    if (mode === 'hang') return // never answers: the caller's timeout ends it
    if (mode === 'forbidden') return json(res, 403, { error: 'forbidden' })
    if (mode === 'garbage') {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<html>this is not Ollama</html>')
      return
    }
    if (req.method === 'GET' && path === '/api/tags') return json(res, 200, { models: options.models.map((m) => ({ name: m.name, model: m.name })) })
    if (req.method === 'POST' && path === '/api/show') {
      let name = ''
      try {
        name = String((JSON.parse(raw) as { model?: unknown }).model ?? '')
      } catch {
        // answered as an unknown model
      }
      const found = options.models.find((m) => m.name === name)
      if (!found) return json(res, 404, { error: `model '${name}' not found` })
      return json(res, 200, { capabilities: found.capabilities })
    }
    json(res, 404, { error: 'not found' })
  }
  const server = createServer((req, res) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      try {
        handle(req, res, Buffer.concat(chunks).toString('utf8'))
      } catch {
        if (!res.headersSent) res.writeHead(500)
        res.end()
      }
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      })
  }
}
