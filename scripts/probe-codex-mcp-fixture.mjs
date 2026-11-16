#!/usr/bin/env node
// Slice 65b: a dependency-free MCP server over stdio (newline-delimited JSON-RPC 2.0) that the Codex probe hands to the
// app-server. `argv[2]` is a folder: at start the server writes `<argv[2]>/fx-started.json` with the sha256 of FX_SECRET, so
// the probe can prove the environment arrived without the value appearing anywhere.
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.argv[2]
if (dir) {
  const secretSha256 = createHash('sha256')
    .update(process.env.FX_SECRET ?? '')
    .digest('hex')
  writeFileSync(join(dir, 'fx-started.json'), JSON.stringify({ secretSha256 }))
}

const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n')

function handle(message) {
  const { id, method, params } = message
  if (method === 'initialize') {
    return send({
      id,
      result: {
        protocolVersion: params?.protocolVersion ?? '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'fx', version: '1' }
      }
    })
  }
  if (method === 'notifications/initialized' || id === undefined) return
  if (method === 'tools/list') {
    return send({
      id,
      result: {
        tools: [
          {
            name: 'fx_echo',
            description: 'Echoes the text it is given.',
            inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
          }
        ]
      }
    })
  }
  if (method === 'tools/call') {
    const text = String(params?.arguments?.text ?? '')
    return send({ id, result: { content: [{ type: 'text', text }] } })
  }
  if (method === 'ping') return send({ id, result: {} })
  return send({ id, error: { code: -32601, message: 'Method not found' } })
}

let buffer = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => {
  buffer += chunk
  let index
  while ((index = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, index).trim()
    buffer = buffer.slice(index + 1)
    if (!line) continue
    try {
      handle(JSON.parse(line))
    } catch {
      // not JSON: ignore
    }
  }
})
process.stdin.on('end', () => process.exit(0))
