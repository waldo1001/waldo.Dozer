import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Slice 225: the mock of a local model server that the mock turn points a Local model account at. It runs as its own process, as the driver runs it.
const SCRIPT = resolve(__dirname, '../scripts/mock-local-model.mjs')
const COMMAND = 'touch dozer-mock-turn.txt && echo dozer-mock-turn'

let child: ChildProcess
let url = ''

beforeAll(async () => {
  child = spawn(process.execPath, [SCRIPT, '--port', '0', '--slow-ms', '1500'], { stdio: ['ignore', 'pipe', 'inherit'] })
  url = await new Promise<string>((done, fail) => {
    let out = ''
    child.stdout!.on('data', (chunk: Buffer) => {
      out += chunk.toString()
      const found = /mock local model on (http:\/\/127\.0\.0\.1:\d+)/.exec(out)
      if (found) done(found[1]!)
    })
    child.on('exit', (code) => fail(new Error(`the mock exited with ${code}`)))
  })
})
afterAll(() => {
  child?.kill()
})

const post = async (path: string, body: unknown): Promise<Response> => fetch(`${url}${path}`, { method: 'POST', body: JSON.stringify(body) })
const tools = [{ name: 'Bash' }]
const userText = (text: string): { role: string; content: unknown } => ({ role: 'user', content: [{ type: 'text', text: '<system-reminder>be slow</system-reminder>' }, { type: 'text', text }] })
const toolResult = { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'dozer-mock-turn' }] }
interface Answer {
  content: { type: string; text?: string; name?: string; input?: { command?: string } }[]
  stop_reason: string
  usage: { input_tokens: number; output_tokens: number }
}
const ask = async (messages: unknown[]): Promise<Answer> => (await (await post('/v1/messages', { tools, messages })).json()) as Answer

describe('mock-local-model.mjs', () => {
  it('lists one tool model', async () => {
    const tags = (await (await fetch(`${url}/api/tags`)).json()) as { models: { name: string }[] }
    expect(tags.models.map((m) => m.name)).toEqual(['mock-tools:1b'])
    const show = (await (await post('/api/show', { model: 'mock-tools:1b' })).json()) as { capabilities: string[] }
    expect(show.capabilities).toEqual(['completion', 'tools'])
  })

  it('asks for the Bash command on the first turn and says done after its result', async () => {
    const first = await ask([userText('hello')])
    expect(first.content[0]).toMatchObject({ type: 'tool_use', name: 'Bash', input: { command: COMMAND } })
    expect(first.stop_reason).toBe('tool_use')
    expect(first.usage).toEqual({ input_tokens: 32000, output_tokens: 34 })
    const second = await ask([userText('hello'), { role: 'assistant', content: first.content }, toolResult])
    expect(second.content).toEqual([{ type: 'text', text: 'done' }])
    expect(second.usage.input_tokens).toBe(32000)
  })

  it('streams one tick a second for a slow prompt', async () => {
    const res = await post('/v1/messages', { tools, stream: true, messages: [userText('slow')] })
    const text = await res.text()
    expect(text).toContain('message_start')
    expect(text).toContain('tick')
    expect(text).toContain('message_stop')
  })

  it('keeps the whole user history of a request and every tool result for the driver', async () => {
    await ask([userText('hello'), { role: 'assistant', content: [{ type: 'text', text: 'x' }] }, userText('again')])
    const state = (await (await fetch(`${url}/__state`)).json()) as { requests: number; toolResults: string[]; prompts: string[] }
    expect(state.toolResults).toContain('dozer-mock-turn')
    expect(state.prompts.at(-1)).toBe('hello\nagain')
    expect(state.requests).toBeGreaterThanOrEqual(4)
  })

  it('counts tokens and answers 404 else', async () => {
    expect(await (await post('/v1/messages/count_tokens', {})).json()).toEqual({ input_tokens: 10 })
    expect((await fetch(`${url}/other`)).status).toBe(404)
  })

  it('refuses any other host with exit code 2', () => {
    const run = spawnSync(process.execPath, [SCRIPT, '--port', '0', '--host', '0.0.0.0'], { timeout: 10_000 })
    expect(run.status).toBe(2)
  })
})
