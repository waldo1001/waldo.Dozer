import { describe, expect, it } from 'vitest'
import { createBrowserKit } from './fakes/fakeBrowserHost'
import { evaluateCode, frameContext } from '../src/main/browser/evaluate'

// Slice 140b B4 (console mode) and B5 (frameContext): T13 to T18.

async function view() {
  const kit = createBrowserKit()
  return kit.viewOf('s1')
}

describe('evaluateCode (T13 to T16)', () => {
  it('T13: a primitive is one Runtime.evaluate in console mode and nothing else', async () => {
    const v = await view()
    v.answers.set('Runtime.evaluate', { result: { type: 'number', value: 2 } })
    const before = v.sent.length
    expect(await evaluateCode(v, '1 + 1')).toEqual({ ok: true, value: 2 })
    expect(v.sent.slice(before)).toEqual([{ method: 'Runtime.evaluate', params: { expression: '1 + 1', replMode: true, returnByValue: false, userGesture: true, timeout: 10_000 } }])
  })

  it('T14: a promise is awaited, then released; a rejection is the error', async () => {
    const v = await view()
    v.answers.set('Runtime.evaluate', { result: { type: 'object', subtype: 'promise', objectId: 'p1' } })
    v.answers.set('Runtime.awaitPromise', { result: { value: 'late' } })
    const before = v.sent.length
    expect(await evaluateCode(v, 'p')).toEqual({ ok: true, value: 'late' })
    expect(v.sent.slice(before + 1)).toEqual([
      { method: 'Runtime.awaitPromise', params: { promiseObjectId: 'p1', returnByValue: true } },
      { method: 'Runtime.releaseObject', params: { objectId: 'p1' } }
    ])
    v.answers.set('Runtime.awaitPromise', { exceptionDetails: { text: 'Uncaught', exception: { description: 'Error: boom' } } })
    expect(await evaluateCode(v, 'p')).toEqual({ ok: false, text: 'Error: boom' })
  })

  it('T15: an object is read by value through callFunctionOn; a failing releaseObject changes nothing', async () => {
    const v = await view()
    v.answers.set('Runtime.evaluate', { result: { type: 'object', objectId: 'o1' } })
    v.answers.set('Runtime.callFunctionOn', { result: { value: { a: [1, 2] } } })
    v.answers.set('Runtime.releaseObject', () => {
      throw new Error('gone')
    })
    expect(await evaluateCode(v, '({a:[1,2]})')).toEqual({ ok: true, value: { a: [1, 2] } })
    expect(v.sentTo('Runtime.callFunctionOn').at(-1)).toEqual({ objectId: 'o1', functionDeclaration: 'function () { return this }', returnByValue: true })
  })

  it('T16: an exception gives its text, else the fixed one; a context id is passed through', async () => {
    const v = await view()
    v.answers.set('Runtime.evaluate', { exceptionDetails: { text: 'Uncaught' } })
    expect(await evaluateCode(v, 'x')).toEqual({ ok: false, text: 'Uncaught' })
    v.answers.set('Runtime.evaluate', { exceptionDetails: {} })
    expect(await evaluateCode(v, 'x')).toEqual({ ok: false, text: 'The script failed.' })
    v.answers.set('Runtime.evaluate', { result: { value: 1 } })
    await evaluateCode(v, 'x', 7)
    expect(v.sentTo('Runtime.evaluate').at(-1)).toMatchObject({ contextId: 7 })
    await evaluateCode(v, 'x')
    expect(v.sentTo('Runtime.evaluate').at(-1)).not.toHaveProperty('contextId')
  })
})

describe('frameContext (T17, T18)', () => {
  it('T17: not a frame number, an unknown frame and a closed one are texts', async () => {
    const v = await view()
    for (const bad of [0, 1.5, '1'] as unknown[]) expect(await frameContext(v, bad)).toEqual({ kind: 'error', text: `There is no frame ${String(bad)}. Read the page first.` })
    v.evaluate('claunes.read', 'none')
    expect(await frameContext(v, 3)).toEqual({ kind: 'error', text: 'There is no frame 3. Read the page first.' })
    v.evaluate('claunes.read', 'closed')
    expect(await frameContext(v, 2)).toEqual({ kind: 'error', text: 'Frame 2 is not readable.' })
  })

  it('T18: an open frame gives its context; without a context it is not readable', async () => {
    const v = await view()
    v.answers.set('Runtime.evaluate', (params: Record<string, unknown>) => {
      const expression = String(params['expression'])
      if (params['returnByValue'] === true && expression.includes('isConnected')) return { result: { value: 'ok' } }
      return { result: { objectId: 'f1' } }
    })
    v.answers.set('DOM.describeNode', { node: { frameId: 'F' } })
    v.contexts.set('F', 7)
    expect(await frameContext(v, 1)).toEqual({ kind: 'ok', contextId: 7 })
    expect(v.sentTo('DOM.describeNode').at(-1)).toEqual({ objectId: 'f1' })
    expect(v.sentTo('Runtime.evaluate').at(-1)).toMatchObject({ expression: "window[Symbol.for('claunes.read')].frames[0]", returnByValue: false })
    v.contexts.clear()
    expect(await frameContext(v, 1)).toEqual({ kind: 'error', text: 'Frame 1 is not readable.' })
  })
})
