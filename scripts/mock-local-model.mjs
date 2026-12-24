#!/usr/bin/env node
// Slice 225: a stand-in for a local model server, for the mock turn only (decision 2604). Plain Node, no dependency, binds 127.0.0.1 only.
// It answers the Ollama endpoints of scripts/fake-ollama.mjs and the Messages answers of scripts/probe-model-mock.ts on one port.
//
//   node scripts/mock-local-model.mjs --port <n> [--slow-ms <ms>]
//
// GET /api/tags, POST /api/show       one model, mock-tools:1b, with tools.
// POST /v1/messages                   the main turn (its tools hold Bash): the first one calls Bash, after its tool result `done`, a
//                                     prompt holding `slow` streams one tick a second for --slow-ms (default 60000). Else `ok`.
// POST /v1/messages/count_tokens      { input_tokens: 10 }
// GET /__state                        { requests, toolResults, prompts } for the driver.
// It reads no file, no token and no environment, and sends nothing anywhere.
import { createServer } from 'node:http'

const MODEL = 'mock-tools:1b'
const CAPABILITIES = ['completion', 'tools']
const COMMAND = 'touch dozer-mock-turn.txt && echo dozer-mock-turn'
// Above the CLI's own estimate of an empty session (about 15k), so that the Context reading shows this number and not the estimate.
const USAGE = { input_tokens: 32000, output_tokens: 34 }

const args = process.argv.slice(2)
let port
let host = '127.0.0.1'
let slowMs = 60000
const usage = () => {
  console.error('usage: node scripts/mock-local-model.mjs --port <n> [--slow-ms <ms>]')
  process.exit(2)
}
for (let i = 0; i < args.length; i += 2) {
  const [flag, value] = [args[i], args[i + 1]]
  if (value === undefined) usage()
  if (flag === '--port') port = Number(value)
  else if (flag === '--slow-ms') slowMs = Number(value)
  else if (flag === '--host') host = value
  else usage()
}
if (host !== '127.0.0.1') {
  console.error('refusing: the mock binds 127.0.0.1 only')
  process.exit(2)
}
if (!Number.isInteger(port) || port < 0 || port > 65535 || !Number.isInteger(slowMs) || slowMs < 0) usage()

let requests = 0
let toolCalls = 0
const toolResults = []
const prompts = []

const textOf = (content) =>
  typeof content === 'string' ? content : Array.isArray(content) ? content.map((c) => (typeof c === 'string' ? c : textOf(c.text ?? c.content))).join('\n') : ''

/** The user's own text blocks of one message: the CLI's reminders are not the prompt. */
const userTexts = (message) =>
  (typeof message.content === 'string' ? [message.content] : (message.content ?? []).filter((b) => b.type === 'text').map((b) => b.text)).filter(
    (t) => !t.startsWith('<system-reminder>')
  )

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

const message = (model, content, stop) => ({
  id: `msg_mock_${Math.random().toString(36).slice(2, 10)}`,
  type: 'message',
  role: 'assistant',
  model,
  content,
  stop_reason: stop,
  stop_sequence: null,
  usage: USAGE
})

const sse = (res, event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify({ type: event, ...data })}\n\n`)

function open(res, model) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  sse(res, 'message_start', { message: message(model, [], null) })
}
function close(res, stop) {
  sse(res, 'content_block_stop', { index: 0 })
  sse(res, 'message_delta', { delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: USAGE.output_tokens } })
  sse(res, 'message_stop', {})
  res.end()
}

function reply(res, body, block, stop) {
  const model = body.model ?? MODEL
  if (body.stream !== true) return json(res, 200, message(model, [block], stop))
  open(res, model)
  if (block.type === 'text') {
    sse(res, 'content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
    sse(res, 'content_block_delta', { index: 0, delta: { type: 'text_delta', text: block.text } })
  } else {
    sse(res, 'content_block_start', { index: 0, content_block: { ...block, input: {} } })
    sse(res, 'content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } })
  }
  close(res, stop)
}

/** One tick a second, so there is something to Stop. The timers end when the client goes away. */
function slow(res, body) {
  const model = body.model ?? MODEL
  if (body.stream !== true) {
    const timer = setTimeout(() => json(res, 200, message(model, [{ type: 'text', text: 'tick' }], 'end_turn')), slowMs)
    res.on('close', () => clearTimeout(timer))
    return
  }
  open(res, model)
  sse(res, 'content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
  const tick = () => sse(res, 'content_block_delta', { index: 0, delta: { type: 'text_delta', text: 'tick ' } })
  tick()
  const every = setInterval(tick, 1000)
  const end = setTimeout(() => {
    clearInterval(every)
    close(res, 'end_turn')
  }, slowMs)
  res.on('close', () => {
    clearInterval(every)
    clearTimeout(end)
  })
}

function turn(res, body) {
  requests += 1
  if (!(body.tools ?? []).some((t) => t.name === 'Bash')) return reply(res, body, { type: 'text', text: 'ok' }, 'end_turn')
  const messages = body.messages ?? []
  const users = messages.filter((m) => m.role === 'user')
  prompts.push(users.flatMap(userTexts).join('\n'))
  const last = messages.at(-1)
  const results = Array.isArray(last?.content) ? last.content.filter((b) => b.type === 'tool_result') : []
  if (results.length > 0) {
    toolResults.push(...results.map((b) => textOf(b.content)))
    return reply(res, body, { type: 'text', text: 'done' }, 'end_turn')
  }
  // The newest block only: after a Stop the earlier prompt can sit in the same message.
  if ((last ? (userTexts(last).at(-1) ?? '') : '').includes('slow')) return slow(res, body)
  if (toolCalls > 0) return reply(res, body, { type: 'text', text: 'done' }, 'end_turn')
  toolCalls += 1
  reply(res, body, { type: 'tool_use', id: `toolu_mock_${requests}`, name: 'Bash', input: { command: COMMAND, description: 'mock turn' } }, 'tool_use')
}

function handle(req, res, raw) {
  const path = (req.url ?? '').split('?')[0]
  let body = {}
  try {
    body = JSON.parse(raw)
  } catch {
    // an empty or unreadable body is answered like a side call
  }
  if (req.method === 'GET' && path === '/api/tags') return json(res, 200, { models: [{ name: MODEL, model: MODEL, capabilities: CAPABILITIES }] })
  if (req.method === 'POST' && path === '/api/show') {
    return body.model === MODEL ? json(res, 200, { capabilities: CAPABILITIES }) : json(res, 404, { error: `model '${body.model}' not found` })
  }
  if (req.method === 'GET' && path === '/__state') return json(res, 200, { requests, toolResults, prompts })
  if (req.method === 'POST' && path === '/v1/messages/count_tokens') return json(res, 200, { input_tokens: 10 })
  if (req.method === 'POST' && path === '/v1/messages') return turn(res, body)
  json(res, 404, { type: 'error', error: { type: 'not_found_error', message: 'the mock does not answer this path' } })
}

const server = createServer((req, res) => {
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('end', () => {
    try {
      handle(req, res, Buffer.concat(chunks).toString('utf8'))
    } catch {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    }
  })
})
server.listen(port, '127.0.0.1', () => {
  console.log(`mock local model on http://127.0.0.1:${server.address().port}`)
})
