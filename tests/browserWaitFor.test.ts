import { afterEach, describe, expect, it, vi } from 'vitest'
import { registeredBrowserTools } from '../src/main/browser/server'
import { BROWSER_TOOL_LIST, browserTools } from '../src/main/browser/toolset/index'
import { waitLine, waitScript } from '../src/main/browser/wait'
import { createBrowserKit, type FakeView } from './fakes/fakeBrowserHost'
import { setup } from './fakes/browserToolKit'

// Slice 140a (B1, B2): wait_for and the wait behind it.

afterEach(() => vi.useRealTimers())

/** Scripts every wait evaluate of `text` with the next of `values` (the last one repeats); a `'throw'` rejects. Returns the number of wait evaluates sent. */
function scriptWait(view: FakeView, text: string, values: Array<boolean | 'throw'>): { count(): number } {
  let n = 0
  view.answers.set('Runtime.evaluate', (params: Record<string, unknown>) => {
    if (params['expression'] !== waitScript(text)) return { result: {} }
    const value = values[Math.min(n, values.length - 1)]
    n += 1
    if (value === 'throw') throw new Error('gone')
    return { result: { value } }
  })
  return { count: () => n }
}

const waitSent = (view: FakeView, text: string): number => view.sent.filter((s) => s.method === 'Runtime.evaluate' && s.params['expression'] === waitScript(text)).length

describe('the wait script and its lines (T1, T2)', () => {
  it('T1: waitScript compiles and holds the text through JSON.stringify', () => {
    const script = waitScript('a"b\n')
    expect(() => new Function('return ' + script)).not.toThrow()
    expect(script).toContain(JSON.stringify('a"b\n'))
  })

  it('T2: the four lines', () => {
    expect(waitLine({ text: 'User ID' }, { met: true, ms: 1400 })).toBe('Found "User ID" after 1.4 s.')
    expect(waitLine({ text: 'User ID' }, { met: false, ms: 10_000 })).toBe('Not found after 10 s: "User ID".')
    expect(waitLine({ gone: 'Working' }, { met: true, ms: 1400 })).toBe('"Working" is gone after 1.4 s.')
    expect(waitLine({ gone: 'Working' }, { met: false, ms: 10_000 })).toBe('Still there after 10 s: "Working".')
  })
})

describe('wait_for (T3 to T8)', () => {
  it('T3: text found on the third poll, after 0.4 s', async () => {
    vi.useFakeTimers()
    const { view, tools } = await setup()
    scriptWait(view, 'X', [false, false, true])
    const pending = tools.wait_for({ text: 'X' })
    await vi.advanceTimersByTimeAsync(400)
    expect(await pending).toEqual({ text: 'Found "X" after 0.4 s.' })
    expect(waitSent(view, 'X')).toBe(3)
  })

  it('T4: gone is met when the text is no longer there; an evaluate that rejects counts as gone', async () => {
    vi.useFakeTimers()
    const { view, tools } = await setup()
    scriptWait(view, 'X', [true, false])
    const pending = tools.wait_for({ gone: 'X' })
    await vi.advanceTimersByTimeAsync(200)
    expect(await pending).toEqual({ text: '"X" is gone after 0.2 s.' })
    scriptWait(view, 'X', ['throw'])
    expect(await tools.wait_for({ gone: 'X' })).toEqual({ text: '"X" is gone after 0 s.' })
  })

  it('T5: a timeout is a line, not an error', async () => {
    vi.useFakeTimers()
    const { view, tools } = await setup()
    scriptWait(view, 'X', [false])
    const pending = tools.wait_for({ text: 'X', timeoutMs: 1000 })
    await vi.advanceTimersByTimeAsync(1000)
    const result = await pending
    expect(result).toEqual({ text: 'Not found after 1 s: "X".' })
    expect(result.isError).toBeUndefined()
    scriptWait(view, 'X', [true])
    const still = tools.wait_for({ gone: 'X' })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await still).toEqual({ text: 'Still there after 10 s: "X".' })
  })

  it('T6: bad input is an error and sends nothing', async () => {
    const { view, tools } = await setup()
    const start = view.sent.length
    expect(await tools.wait_for({})).toEqual({ text: 'Give text or gone.', isError: true })
    expect(await tools.wait_for({ text: 'a', gone: 'b' })).toEqual({ text: 'Give text or gone, not both.', isError: true })
    for (const timeoutMs of [999, 30_001, Number.NaN]) {
      expect(await tools.wait_for({ text: 'a', timeoutMs })).toEqual({ text: 'timeoutMs must be between 1,000 and 30,000.', isError: true })
    }
    expect(await tools.wait_for({ text: '   ' })).toEqual({ text: 'Give text or gone.', isError: true })
    expect(view.sent).toHaveLength(start)
  })

  it('T7: wait_for does not take the turn of its jar and sends no place', async () => {
    const kit = createBrowserKit()
    const a = await kit.viewOf('s1')
    const b = await kit.viewOf('s3')
    a.navigate('https://a.example/')
    b.navigate('https://a.example/')
    const toolsB = browserTools(kit.pages, 's3')
    const pageA = await kit.pages.ensure('s1')
    let release!: () => void
    const held = kit.pages.act(pageA, () => new Promise<void>((resolve) => (release = resolve)))
    scriptWait(b, 'X', [true])
    const start = b.log.length
    expect(await toolsB.wait_for({ text: 'X' })).toEqual({ text: 'Found "X" after 0 s.' })
    expect(b.log.slice(start).some((line) => line.startsWith('place'))).toBe(false)
    release()
    await held
  })

  it('T8: the tool is in the list, a read tool without the queue, and registered', () => {
    const tool = BROWSER_TOOL_LIST.find((t) => t.name === 'wait_for')
    expect(tool).toBeDefined()
    expect(tool!.kind).toBe('read')
    expect(tool!.queued).toBe(false)
    expect(tool!.description).toBe('Wait until a text is on the page (text) or no longer on it (gone), in the page and its frames. timeoutMs is 10,000 by default, at most 30,000.')
    expect(registeredBrowserTools('read')).toContain('wait_for')
  })
})
