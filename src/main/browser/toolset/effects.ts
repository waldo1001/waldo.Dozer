import { SETTLE_STEPS, SETTLE_STEP_MS, effectLines, snapshotScript, type Snapshot } from '../settle'
import type { Page } from '../pages'
import { sleep, type BrowserResult } from './types'

/** B4: a snapshot of the page, or null when the evaluate failed, raised or answered something else (an unscripted fake view lands here). */
async function snapshotOf(page: Page, element: number | null, point: { x: number; y: number } | null, mark: boolean): Promise<Snapshot | null> {
  try {
    const answer = await page.view.send('Runtime.evaluate', { expression: snapshotScript(element, point, mark), returnByValue: true })
    const value = answer?.result?.value as { dialogs?: unknown; invalid?: unknown } | undefined
    if (answer?.exceptionDetails || !value || typeof value !== 'object' || !Array.isArray(value.dialogs)) return null
    return { focus: null, ...value, invalid: Array.isArray(value.invalid) ? value.invalid : [] } as Snapshot
  } catch {
    return null
  }
}

/** Slice 142b (B4): what a click, a typed text or a key caused (a new address, a dialog, a checked box or a value), as lines after the action's own text. */
export async function withEffects(
  page: Page,
  input: Record<string, unknown>,
  action: () => Promise<BrowserResult>,
  deps: { sleep(ms: number): Promise<void> } = { sleep }
): Promise<BrowserResult> {
  const given = input['element']
  const element = typeof given === 'number' && Number.isInteger(given) && given >= 1 ? given : null
  const x = input['x']
  const y = input['y']
  // 147b (B3): a click by x/y has no element number; the element under its point is what the snapshot watches.
  const point = element === null && typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
  const urlBefore = page.view.url()
  const before = await snapshotOf(page, element, point, true)
  const result = await action()
  if (result.isError || before === null) return result
  let last: Snapshot | null | undefined
  for (let step = 0; step < SETTLE_STEPS; step++) {
    await deps.sleep(SETTLE_STEP_MS)
    const now = await snapshotOf(page, element, point, false)
    const same = now !== null && JSON.stringify(now) === JSON.stringify(last)
    last = now
    if (same) break
  }
  const lines = effectLines(before, last ?? null, element, urlBefore, page.view.url(), point !== null)
  return lines.length === 0 ? result : { ...result, text: [result.text, ...lines].join('\n') }
}
