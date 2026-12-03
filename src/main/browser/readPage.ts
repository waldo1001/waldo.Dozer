import { PAGE_WIDTH } from '../../shared/browser'
import { SIGN_IN_TEXT } from './signIn'

/** Slice 139 (B1, B3): `read_page` reads the page and the frames of the same site, numbers what can be clicked and describes it as text. */

export interface ReadElement {
  n: number
  role: string
  name: string
  row: string
  state: '' | 'checked' | 'unchecked' | 'mixed'
  x: number
  y: number
  frame: number
  off: boolean
  dialog: number
}
export interface ReadFrame {
  n: number
  src: string
  readable: boolean
  x: number
  y: number
  w: number
  h: number
}
export interface ReadDialog {
  frame: number
  role: string
  text: string
}
export interface ReadGrid {
  n: number
  name: string
  rows: number
  cols: number
  frame: number
}
export interface ReadValue {
  url: string
  title: string
  password: boolean
  dialogs: ReadDialog[]
  frames: ReadFrame[]
  texts: Array<{ frame: number; text: string }>
  cut: boolean
  elements: ReadElement[]
  total: number
  grids: ReadGrid[]
}

export const ELEMENT_MAX = 300
export const FRAME_MAX = 20
export const FRAME_DEPTH = 5
export const GRID_MAX = 20
export const DIALOG_MAX = 5
export const TEXT_MAX = 20000

const ELEMENT_SELECTOR = [
  'a[href]',
  'button',
  'input',
  'select',
  'textarea',
  '[role="button"]',
  '[role="link"]',
  '[contenteditable="true"]',
  'summary',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="tab"]',
  '[role="option"]',
  '[role="combobox"]',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="treeitem"]'
].join(', ')
const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]'
const GRID_SELECTOR = 'table:not([role="presentation"]):not([role="none"]), [role="grid"], [role="treegrid"]'
const ROW_SELECTOR = 'tr, [role="row"]'
const CELL_SELECTOR = 'td, th, [role="gridcell"], [role="cell"], [role="rowheader"]'
/** The column headers: kept out of CELL_SELECTOR, so the row label of an element never picks one up (B1.4). */
const HEADER_SELECTOR = 'th, [role="columnheader"]'

/**
 * B1: one self-contained expression, evaluated in the top context. It walks the page and its frames (a frame of another site has no document to read: it is
 * listed as a box), returns a `ReadValue` and stores the registry of contract C1 (`elements`, `labels`, `frames`, `grids`) under `Symbol.for('claunes.read')`.
 */
export const READ_PAGE_SCRIPT = String.raw`(() => {
  const ELEMENT_MAX = ${ELEMENT_MAX}, FRAME_MAX = ${FRAME_MAX}, FRAME_DEPTH = ${FRAME_DEPTH}, GRID_MAX = ${GRID_MAX}, DIALOG_MAX = ${DIALOG_MAX}, TEXT_MAX = ${TEXT_MAX}
  const ELEMENTS = '${ELEMENT_SELECTOR}'
  const DIALOGS = '${DIALOG_SELECTOR}'
  const GRIDS = '${GRID_SELECTOR}'
  const ROWS = '${ROW_SELECTOR}'
  const CELLS = '${CELL_SELECTOR}'
  const HEADERS = '${HEADER_SELECTOR}'
  const clean = (value, max) => String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max)
  const isVisible = (el) => {
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && el.ownerDocument.defaultView.getComputedStyle(el).visibility !== 'hidden'
  }
  const meet = (a, b) => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) })
  const registry = { elements: [], labels: [], frames: [], grids: [] }
  const out = { url: location.href, title: document.title, password: false, dialogs: [], frames: [], texts: [], cut: false, elements: [], total: 0, grids: [] }
  let room = TEXT_MAX
  const closestGrid = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (p.matches(GRIDS)) return p
    return null
  }
  const walk = (doc, n, depth, ox, oy, clip) => {
    const win = doc.defaultView
    const dialogIndex = new Map()
    for (const d of doc.querySelectorAll(DIALOGS)) {
      if (out.dialogs.length >= DIALOG_MAX) break
      if (!isVisible(d)) continue
      out.dialogs.push({ frame: n, role: d.getAttribute('role') || d.tagName.toLowerCase(), text: clean(d.innerText, 500) })
      dialogIndex.set(d, out.dialogs.length)
    }
    for (const grid of doc.querySelectorAll(GRIDS)) {
      if (registry.grids.length >= GRID_MAX) break
      if (!isVisible(grid)) continue
      const rows = [...grid.querySelectorAll(ROWS)].filter((row) => closestGrid(row) === grid)
      const cellsOf = (row) => [...row.querySelectorAll(CELLS)].filter((cell) => closestGrid(cell) === grid)
      const headersOf = (row) => [...row.querySelectorAll(HEADERS)].filter((cell) => closestGrid(cell) === grid)
      const dataRows = rows.filter((row) => cellsOf(row).some((cell) => cell.matches('td, [role="gridcell"], [role="cell"]')))
      let cols = 0
      const headed = rows.find((row) => headersOf(row).length > 0)
      if (headed) cols = headersOf(headed).length
      else if (rows[0]) cols = cellsOf(rows[0]).length
      if (dataRows.length === 0 && cols === 0) continue
      const caption = grid.querySelector('caption')
      out.grids.push({ n: registry.grids.length + 1, name: clean(grid.getAttribute('aria-label') || (caption ? caption.innerText : ''), 80), rows: dataRows.length, cols, frame: n })
      registry.grids.push(grid)
    }
    if (!out.password) for (const input of doc.querySelectorAll('input[type="password"]')) if (isVisible(input)) { out.password = true; break }
    const body = doc.body ? doc.body.innerText || '' : ''
    if (body.length > room) out.cut = true
    if (room > 0 && body.length > 0) {
      out.texts.push({ frame: n, text: body.slice(0, room) })
      room -= Math.min(room, body.length)
    }
    for (const el of doc.querySelectorAll(ELEMENTS)) {
      if (!isVisible(el)) continue
      out.total += 1
      if (registry.elements.length >= ELEMENT_MAX) continue
      const tag = el.tagName.toLowerCase()
      const type = String(el.getAttribute('type') || '').toLowerCase()
      const role = el.getAttribute('role') || (tag === 'input' && (type === 'checkbox' || type === 'radio') ? type : tag)
      let name = ''
      for (const candidate of [el.getAttribute('aria-label'), el.innerText, el.value, el.placeholder, el.title, el.name]) {
        name = clean(candidate, 80)
        if (name) break
      }
      let row = ''
      const rowEl = el.closest(ROWS)
      if (rowEl) {
        for (const cell of rowEl.querySelectorAll(CELLS)) {
          const text = clean(cell.innerText, 40)
          if (text) { row = text; break }
        }
        if (row === name) row = ''
      }
      let state = ''
      if (tag === 'input' && (type === 'checkbox' || type === 'radio')) state = el.checked ? 'checked' : 'unchecked'
      else {
        const aria = el.getAttribute('aria-checked')
        if (aria === 'true') state = 'checked'
        else if (aria === 'false') state = 'unchecked'
        else if (aria === 'mixed') state = 'mixed'
      }
      const rect = el.getBoundingClientRect()
      let box = { l: rect.left + ox, t: rect.top + oy, r: rect.right + ox, b: rect.bottom + oy }
      for (let p = el.parentElement; p; p = p.parentElement) {
        const style = win.getComputedStyle(p)
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
        const pr = p.getBoundingClientRect()
        box = meet(box, { l: pr.left + ox, t: pr.top + oy, r: pr.right + ox, b: pr.bottom + oy })
      }
      box = meet(box, clip)
      const x = Math.round(rect.left + rect.width / 2 + ox)
      const y = Math.round(rect.top + rect.height / 2 + oy)
      const dialogEl = el.closest(DIALOGS)
      const number = registry.elements.length + 1
      out.elements.push({ n: number, role, name, row, state, x, y, frame: n, off: !(x >= box.l && x < box.r && y >= box.t && y < box.b), dialog: (dialogEl && dialogIndex.get(dialogEl)) || 0 })
      registry.elements.push(el)
      registry.labels.push(role + ' "' + name + '"' + (row ? ' in row "' + row + '"' : ''))
    }
    if (depth >= FRAME_DEPTH) return
    for (const f of doc.querySelectorAll('iframe, frame')) {
      if (registry.frames.length >= FRAME_MAX) break
      const rect = f.getBoundingClientRect()
      const fx = rect.left + (f.clientLeft || 0) + ox
      const fy = rect.top + (f.clientTop || 0) + oy
      const w = f.clientWidth || 0
      const h = f.clientHeight || 0
      let inner = null
      try { inner = f.contentDocument } catch (e) { inner = null }
      if (inner && !inner.defaultView) inner = null
      let src = 'about:blank'
      try {
        if (inner) src = inner.location.href
        else {
          const origin = new URL(f.src, doc.baseURI).origin
          if (f.getAttribute('src') && origin !== 'null') src = origin
        }
      } catch (e) { src = 'about:blank' }
      const entry = { n: registry.frames.length + 1, src: src.slice(0, 120), readable: !!inner, x: Math.round(fx), y: Math.round(fy), w, h }
      out.frames.push(entry)
      registry.frames.push(f)
      if (inner) walk(inner, entry.n, depth + 1, fx, fy, meet(clip, { l: fx, t: fy, r: fx + w, b: fy + h }))
    }
  }
  walk(document, 0, 0, 0, 0, { l: 0, t: 0, r: innerWidth, b: innerHeight })
  window[Symbol.for('claunes.read')] = registry
  return out
})()`

/** B1.8: only whether a visible password field is on the page or in a frame of the same site. */
export const SIGN_IN_SCRIPT = String.raw`(() => {
  const found = (doc, depth) => {
    for (const input of doc.querySelectorAll('input[type="password"]')) {
      const rect = input.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0 && doc.defaultView.getComputedStyle(input).visibility !== 'hidden') return true
    }
    if (depth >= ${FRAME_DEPTH}) return false
    for (const f of doc.querySelectorAll('iframe, frame')) {
      let inner = null
      try { inner = f.contentDocument } catch (e) { inner = null }
      if (inner && inner.defaultView && found(inner, depth + 1)) return true
    }
    return false
  }
  try { return found(document, 0) } catch (e) { return false }
})()`

const grouped = (n: number): string => n.toLocaleString('en-US')
const stateOf = (e: ReadElement): string => (e.state ? ` [${e.state}]` : '')
const labelOf = (e: ReadElement): string => `${e.role} "${e.name}"${e.row ? ` in row "${e.row}"` : ''}`

/** B3: the text `read_page` answers. */
export function formatRead(value: ReadValue, pageHeight: number, signIn: boolean): string {
  const lines = [`Size: ${PAGE_WIDTH}x${pageHeight}`, `URL: ${value.url}`, `Title: ${value.title}`, signIn ? SIGN_IN_TEXT : 'Sign-in: no', '']
  value.dialogs.forEach((dialog, i) => {
    lines.push(dialog.frame === 0 ? `Dialog (${dialog.role}): "${dialog.text}"` : `Dialog (frame ${dialog.frame}, ${dialog.role}): "${dialog.text}"`)
    for (const e of value.elements.filter((candidate) => candidate.dialog === i + 1)) lines.push(`  ${e.n}. ${labelOf(e)}${stateOf(e)} at (${e.x}, ${e.y})${e.off ? ' (off screen)' : ''}`)
    lines.push('')
  })
  if (value.frames.length > 0) {
    lines.push('Frames:')
    for (const f of value.frames) lines.push(`frame ${f.n} ${f.src}${f.readable ? '' : ' (not readable)'} at (${f.x}, ${f.y}) ${f.w}x${f.h}`)
    lines.push('')
  }
  lines.push('Text:')
  for (const t of value.texts) {
    if (t.frame !== 0) lines.push(`--- frame ${t.frame} ---`)
    lines.push(t.text)
  }
  if (value.cut) lines.push('(text cut at 20,000 characters)')
  lines.push('')
  const listed = value.elements.filter((e) => e.dialog === 0)
  if (listed.length === 0) lines.push('Elements: none')
  else {
    lines.push('Elements:')
    for (const e of listed) lines.push(`${e.n}. ${labelOf(e)}${stateOf(e)} at (${e.x}, ${e.y})${e.frame !== 0 ? ` (frame ${e.frame})` : ''}${e.off ? ' (off screen)' : ''}`)
  }
  if (value.total > ELEMENT_MAX) lines.push(`(${grouped(value.elements.length)} of ${grouped(value.total)} elements listed)`)
  if (value.grids.length > 0) {
    lines.push('', 'Grids:')
    for (const g of value.grids) lines.push(`grid ${g.n} "${g.name}": ${g.rows} rows x ${g.cols} columns${g.frame !== 0 ? ` (frame ${g.frame})` : ''}`)
  }
  return lines.join('\n')
}
