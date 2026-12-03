import type { Page } from './pages'

/**
 * Slice 141: acting on an element by its number (B1) and the scroll chain with its report (B5). The numbers come from the registry `read_page` stores on the
 * top window (`window[Symbol.for('claunes.read')]`, contract C1 of slice 138); this file only reads it.
 */

export type Located = { ok: true; x: number; y: number; label: string } | { ok: false; text: string }

/** A word of the page for a sentence: whitespace collapsed, trimmed. Shared by the scripts below, as source text. */
const HELPERS = `
  const clean = (v) => String(v == null ? '' : v).replace(/\\s+/g, ' ').trim()
  const roleOf = (e) => e.getAttribute('role') || e.tagName.toLowerCase()
`

/** B1: the script that brings element `n` into view and answers where it is. `n` is a number the caller checked. */
export function locateScript(n: number, check: boolean): string {
  return `(async () => {
  ${HELPERS}
  const n = ${n}
  const check = ${check ? 'true' : 'false'}
  const reg = window[Symbol.for('claunes.read')]
  const el = reg && reg.elements && reg.elements[n - 1]
  if (!el) return { kind: 'none' }
  if (!el.isConnected) return { kind: 'gone' }
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' })
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  const rect = el.getBoundingClientRect()
  const lx = rect.left + rect.width / 2
  const ly = rect.top + rect.height / 2
  const frameChain = []
  let win = el.ownerDocument.defaultView
  while (win && win.frameElement) {
    frameChain.push(win.frameElement)
    win = win.frameElement.ownerDocument.defaultView
  }
  let px = lx
  let py = ly
  for (const f of frameChain) {
    const fr = f.getBoundingClientRect()
    px += fr.left + f.clientLeft
    py += fr.top + f.clientTop
  }
  const x = Math.round(px)
  const y = Math.round(py)
  if (!(x >= 0 && x < innerWidth && y >= 0 && y < innerHeight)) return { kind: 'outside' }
  if (check) {
    const describe = (hit) => {
      const dlg = hit.closest('[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]')
      if (dlg) {
        const name = (clean(dlg.getAttribute('aria-label')) || clean(dlg.innerText)).slice(0, 40)
        return name ? roleOf(dlg) + ' "' + name + '"' : roleOf(dlg)
      }
      const name = clean(hit.getAttribute('aria-label')) || clean(hit.innerText) || clean(hit.value) || clean(hit.placeholder) || clean(hit.title)
      return name ? roleOf(hit) + ' "' + name.slice(0, 80) + '"' : roleOf(hit)
    }
    const hit = el.ownerDocument.elementFromPoint(lx, ly)
    let ok = !!hit && (hit === el || el.contains(hit) || hit.contains(el))
    if (!ok && hit && el.labels) for (const l of el.labels) if (hit === l || l.contains(hit)) ok = true
    if (!ok) return { kind: 'covered', by: hit ? describe(hit) : 'nothing' }
    let cx = lx
    let cy = ly
    for (const f of frameChain) {
      const fr = f.getBoundingClientRect()
      cx += fr.left + f.clientLeft
      cy += fr.top + f.clientTop
      const above = f.ownerDocument.elementFromPoint(cx, cy)
      if (above !== f) return { kind: 'covered', by: above ? describe(above) : 'nothing' }
    }
  }
  return { kind: 'ok', x, y, label: (reg.labels && reg.labels[n - 1]) || 'element ' + n }
})()`
}

/** B1: `element` must be an integer of at least 1; an exception or no value counts as an element that does not exist. */
export async function locate(page: Page, element: unknown, check: boolean): Promise<Located> {
  const none = (): Located => ({ ok: false, text: `There is no element ${String(element)}. Read the page first.` })
  if (typeof element !== 'number' || !Number.isInteger(element) || element < 1) return none()
  let answer: { result?: { value?: unknown } } | undefined
  try {
    answer = await page.view.send('Runtime.evaluate', { expression: locateScript(element, check), awaitPromise: true, returnByValue: true })
  } catch {
    return none()
  }
  const value = answer?.result?.value as { kind?: string; x?: number; y?: number; label?: string; by?: string } | undefined
  if (!value || typeof value !== 'object') return none()
  switch (value.kind) {
    case 'ok':
      if (typeof value.x !== 'number' || typeof value.y !== 'number' || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return none()
      return { ok: true, x: value.x, y: value.y, label: value.label ?? `element ${element}` }
    case 'gone':
      return { ok: false, text: `Element ${element} is no longer on the page. Read the page again.` }
    case 'outside':
      return { ok: false, text: `Element ${element} could not be brought into view.` }
    case 'covered':
      return { ok: false, text: `Element ${element} is covered by ${value.by ?? 'nothing'}. Close it or click by coordinates.` }
    default:
      return none()
  }
}

export interface ScrollEntry {
  what: string
  left: number
  top: number
  maxLeft: number
  maxTop: number
}
export type ScrollSpot = { left: number; top: number; maxLeft: number; maxTop: number } | null

/** B5: the document and frame chain under a page point, innermost scroller first, with the scrolled elements kept for `CHAIN_AFTER_SCRIPT`. */
export function chainScript(x: number, y: number): string {
  return `(() => {
  ${HELPERS}
  const reg = window[Symbol.for('claunes.read')]
  let doc = document
  let px = ${x}
  let py = ${y}
  let el = doc.elementFromPoint(px, py)
  const frameStack = []
  let closed = false
  while (el && (el.tagName === 'IFRAME' || el.tagName === 'FRAME')) {
    let inner = null
    try { inner = el.contentDocument } catch (e) { inner = null }
    if (!inner) { closed = true; break }
    const fr = el.getBoundingClientRect()
    px -= fr.left + el.clientLeft
    py -= fr.top + el.clientTop
    frameStack.push(el)
    doc = inner
    el = doc.elementFromPoint(px, py)
  }
  const frameNumber = (f) => {
    const i = reg && reg.frames ? reg.frames.indexOf(f) : -1
    return i >= 0 ? i + 1 : 0
  }
  const found = []
  const entries = []
  const add = (e, what, win, isDoc) => {
    found.push(e)
    const maxLeft = isDoc ? e.scrollWidth - win.innerWidth : e.scrollWidth - e.clientWidth
    const maxTop = isDoc ? e.scrollHeight - win.innerHeight : e.scrollHeight - e.clientHeight
    entries.push({ what, left: Math.round(e.scrollLeft), top: Math.round(e.scrollTop), maxLeft: Math.max(0, Math.round(maxLeft)), maxTop: Math.max(0, Math.round(maxTop)) })
  }
  let level = frameStack.length
  let cur = el || doc.documentElement
  let curDoc = doc
  while (true) {
    const holder = level > 0 ? frameStack[level - 1] : null
    const n = holder ? frameNumber(holder) : 0
    const suffix = holder && n ? ' (frame ' + n + ')' : ''
    const win = curDoc.defaultView
    for (let e = cur; e; e = e.parentElement) {
      if (e === curDoc.scrollingElement) continue
      const cs = win.getComputedStyle(e)
      const sx = (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && e.scrollWidth > e.clientWidth
      const sy = (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && e.scrollHeight > e.clientHeight
      if (!sx && !sy) continue
      const label = clean(e.getAttribute('aria-label'))
      add(e, (label ? roleOf(e) + ' "' + label + '"' : roleOf(e)) + suffix, win, false)
    }
    if (curDoc.scrollingElement) add(curDoc.scrollingElement, holder ? (n ? 'the page of frame ' + n : 'the page of a frame') : 'the page', win, true)
    if (!holder) break
    curDoc = holder.ownerDocument
    cur = holder.parentElement
    level -= 1
  }
  window[Symbol.for('claunes.scroll')] = found
  return { closed, entries }
})()`
}

/** B5: the stored elements measured again, `null` for one that is gone. */
export const CHAIN_AFTER_SCRIPT = `(() => {
  const found = window[Symbol.for('claunes.scroll')] || []
  return found.map((e) => {
    const win = e.ownerDocument && e.ownerDocument.defaultView
    if (!e.isConnected || !win) return null
    const isDoc = e === e.ownerDocument.scrollingElement
    const maxLeft = isDoc ? e.scrollWidth - win.innerWidth : e.scrollWidth - e.clientWidth
    const maxTop = isDoc ? e.scrollHeight - win.innerHeight : e.scrollHeight - e.clientHeight
    return { left: Math.round(e.scrollLeft), top: Math.round(e.scrollTop), maxLeft: Math.max(0, Math.round(maxLeft)), maxTop: Math.max(0, Math.round(maxTop)) }
  })
})()`

const ends = (spot: { left: number; top: number; maxLeft: number; maxTop: number }, dx: number, dy: number): string => {
  let notes = ''
  if (dx > 0 && spot.left >= spot.maxLeft) notes += ' At the right end.'
  if (dx < 0 && spot.left <= 0) notes += ' At the left end.'
  if (dy > 0 && spot.top >= spot.maxTop) notes += ' At the bottom.'
  if (dy < 0 && spot.top <= 0) notes += ' At the top.'
  return notes
}

const sentence = (what: string, s: { left: number; top: number; maxLeft: number; maxTop: number }, dx: number, dy: number): string =>
  `Scrolled ${what} to (${s.left}, ${s.top}) of (${s.maxLeft}, ${s.maxTop}).${ends(s, dx, dy)}`

/** B5: what the wheel did, from the chain before and after it. */
export function scrollReport(before: ScrollEntry[], after: ScrollSpot[], dx: number, dy: number, x: number, y: number, closed: boolean): string {
  for (let i = 0; i < before.length; i += 1) {
    const now = after[i]
    const was = before[i]!
    if (now && (now.left !== was.left || now.top !== was.top)) return sentence(was.what, now, dx, dy)
  }
  for (const was of before) {
    if ((dx !== 0 && was.maxLeft > 0) || (dy !== 0 && was.maxTop > 0)) return sentence(was.what, was, dx, dy)
  }
  if (closed) return 'The wheel turned over a frame that is not readable.'
  return `Nothing scrolled at (${x}, ${y}).`
}
