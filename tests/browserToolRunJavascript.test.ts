import { describe, expect, it } from 'vitest'
import { setup } from './fakes/browserToolKit'

// Slice 112a B4, moved in slice 138 (B6): run_javascript.

describe('run_javascript (T23)', () => {
  it('a long value is cut at 20,000 characters', async () => {
    const { view, tools } = await setup()
    view.answers.set('Runtime.evaluate', { result: { value: 'x'.repeat(30_000) } })
    const result = await tools.run_javascript({ code: '1' })
    expect(result.text).toBe(`${JSON.stringify('x'.repeat(30_000)).slice(0, 20_000)}\n(cut at 20,000 characters)`)
    expect(result.text.endsWith('(cut at 20,000 characters)')).toBe(true)
    expect(view.sentTo('Runtime.evaluate').at(-1)).toMatchObject({ expression: '1', awaitPromise: true, returnByValue: true, userGesture: true, timeout: 10_000 })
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
