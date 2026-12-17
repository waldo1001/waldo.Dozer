#!/usr/bin/env node
// Slice 186a: a stand-in for an Ollama server, for the smoke only. Plain Node, no dependencies. It serves the same answers as
// tests/fakes/fakeOllama.ts (`GET /api/tags`, `POST /api/show`) and binds ONLY 127.0.0.1: any other --host is refused.
//
//   node scripts/fake-ollama.mjs --port 11500 --model test-tools:1b:tools --model test-plain:1b
//
// `--model <name>[:tools]` repeats; the suffix `:tools` (taken off the name) gives that model `capabilities: ['completion', 'tools']`,
// else `['completion']`. It prints `fake ollama on http://127.0.0.1:<port>` and runs until it is stopped (kill its pid). It reads no file,
// no token and no environment, and sends nothing anywhere.
import { createServer } from 'node:http'

const args = process.argv.slice(2)
const models = []
let port = 0
let host = '127.0.0.1'
for (let i = 0; i < args.length; i += 1) {
  const flag = args[i]
  const value = args[i + 1]
  if (flag === '--port' && value !== undefined) {
    port = Number(value)
    i += 1
  } else if (flag === '--host' && value !== undefined) {
    host = value
    i += 1
  } else if (flag === '--model' && value !== undefined) {
    const tools = value.endsWith(':tools')
    models.push({ name: tools ? value.slice(0, -':tools'.length) : value, capabilities: tools ? ['completion', 'tools'] : ['completion'] })
    i += 1
  } else {
    console.error(`unknown argument: ${flag}`)
    process.exit(64)
  }
}
if (host !== '127.0.0.1') {
  console.error('refusing: the fake Ollama binds 127.0.0.1 only')
  process.exit(64)
}
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('usage: node scripts/fake-ollama.mjs --port <port> --model <name>[:tools] ...')
  process.exit(64)
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}
const server = createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    const path = (req.url ?? '').split('?')[0]
    if (req.method === 'GET' && path === '/api/tags') return json(res, 200, { models: models.map((m) => ({ name: m.name, model: m.name })) })
    if (req.method === 'POST' && path === '/api/show') {
      let name = ''
      try {
        name = String(JSON.parse(Buffer.concat(chunks).toString('utf8')).model ?? '')
      } catch {
        // answered as an unknown model
      }
      const found = models.find((m) => m.name === name)
      return found ? json(res, 200, { capabilities: found.capabilities }) : json(res, 404, { error: `model '${name}' not found` })
    }
    json(res, 404, { error: 'not found' })
  })
})
server.listen(port, '127.0.0.1', () => {
  console.log(`fake ollama on http://127.0.0.1:${server.address().port}`)
})
