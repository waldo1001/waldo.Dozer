import { pointerScript } from '../pointer'
import { TWO_FRAMES } from '../pages'
import type { BrowserPages, Page } from '../pages'
import { sleep } from './types'

export const CLICK_PAUSE_MS = 100

/** Two animation frames: what a click, a scroll and the zoom put-back wait for. */
export const frames = (page: Page): Promise<unknown> => page.view.send('Runtime.evaluate', { expression: TWO_FRAMES, awaitPromise: true })

export const press = async (page: Page, type: string, params: Record<string, unknown>): Promise<void> => void (await page.view.send('Input.dispatchMouseEvent', { type, ...params }))

/**
 * B4.5: two animation frames first, then the three mouse events (a click sent at once after a load is sometimes lost: docs/SDK-FACTS.md).
 * 120b B5: waldo sees where the model clicks, on a shown page only; a failure of the pointer never stops the click.
 */
export async function clickAt(page: Page, pages: BrowserPages, x: number, y: number): Promise<void> {
  await frames(page)
  if (page.placement !== 'parked') await page.view.send('Runtime.evaluate', { expression: pointerScript(x, y, pages.pointerColors()), awaitPromise: true }).catch(() => undefined)
  await press(page, 'mouseMoved', { x, y })
  await press(page, 'mousePressed', { x, y, button: 'left', clickCount: 1 })
  await press(page, 'mouseReleased', { x, y, button: 'left', clickCount: 1 })
  await sleep(CLICK_PAUSE_MS)
}
