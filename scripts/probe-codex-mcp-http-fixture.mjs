#!/usr/bin/env node
// Slice 71: a dependency-free MCP server over streamable HTTP (JSON responses only) that the Codex setup probe (X-10) hands to
// the app-server. `argv[2]` is a folder: at start the server writes `<argv[2]>/fxh-port.json` `{ port }` (the system picks the port)
// and appends one line `{ method, keyOk }` per POST to `<argv[2]>/fxh-calls.json` (never the key). The key it expects comes from
// the env FXH_KEY and is never written anywhere. It listens on 127.0.0.1 only, makes no outgoing connection, and ends when stdin
// closes or on SIGTERM.
import { appendFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'

const dir = process.argv[2]
const key = process.env.FXH_KEY ?? ''

const server = createServer((req, res) => {
  const url = (req.url ?? '').split('?')[0]
  if (url !== '/mcp') {
    res.writeHead(404).end()
    return
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST' }).end()
    return
  }
  let raw = ''
  req.setEncoding('utf8')
  req.on('data', (chunk) => {
    raw += chunk
  })
  req.on('end', () => {
    let message = {}
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) message = parsed
    } catch {
      // not JSON: message stays empty and is answered with -32601 below (as a batch is)
    }
    const { id, method, params } = message
    const keyOk = key !== '' && req.headers['x-probe-key'] === key
    if (dir) appendFileSync(join(dir, 'fxh-calls.json'), JSON.stringify({ method: typeof method === 'string' ? method : '', keyOk }) + '\n')
    if (!keyOk) {
      res.writeHead(401).end()
      return
    }
    // A notification (a string method, no id) gets 202; a body without a string method (not JSON, a batch) is not JSON-RPC for this server.
    if (typeof method === 'string' && (id === undefined || id === null)) {
      res.writeHead(202).end()
      return
    }
    const reply = (body) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: id ?? null, ...body }))
    if (method === 'initialize') {
      return reply({
        result: {
          protocolVersion: params?.protocolVersion ?? '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'fxh', version: '1' }
        }
      })
    }
    if (method === 'tools/list') {
      return reply({
        result: {
          tools: [
            {
              name: 'fx_http_echo',
              description: 'Echoes the text it is given.',
              inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
            }
          ]
        }
      })
    }
    if (method === 'tools/call') return reply({ result: { content: [{ type: 'text', text: String(params?.arguments?.text ?? '') }] } })
    return reply({ error: { code: -32601, message: 'Method not found' } })
  })
})

server.listen(0, '127.0.0.1', () => {
  const address = server.address()
  if (dir && address && typeof address === 'object') writeFileSync(join(dir, 'fxh-port.json'), JSON.stringify({ port: address.port }))
})

const stop = () => {
  server.close()
  process.exit(0)
}
process.stdin.resume()
process.stdin.on('end', stop)
process.on('SIGTERM', stop)
