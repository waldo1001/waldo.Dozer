/**
 * Slice 184a: a local stand-in for the Anthropic Messages API, for probes only. Never part of the app, never bundled into it.
 *
 * It listens on 127.0.0.1 (a random port, never another address) and answers only what a probe's `claude` child sends it when
 * `ANTHROPIC_BASE_URL` points here (the child gets a FAKE `ANTHROPIC_API_KEY`; there is no login and nothing is ever forwarded):
 *
 *   POST /v1/messages              the main turn (the request whose `tools` hold `Bash`):
 *                                    first request   -> one assistant message that calls `Bash` with `opts.command`;
 *                                    after the tool result -> one text reply `done`.
 *                                  every other request (a side call: title, topic, a check) -> one short text reply `ok`.
 *                                  Streams (SSE) when the body says `stream: true`, else answers a JSON message.
 *   POST /v1/messages/count_tokens -> `{ "input_tokens": 10 }`
 *   anything else                  -> `404` (recorded in `paths`, so a probe can tell what the CLI tried).
 *
 * `requests` counts the POSTs to /v1/messages; `toolResults` holds the text of every `tool_result` block the child sent back (what the
 * `Bash` tool answered, or the refusal text when the command did not run), so a probe can tell "the command ran" from "it was denied".
 * Nothing here reads a file, a token, the environment or the network beyond its own socket.
 *
 * Slice 201: `opts.tool` (a tool name and its input) replaces the `Bash` call of the first main turn; without it nothing changes.
 *
 * Bundled into `scripts/probe-bash-permissions.ts`; also usable alone: `startModelMock({ command: 'echo hi' })`.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export interface ModelMock {
  /** `http://127.0.0.1:<port>`: what the child gets as `ANTHROPIC_BASE_URL`. */
  url: string
  close(): Promise<void>
  /** POSTs to /v1/messages seen so far (main turns and side calls). */
  readonly requests: number
  /** Main turns only: how many answered with the `Bash` tool call, and how many with `done`. */
  readonly toolCalls: number
  readonly doneReplies: number
  /** The text of every tool_result the child sent back, in order. */
  readonly toolResults: string[]
  /** `METHOD path` of every request that was not /v1/messages, for a probe's report. */
  readonly paths: string[]
}

interface ContentBlock {
  type?: string
  name?: string
  content?: unknown
  text?: string
}
interface MessagesBody {
  stream?: boolean
  model?: string
  tools?: { name?: string }[]
  messages?: { role?: string; content?: string | ContentBlock[] }[]
}

const sse = (event: string, data: unknown): string => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) return content.map((c) => (typeof c === 'string' ? c : textOf((c as ContentBlock).text ?? (c as ContentBlock).content))).join('\n')
  return ''
}

/** The text blocks of a tool_result in the last user message of a request, or undefined when it holds none. */
function lastToolResults(body: MessagesBody): string[] | undefined {
  const last = body.messages?.at(-1)
  if (!last || last.role !== 'user' || !Array.isArray(last.content)) return undefined
  const results = last.content.filter((b) => b.type === 'tool_result')
  return results.length > 0 ? results.map((b) => textOf(b.content)) : undefined
}

function message(model: string, content: unknown[], stop: 'end_turn' | 'tool_use'): Record<string, unknown> {
  return { id: `msg_probe_${Math.random().toString(36).slice(2, 10)}`, type: 'message', role: 'assistant', model, content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } }
}

function streamMessage(res: ServerResponse, model: string, blocks: ({ kind: 'text'; text: string } | { kind: 'tool'; id: string; name: string; input: unknown })[], stop: 'end_turn' | 'tool_use'): void {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  res.write(sse('message_start', { type: 'message_start', message: { ...message(model, [], stop), stop_reason: null } }))
  blocks.forEach((b, index) => {
    if (b.kind === 'text') {
      res.write(sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'text', text: '' } }))
      res.write(sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } }))
    } else {
      res.write(sse('content_block_start', { type: 'content_block_start', index, content_block: { type: 'tool_use', id: b.id, name: b.name, input: {} } }))
      res.write(sse('content_block_delta', { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }))
    }
    res.write(sse('content_block_stop', { type: 'content_block_stop', index }))
  })
  res.write(sse('message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 5 } }))
  res.write(sse('message_stop', { type: 'message_stop' }))
  res.end()
}

export async function startModelMock(opts: { command: string; tool?: { name: string; input: Record<string, unknown> } }): Promise<ModelMock> {
  let requests = 0
  let toolCalls = 0
  let doneReplies = 0
  const toolResults: string[] = []
  const paths: string[] = []

  const handle = (req: IncomingMessage, res: ServerResponse, raw: string): void => {
    const path = (req.url ?? '').split('?')[0] ?? ''
    if (req.method === 'POST' && path === '/v1/messages/count_tokens') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ input_tokens: 10 }))
      return
    }
    if (req.method !== 'POST' || path !== '/v1/messages') {
      paths.push(`${req.method} ${path}`)
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'the probe mock answers /v1/messages only' } }))
      return
    }
    requests += 1
    let body: MessagesBody = {}
    try {
      body = JSON.parse(raw) as MessagesBody
    } catch {
      // an unreadable body is answered like a side call
    }
    const model = body.model ?? 'claude-probe'
    const main = (body.tools ?? []).some((t) => t.name === 'Bash')
    const results = lastToolResults(body)
    if (results) toolResults.push(...results)
    const blocks: Parameters<typeof streamMessage>[2] = !main
      ? [{ kind: 'text', text: 'ok' }]
      : results
        ? [{ kind: 'text', text: 'done' }]
        : [{ kind: 'tool', id: `toolu_probe_${requests}`, name: opts.tool?.name ?? 'Bash', input: opts.tool?.input ?? { command: opts.command, description: 'probe command' } }]
    if (main) {
      if (results) doneReplies += 1
      else toolCalls += 1
    }
    const stop = blocks[0]?.kind === 'tool' ? 'tool_use' : 'end_turn'
    if (body.stream === true) return streamMessage(res, model, blocks, stop)
    const content = blocks.map((b) => (b.kind === 'text' ? { type: 'text', text: b.text } : { type: 'tool_use', id: b.id, name: b.name, input: b.input }))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(message(model, content, stop)))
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
    server.listen(0, '127.0.0.1', resolve) // loopback only, never another interface
  })
  const { port } = server.address() as AddressInfo
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
    get requests() {
      return requests
    },
    get toolCalls() {
      return toolCalls
    },
    get doneReplies() {
      return doneReplies
    },
    toolResults,
    paths
  }
}
