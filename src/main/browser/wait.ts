import type { Page } from './pages'

/** Slice 140a (B1): waiting for a text on the page, in the page and its same-site frames. */
export const WAIT_POLL_MS = 200
export const WAIT_DEFAULT_MS = 10_000
export const WAIT_MIN_MS = 1_000
export const WAIT_MAX_MS = 30_000
export const WAIT_TEXT_MAX = 200
export const NAVIGATE_WAIT_MS = 10_000
export const NAVIGATE_BUDGET_MS = 35_000

export type Want = { text: string } | { gone: string }

/** B2: a value counts when it is a string whose trimmed length is 1 to `WAIT_TEXT_MAX`. */
export const countsAsText = (value: unknown): value is string => typeof value === 'string' && value.trim().length >= 1 && value.trim().length <= WAIT_TEXT_MAX

/** B1.1: true when the text (whitespace made one space, case kept) is in the body of the top document or of a same-site frame, to depth 5. */
export function waitScript(text: string): string {
  return `(() => {
  const clean = (s) => String(s == null ? '' : s).replace(/\\s+/g, ' ').trim();
  const want = clean(${JSON.stringify(text)});
  const has = (doc, depth) => {
    if (doc.body && clean(doc.body.innerText).includes(want)) return true;
    if (depth >= 5) return false;
    for (const f of doc.querySelectorAll('iframe, frame')) {
      let d = null;
      try { d = f.contentDocument } catch (e) {}
      if (d && has(d, depth + 1)) return true;
    }
    return false;
  };
  return has(document, 0);
})()`
}

export interface WaitDeps {
  now(): number
  sleep(ms: number): Promise<void>
}

const realDeps: WaitDeps = { now: () => Date.now(), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }

/** B1.2: polls every 200 ms until the want is met or `timeoutMs` has passed. A rejected or failed evaluate counts as "not there". */
export async function waitForText(page: Page, want: Want, timeoutMs: number, deps: WaitDeps = realDeps): Promise<{ met: boolean; ms: number }> {
  const text = 'text' in want ? want.text : want.gone
  const start = deps.now()
  for (;;) {
    let present = false
    try {
      const answer = await page.view.send('Runtime.evaluate', { expression: waitScript(text), returnByValue: true })
      present = answer?.result?.value === true
    } catch {
      present = false
    }
    const met = 'text' in want ? present : !present
    if (met) return { met: true, ms: deps.now() - start }
    if (deps.now() - start >= timeoutMs) return { met: false, ms: timeoutMs }
    await deps.sleep(WAIT_POLL_MS)
  }
}

/** B1.3. */
export function waitLine(want: Want, outcome: { met: boolean; ms: number }): string {
  const s = Number((outcome.ms / 1000).toFixed(1))
  if ('text' in want) return outcome.met ? `Found "${want.text}" after ${s} s.` : `Not found after ${s} s: "${want.text}".`
  return outcome.met ? `"${want.gone}" is gone after ${s} s.` : `Still there after ${s} s: "${want.gone}".`
}
