import { describe, expect, it } from 'vitest'
import { setup } from './fakes/browserToolKit'
import { BROWSER_TOOL_LIST } from '../src/main/browser/toolset/index'

// Slice 112a B4, moved in slice 138 (B6): run_javascript.

describe('run_javascript (T23)', () => {
  it('a long value is cut at 20,000 characters', async () => {
    const { view, tools } = await setup()
    view.answers.set('Runtime.evaluate', { result: { value: 'x'.repeat(30_000) } })
    const result = await tools.run_javascript({ code: '1' })
    expect(result.text).toBe(`${JSON.stringify('x'.repeat(30_000)).slice(0, 20_000)}\n(cut at 20,000 characters)`)
    expect(result.text.endsWith('(cut at 20,000 characters)')).toBe(true)
    expect(view.sentTo('Runtime.evaluate').at(-1)).toMatchObject({ expression: '1', replMode: true, returnByValue: false, userGesture: true, timeout: 10_000 })
  })
  it('an exception is an error with its description, else its text', async () => {
    const { view, tools } = await setup()
    view.answers.set('Runtime.evaluate', { exceptionDetails: { text: 'Uncaught', exception: { description: 'ReferenceError: x is not defined' } } })
    expect(await tools.run_javascript({ code: 'x' })).toEqual({ text: 'ReferenceError: x is not defined', isError: true })
    view.answers.set('Runtime.evaluate', { exceptionDetails: { text: 'Uncaught' } })
    expect(await tools.run_javascript({ code: 'x' })).toEqual({ text: 'Uncaught', isError: true })
  })
  it('a value is JSON; undefined is the word undefined', async () => {
    const { view, tools } = await setup()
    view.answers.set('Runtime.evaluate', { result: { value: { a: [1, 2] } } })
    expect((await tools.run_javascript({ code: '1' })).text).toBe('{"a":[1,2]}')
    view.answers.set('Runtime.evaluate', { result: { type: 'undefined' } })
    expect((await tools.run_javascript({ code: '1' })).text).toBe('undefined')
  })
})

describe('run_javascript console mode and frames (T19, T20)', () => {
  it('T19: the same const twice is sent as written both times', async () => {
    const { view, tools } = await setup()
    view.answers.set('Runtime.evaluate', { result: { value: 1 } })
    expect((await tools.run_javascript({ code: 'const d = 1; d' })).text).toBe('1')
    expect((await tools.run_javascript({ code: 'const d = 1; d' })).text).toBe('1')
    const sent = view.sentTo('Runtime.evaluate').filter((p) => p['expression'] === 'const d = 1; d')
    expect(sent).toHaveLength(2)
  })

  it('T20: with a frame the last evaluate runs in its context; the description is the one of B5', async () => {
    const { view, tools } = await setup()
    view.answers.set('Runtime.evaluate', (params: Record<string, unknown>) => {
      const expression = String(params['expression'])
      if (expression === 'document.title') return { result: { value: 'Inner app' } }
      if (params['returnByValue'] === true && expression.includes('isConnected')) return { result: { value: 'ok' } }
      return { result: { objectId: 'f1' } }
    })
    view.answers.set('DOM.describeNode', { node: { frameId: 'F' } })
    view.contexts.set('F', 7)
    const result = await tools.run_javascript({ code: 'document.title', frame: 1 })
    expect(result).toEqual({ text: '"Inner app"' })
    expect(view.sentTo('Runtime.evaluate').at(-1)).toMatchObject({ expression: 'document.title', contextId: 7 })
    expect(await tools.run_javascript({ code: '1', frame: 0 })).toEqual({ text: 'There is no frame 0. Read the page first.', isError: true })
    const tool = BROWSER_TOOL_LIST.find((t) => t.name === 'run_javascript')
    expect(tool?.description).toBe(
      'Run JavaScript in the page, or in the frame with this number from the last read_page, and return the value of its last expression as JSON. A promise is awaited. Works like the DevTools console: await is allowed and names can be declared again.'
    )
  })
})
