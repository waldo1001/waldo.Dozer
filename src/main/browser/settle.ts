import { INVALID_MAX, INVALID_NAME_MAX, LABEL_HELPERS, NAME_MAX } from './label'

/**
 * Slice 142b (B3): what the page looks like before and after a click, a typed text or a key. `snapshotScript` reads the open dialogs (the page and its same-site
 * frames), the state of the element the model acted on and the field that has the focus; `effectLines` tells the difference as the lines the model reads.
 * Slice 147b (B1 to B3): the focus is a field with a number the page keeps, a click by x/y watches the element under the point, and the fields the page marks invalid are listed.
 */
export interface Snapshot {
  dialogs: Array<{ key: string; text: string; buttons: Array<{ label: string; x: number; y: number }> }>
  target: { checked: string | null; value: string | null } | null
  /** Slice 147b: the element that has the focus (`null` for none, the body or a frame that cannot be read); `id` is a number the page keeps for it. */
  focus: { id: number; label: string; checked: string | null; value: string | null } | null
  /** Slice 147b: the visible fields with `aria-invalid="true"` that are not inert, at most `INVALID_MAX`. */
  invalid: Array<{ id: number; label: string }>
}

export const SETTLE_STEP_MS = 100
export const SETTLE_STEPS = 10

const VALUE_CUT = 80
const INVALID_LINES = 5

/**
 * An IIFE for `Runtime.evaluate` in the top context with `returnByValue: true`. `element` is a checked integer or null. `point` (a click by x/y) is the point whose element
 * is watched: with `mark` true the script finds the element under it and stores it under `Symbol.for('claunes.point')`, with `mark` false it reads that store.
 */
export function snapshotScript(element: number | null, point: { x: number; y: number } | null = null, mark = false): string {
  if (element !== null && (!Number.isInteger(element) || element < 1)) throw new Error('snapshotScript needs an integer of at least 1')
  if (point !== null && !(Number.isFinite(point.x) && Number.isFinite(point.y))) throw new Error('snapshotScript needs a point of finite numbers')
  return `(() => {
  // claunes-snapshot
  const ELEMENT = ${element === null ? 'null' : element}
  const POINT = ${point === null ? 'null' : JSON.stringify({ x: point.x, y: point.y })}
  const MARK = ${mark ? 'true' : 'false'}
  const NAME_MAX = ${NAME_MAX}, INVALID_NAME_MAX = ${INVALID_NAME_MAX}, INVALID_MAX = ${INVALID_MAX}
  const DIALOG = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]'
  const BUTTON = 'button, [role="button"], a[href], input[type="button"], input[type="submit"]'
  const CHECKS = '[role="checkbox"], [role="switch"], [role="radio"], [role="menuitemcheckbox"], [role="menuitemradio"]'
  ${LABEL_HELPERS}
  const visible = (el) => {
    const rect = el.getBoundingClientRect()
    if (!(rect.width > 0 && rect.height > 0)) return false
    const view = el.ownerDocument.defaultView
    return !view || view.getComputedStyle(el).visibility !== 'hidden'
  }
  // C3: the centre of the element in its own document plus the box of every frame element up the chain.
  // A password is never read: not as the focused field, not as the element acted on (read_page carries only that a field is a password).
  const secret = (el) => el.tagName === 'INPUT' && String(el.type || el.getAttribute('type') || '').toLowerCase() === 'password'
  const where = (el, offset) => {
    const rect = el.getBoundingClientRect()
    return { x: Math.round(offset.x + rect.left + rect.width / 2), y: Math.round(offset.y + rect.top + rect.height / 2) }
  }
  const readable = (frame) => {
    try {
      return frame.contentDocument || null
    } catch (e) {
      return null
    }
  }
  // B1: a number the page keeps for an element, first id 1, on the top window.
  const top = window
  const ids = top[Symbol.for('claunes.ids')] || (top[Symbol.for('claunes.ids')] = { map: new WeakMap(), next: 1 })
  const idOf = (el) => {
    if (!ids.map.has(el)) ids.map.set(el, ids.next++)
    return ids.map.get(el)
  }
  const checkedOf = (el) => {
    const isBox = el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')
    const checked = isBox ? String(el.checked) : el.getAttribute('aria-checked')
    return checked === undefined ? null : checked
  }
  const targetOf = (el) => {
    const checked = checkedOf(el)
    return { checked, value: typeof el.value === 'string' && checked == null && !secret(el) ? el.value : null }
  }
  // B1: <role> "<name>" value "<value>" in row "<row>" [state], the form of an element line of read_page without its place.
  const labelOf = (el, max) => {
    const tag = el.tagName.toLowerCase()
    const type = String(el.getAttribute('type') || '').toLowerCase()
    const role = el.getAttribute('role') || (tag === 'input' && (type === 'checkbox' || type === 'radio') ? type : tag)
    const name = nameOf(el, max)
    const value = valueOf(el)
    const row = rowOf(el, name)
    const state = stateOf(el)
    return role + ' "' + name + '"' + (value !== null && value !== undefined ? ' value "' + value + '"' : '') + (row ? ' in row "' + row + '"' : '') + (state ? ' [' + state + ']' : '')
  }
  const dialogs = []
  const invalid = []
  const walk = (doc, path, offset, depth) => {
    for (const dlg of doc.querySelectorAll(DIALOG)) {
      if (dialogs.length >= 5) break
      if (!visible(dlg)) continue
      const text = clean(dlg.innerText, 500)
      const buttons = []
      for (const button of dlg.querySelectorAll(BUTTON)) {
        if (buttons.length >= 10) break
        if (!visible(button)) continue
        const kind = button.getAttribute('role') || button.tagName.toLowerCase()
        const name = clean(button.getAttribute('aria-label') || button.innerText || button.value || button.getAttribute('title') || '', 80)
        const at = where(button, offset)
        buttons.push({ label: kind + ' "' + name + '"', x: at.x, y: at.y })
      }
      dialogs.push({ key: path.join('/') + '|' + (dlg.getAttribute('role') || dlg.tagName.toLowerCase()) + '|' + text.slice(0, 200), text, buttons })
    }
    for (const el of doc.querySelectorAll('[aria-invalid="true"]')) {
      if (invalid.length >= INVALID_MAX) break
      if (!visible(el) || isInert(el)) continue
      const label = labelOf(el, INVALID_NAME_MAX)
      const message = messageOf(el)
      invalid.push({ id: idOf(el), label: message ? label + ': ' + message : label })
    }
    if (depth >= 5) return
    const frames = doc.querySelectorAll('iframe, frame')
    for (let i = 0; i < frames.length; i++) {
      const inner = readable(frames[i])
      if (!inner) continue
      const box = frames[i].getBoundingClientRect()
      walk(inner, path.concat([i]), { x: offset.x + box.left + frames[i].clientLeft, y: offset.y + box.top + frames[i].clientTop }, depth + 1)
    }
  }
  walk(document, [], { x: 0, y: 0 }, 0)
  // B1: the element under the point, down through frames of the same site (the frame box plus its border, as the scroll chain does).
  const underPoint = () => {
    let doc = document
    let px = POINT.x
    let py = POINT.y
    let hit = doc.elementFromPoint(px, py)
    for (let depth = 0; hit && (hit.tagName === 'IFRAME' || hit.tagName === 'FRAME') && depth < 10; depth++) {
      const inner = readable(hit)
      if (!inner) break
      const box = hit.getBoundingClientRect()
      px -= box.left + hit.clientLeft
      py -= box.top + hit.clientTop
      const deeper = inner.elementFromPoint(px, py)
      if (!deeper) break
      doc = inner
      hit = deeper
    }
    return hit
  }
  let target = null
  if (ELEMENT !== null) {
    const reg = window[Symbol.for('claunes.read')]
    const el = reg && reg.elements && reg.elements[ELEMENT - 1]
    if (el && el.isConnected) target = targetOf(el)
  } else if (POINT !== null) {
    if (MARK) {
      const hit = underPoint()
      window[Symbol.for('claunes.point')] = (hit && (hit.closest(CHECKS) || hit.closest('input, textarea, select'))) || null
    }
    const el = window[Symbol.for('claunes.point')]
    if (el && el.isConnected) target = targetOf(el)
  }
  let active = document.activeElement
  for (let depth = 0; active && (active.tagName === 'IFRAME' || active.tagName === 'FRAME') && depth < 10; depth++) {
    const inner = readable(active)
    const next = inner && inner.activeElement
    if (!next) break
    active = next
  }
  let focus = null
  if (active && active.tagName !== 'BODY' && active.tagName !== 'HTML' && active.tagName !== 'IFRAME' && active.tagName !== 'FRAME') {
    const state = targetOf(active)
    if (state.value === null && !secret(active) && active.isContentEditable) state.value = active.innerText
    focus = { id: idOf(active), label: labelOf(active, NAME_MAX), checked: state.checked, value: typeof state.value === 'string' ? state.value : null }
  }
  return { dialogs, target, focus, invalid }
})()`
}

const cutValue = (value: string | null): string => String(value).slice(0, VALUE_CUT)

/** The `Checked` line, else the `Value` line, of two states of one element; `null` when neither changed. */
function changeLine(before: { checked: string | null; value: string | null }, after: { checked: string | null; value: string | null }): string | null {
  if (before.checked !== after.checked) return `Checked: ${before.checked} -> ${after.checked}`
  if (before.value !== after.value) return `Value: "${cutValue(before.value)}" -> "${cutValue(after.value)}"`
  return null
}

/**
 * B4.4 and 147b B2: the lines that tell what an action caused. A new address says everything and stands alone. In order: the dialogs, a Checked or Value line, a Focus
 * line (only without an element number), the fields that became invalid. `pointed` is true for a click by x/y, whose element under the point is `target`.
 */
export function effectLines(before: Snapshot, after: Snapshot | null, element: number | null, urlBefore: string, urlAfter: string, pointed = false): string[] {
  if (urlAfter !== urlBefore) return [`Address: ${urlAfter}`]
  if (after === null) return []
  const lines: string[] = []
  const beforeKeys = new Set(before.dialogs.map((d) => d.key))
  const afterKeys = new Set(after.dialogs.map((d) => d.key))
  if (before.dialogs.some((d) => !afterKeys.has(d.key))) lines.push('Dialog closed.')
  for (const dialog of after.dialogs) {
    if (beforeKeys.has(dialog.key)) continue
    lines.push(`Dialog opened: "${dialog.text}"`)
    for (const button of dialog.buttons) lines.push(`  ${button.label} at (${button.x}, ${button.y})`)
  }
  let changed = false
  if ((element !== null || pointed) && before.target && after.target) {
    const line = changeLine(before.target, after.target)
    if (line !== null) {
      lines.push(line)
      changed = true
    }
  }
  if (element === null && after.focus) {
    if (before.focus && before.focus.id === after.focus.id) {
      if (!changed) {
        const line = changeLine(before.focus, after.focus)
        if (line !== null) lines.push(line)
      }
    } else lines.push(`Focus: ${after.focus.label}`)
  }
  const seen = new Set((before.invalid ?? []).map((f) => f.id))
  const fresh = (after.invalid ?? []).filter((f) => !seen.has(f.id)).slice(0, INVALID_LINES)
  for (const field of fresh) lines.push(`Invalid: ${field.label}`)
  return lines
}
