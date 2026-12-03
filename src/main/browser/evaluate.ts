import type { PageView } from './host'

/** Slice 140b (B4, B5): `run_javascript` as the DevTools console runs it, in the page or in a frame of the same site. */

export type Evaluated = { ok: true; value: unknown } | { ok: false; text: string }

const errorText = (details: any): string => String(details.exception?.description ?? details.text ?? 'The script failed.')

/** B4: console mode (`replMode`), so a second `const d` is allowed and `await` works at the top level; an object or a promise is read in a second step. */
export async function evaluateCode(view: PageView, code: string, contextId?: number): Promise<Evaluated> {
  const a = await view.send('Runtime.evaluate', {
    expression: code,
    replMode: true,
    returnByValue: false,
    userGesture: true,
    timeout: 10_000,
    ...(contextId !== undefined ? { contextId } : {})
  })
  if (a?.exceptionDetails) return { ok: false, text: errorText(a.exceptionDetails) }
  const objectId = a?.result?.objectId
  if (!objectId) return { ok: true, value: a?.result?.value }
  let b: any
  try {
    b =
      a.result.subtype === 'promise'
        ? await view.send('Runtime.awaitPromise', { promiseObjectId: objectId, returnByValue: true })
        : await view.send('Runtime.callFunctionOn', { objectId, functionDeclaration: 'function () { return this }', returnByValue: true })
  } finally {
    try {
      await view.send('Runtime.releaseObject', { objectId })
    } catch {
      // best effort
    }
  }
  if (b?.exceptionDetails) return { ok: false, text: errorText(b.exceptionDetails) }
  return { ok: true, value: b?.result?.value }
}

const checkScript = (index: number): string =>
  `(() => { const r = window[Symbol.for('claunes.read')]; const f = r && r.frames[${index}]; if (!f || !f.isConnected) return 'none'; let d = null; try { d = f.contentDocument } catch (e) {} return d ? 'ok' : 'closed' })()`

/** B5: the execution context of the frame `frame` of the last read_page (1-based). */
export async function frameContext(view: PageView, frame: unknown): Promise<{ kind: 'ok'; contextId: number } | { kind: 'error'; text: string }> {
  const noFrame = { kind: 'error' as const, text: `There is no frame ${String(frame)}. Read the page first.` }
  const unreadable = { kind: 'error' as const, text: `Frame ${String(frame)} is not readable.` }
  if (typeof frame !== 'number' || !Number.isInteger(frame) || frame < 1) return noFrame
  const index = frame - 1
  const check = await view.send('Runtime.evaluate', { expression: checkScript(index), returnByValue: true })
  const state = check?.result?.value
  if (state === 'closed') return unreadable
  if (state !== 'ok') return noFrame
  const ref = await view.send('Runtime.evaluate', { expression: `window[Symbol.for('claunes.read')].frames[${index}]`, returnByValue: false })
  const objectId = ref?.result?.objectId
  if (!objectId) return unreadable
  let frameId: unknown
  try {
    frameId = (await view.send('DOM.describeNode', { objectId }))?.node?.frameId
  } finally {
    try {
      await view.send('Runtime.releaseObject', { objectId })
    } catch {
      // best effort
    }
  }
  if (typeof frameId !== 'string') return unreadable
  const contextId = view.contextOf(frameId)
  return contextId === null ? unreadable : { kind: 'ok', contextId }
}
