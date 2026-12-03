/**
 * Slice 147a: how an element is named, valued and labelled by its row, and how the text of a page is read without the parts that are switched off.
 * `LABEL_HELPERS` is source text for scripts that run in the page (`read_page` now, the action snapshot of 147b later); nothing here runs in Node.
 */

export const NAME_MAX = 80
export const INVALID_NAME_MAX = 300
export const INVALID_MAX = 20

/**
 * Defines, in the page: clean(value, max), isInert(el), isAriaHidden(el), isField(el), nameOf(el, max), valueOf(el), rowOf(el, name),
 * messageOf(el), stateOf(el) ('' | 'checked' | 'unchecked' | 'mixed') and textOf(root).
 * Insert as `${LABEL_HELPERS}` at the top of an IIFE. It declares no name outside that list.
 */
export const LABEL_HELPERS = String.raw`
  function clean(value, max) { return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max) }
  function isInert(el) { return !!el.closest('[inert]') }
  function isAriaHidden(el) { return !!el.closest('[aria-hidden="true"]') }
  function isField(el) {
    const tag = el.tagName.toLowerCase()
    if (tag === 'textarea' || tag === 'select') return true
    if (tag !== 'input') return false
    const type = String(el.getAttribute('type') || '').toLowerCase()
    return ['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'hidden'].indexOf(type) < 0
  }
  function nameOf(el, max) {
    const ids = String(el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean)
    if (ids.length > 0) {
      const parts = []
      for (const id of ids) {
        const target = el.ownerDocument.getElementById(id)
        if (!target) continue
        const text = target === el ? clean(el.getAttribute('aria-label')) : clean(target.innerText) || clean(target.getAttribute('aria-label'))
        if (text) parts.push(text)
      }
      const joined = clean(parts.join(' '), max)
      if (joined) return joined
    }
    const label = clean(el.getAttribute('aria-label'), max)
    if (label) return label
    const labelled = el.labels && el.labels[0] ? clean(el.labels[0].innerText, max) : ''
    if (labelled) return labelled
    if (!isField(el)) {
      const text = clean(el.innerText, max)
      if (text) return text
    }
    if (el.tagName.toLowerCase() === 'input') {
      const type = String(el.getAttribute('type') || '').toLowerCase()
      if (type === 'button' || type === 'submit' || type === 'reset') {
        const text = clean(el.value, max)
        if (text) return text
      }
    }
    for (const attr of ['placeholder', 'title', 'name']) {
      const text = clean(el.getAttribute(attr), max)
      if (text) return text
    }
    return ''
  }
  function valueOf(el) {
    if (!isField(el)) return null
    if (String(el.getAttribute('type') || '').toLowerCase() === 'password') return null
    if (el.tagName.toLowerCase() === 'select') {
      const option = el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex] : null
      return option ? clean(option.text != null ? option.text : option.innerText, 80) : ''
    }
    return clean(el.value, 80)
  }
  function rowOf(el, name) {
    if (el.closest('th, [role="columnheader"]')) return ''
    const rowEl = el.closest('tr, [role="row"]')
    if (!rowEl) return ''
    for (const cell of rowEl.querySelectorAll('td, [role="gridcell"], [role="cell"], [role="rowheader"]')) {
      const input = cell.querySelector('input:not([type="checkbox"]):not([type="radio"]):not([type="password"]), textarea')
      const text = clean(input ? input.value : cell.innerText, 40)
      if (!text) continue
      return text === name || (name.length > text.length && name.endsWith(' ' + text)) ? '' : text
    }
    return ''
  }
  function messageOf(el) {
    for (const attr of ['aria-errormessage', 'aria-describedby']) {
      const parts = []
      for (const id of String(el.getAttribute(attr) || '').split(/\s+/).filter(Boolean)) {
        const target = el.ownerDocument.getElementById(id)
        const text = target ? clean(target.innerText) : ''
        if (text) parts.push(text)
      }
      const joined = clean(parts.join(' '), 300)
      if (joined) return joined
    }
    return ''
  }
  function stateOf(el) {
    const tag = el.tagName.toLowerCase()
    const type = String(el.getAttribute('type') || '').toLowerCase()
    if (tag === 'input' && (type === 'checkbox' || type === 'radio')) return el.checked ? 'checked' : 'unchecked'
    const aria = el.getAttribute('aria-checked')
    if (aria === 'true') return 'checked'
    if (aria === 'false') return 'unchecked'
    if (aria === 'mixed') return 'mixed'
    return ''
  }
  function textOf(root) {
    if (!root.querySelector('[inert]')) return root.innerText || ''
    const parts = []
    for (const node of root.childNodes) {
      if (node.nodeType === 3) { parts.push(clean(node.textContent)); continue }
      if (node.nodeType !== 1) continue
      const tag = node.tagName.toUpperCase()
      if (isInert(node) || tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEMPLATE') continue
      if (node.ownerDocument.defaultView.getComputedStyle(node).display === 'none') continue
      parts.push(node.querySelector('[inert]') ? textOf(node) : node.innerText || '')
    }
    return parts.filter((part) => part !== '').join('\n')
  }
`
