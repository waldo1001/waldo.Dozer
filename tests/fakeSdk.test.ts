import { describe, expect, it } from 'vitest'
import { assistantText, createFakeSdk, resultSuccess } from './fakes/fakeSdk'

async function* prompts(): AsyncGenerator<never> {
  // stays open, like a live session's input stream
  await new Promise(() => undefined)
}

describe('fake SDK', () => {
  it('delivers emitted messages in order and ends the stream', async () => {
    const { client, runs } = createFakeSdk()
    const run = client.start({ prompt: prompts(), options: {} })
    const seen: string[] = []
    const consumer = (async () => {
      for await (const m of run.messages) seen.push(m.type)
    })()
    runs[0]!.emit(assistantText('s1', 'hi'))
    runs[0]!.emit(resultSuccess('s1'))
    runs[0]!.end()
    await consumer
    expect(seen).toEqual(['assistant', 'result'])
  })

  it('routes permission requests through the canUseTool option', async () => {
    const { client, runs } = createFakeSdk()
    let asked = ''
    client.start({
      prompt: prompts(),
      options: {
        canUseTool: async (toolName) => {
          asked = toolName
          return { behavior: 'deny', message: 'no' }
        }
      }
    })
    const result = await runs[0]!.requestPermission('Bash', { command: 'rm -rf /' })
    expect(asked).toBe('Bash')
    expect(result?.behavior).toBe('deny')
  })
})
