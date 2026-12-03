/**
 * Slice 142b (B3): what the page looks like before and after a click, a typed text or a key. `snapshotScript` reads the open dialogs (the page and its same-site
 * frames), the state of the element the model acted on and the field that has the focus; `effectLines` tells the difference as the lines the model reads.
 */
export interface Snapshot {
  dialogs: Array<{ key: string; text: string; buttons: Array<{ label: string; x: number; y: number }> }>
  target: { checked: string | null; value: string | null } | null
  focus: string | null
}

export const SETTLE_STEP_MS = 100
export const SETTLE_STEPS = 10

const VALUE_CUT = 80

/** An IIFE for `Runtime.evaluate` in the top context with `returnByValue: true`. `element` is a checked integer or null. */
export function snapshotScript(element: number | null): string {
  if (element !== null && (!Number.isInteger(element) || element < 1)) throw new Error('snapshotScript needs an integer of at least 1')
  return `(() => {
  // claunes-snapshot
  const ELEMENT = ${element === null ? 'null' : element}
  const DIALOG = '[role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]'
  const BUTTON = 'button, [role="button"], a[href], input[type="button"], input[type="submit"]'
  const clean = (value, max) => String(value == null ? '' : value).replace(/\\s+/g, ' ').trim().slice(0, max)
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
  const dialogs = []
  const walk = (doc, path, offset, depth) => {
    for (const dlg of doc.querySelectorAll(DIALOG)) {
      if (dialogs.length >= 5) return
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
    if (depth >= 5) return
    const frames = doc.querySelectorAll('iframe, frame')
    for (let i = 0; i < frames.length; i++) {
      let inner = null
      try {
        inner = frames[i].contentDocument
      } catch (e) {
        inner = null
      }
      if (!inner) continue
      const box = frames[i].getBoundingClientRect()
      walk(inner, path.concat([i]), { x: offset.x + box.left + frames[i].clientLeft, y: offset.y + box.top + frames[i].clientTop }, depth + 1)
    }
  }
  walk(document, [], { x: 0, y: 0 }, 0)
  let target = null
  if (ELEMENT !== null) {
    const reg = window[Symbol.for('claunes.read')]
    const el = reg && reg.elements && reg.elements[ELEMENT - 1]
    if (el && el.isConnected) {
      const isBox = el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio')
      const checked = isBox ? String(el.checked) : el.getAttribute('aria-checked')
      target = { checked: checked === undefined ? null : checked, value: typeof el.value === 'string' && checked == null && !secret(el) ? el.value : null }
    }
  }
  let active = document.activeElement
  for (let depth = 0; active && (active.tagName === 'IFRAME' || active.tagName === 'FRAME') && depth < 10; depth++) {
    let inner = null
    try {
      inner = active.contentDocument && active.contentDocument.activeElement
    } catch (e) {
      inner = null
    }
    if (!inner) break
    active = inner
  }
  let focus = null
  if (active && !secret(active)) focus = typeof active.value === 'string' ? active.value : active.isContentEditable ? active.innerText : null
  return { dialogs, target, focus: typeof focus === 'string' ? focus : null }
})()`
}

const cutValue = (value: string | null): string => String(value).slice(0, VALUE_CUT)

/** B4.4: the lines that tell what an action caused. A new address says everything and stands alone. */
export function effectLines(before: Snapshot, after: Snapshot | null, element: number | null, urlBefore: string, urlAfter: string): string[] {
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
  if (element !== null) {
    if (before.target && after.target) {
      if (before.target.checked !== after.target.checked) lines.push(`Checked: ${before.target.checked} -> ${after.target.checked}`)
      else if (before.target.value !== after.target.value) lines.push(`Value: "${cutValue(before.target.value)}" -> "${cutValue(after.target.value)}"`)
    }
  } else if (typeof before.focus === 'string' && typeof after.focus === 'string' && before.focus !== after.focus) {
    lines.push(`Value: "${cutValue(before.focus)}" -> "${cutValue(after.focus)}"`)
  }
  return lines
}
