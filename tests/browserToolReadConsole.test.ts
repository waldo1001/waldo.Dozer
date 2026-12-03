import { describe, expect, it } from 'vitest'
import { setup } from './fakes/browserToolKit'

// Slice 112a B4, moved in slice 138 (B6): read_console.

describe('read_console (T24)', () => {
  it('lists the last 200 of 205 messages, oldest first', async () => {
    const { view, tools } = await setup()
    for (let i = 1; i <= 205; i++) view.console(i % 2 ? 'log' : 'error', `m${i}`)
    const lines = (await tools.read_console({})).text.split('\n')
    expect(lines).toHaveLength(200)
    expect(lines[0]).toBe('error: m6')
    expect(lines[199]).toBe('log: m205')
  })
  it('says so when there is none', async () => {
    const { tools } = await setup()
    expect((await tools.read_console({})).text).toBe('No console messages.')
  })
})
