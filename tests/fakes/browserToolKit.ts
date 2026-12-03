import { createBrowserKit } from './fakeBrowserHost'
import { browserTools } from '../../src/main/browser/tools'

// Slice 138 (B6): the helpers every per-tool test of the browser toolset shares, moved from tests/browserTools.test.ts.

// Slice 112b (B10.4): every tool but read_console first puts its page's zoom back and waits two frames, so each action starts with one
// Runtime.evaluate of its own that these tests step over.
export const REZOOM_FRAMES = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))'
// Slice 142b: click, type and press_key take a snapshot of the page before and after (withEffects); the tests that count what a tool sends step over those too.
export const isSnapshotEvaluate = (s: { method: string; params: Record<string, unknown> }): boolean => s.method === 'Runtime.evaluate' && String(s.params['expression']).includes('claunes-snapshot')
export const onlyTheFrameWait = (view: { sent: Array<{ method: string; params: Record<string, unknown> }> }, start: number): boolean =>
  view.sent.slice(start).every((s) => isSnapshotEvaluate(s) || (s.method === 'Runtime.evaluate' && s.params['expression'] === REZOOM_FRAMES))

export async function setup() {
  const kit = createBrowserKit({ pointerColors: () => ({ fill: '#112233', outline: '#445566' }) })
  const view = await kit.viewOf('s1')
  const tools = browserTools(kit.pages, 's1')
  return { ...kit, view, tools }
}
