import { cut } from './toolset/types'

/**
 * Slice 142a (B1, B2): the grid of the last `read_page` as text. The script reads the grid by its number from the registry `read_page` keeps on the top window
 * (slice 138, C1) and answers every column, the ones scrolled out of view too; `formatTable` turns the answer into the lines the model reads.
 */
export type TableValue =
  | { kind: 'none' }
  | { kind: 'gone' }
  | { kind: 'column'; missing: string; cols: string[] }
  | { kind: 'ok'; name: string; frame: number; cols: string[]; picked: string[]; rows: string[][]; rowCount: number; partial: boolean }

export const TABLE_ROW_MAX = 200
export const TABLE_CELL_MAX = 80

/** B1: an IIFE for `Runtime.evaluate` in the top context with `returnByValue: true`. `n` is a checked integer; `columns` enters through `JSON.stringify` (null: all). */
export function tableScript(n: number, columns: string[] | null): string {
  if (!Number.isInteger(n) || n < 1) throw new Error('tableScript needs an integer of at least 1')
  return `(() => {
  const N = ${n}
  const WANT = ${JSON.stringify(columns)}
  const ROW_MAX = ${TABLE_ROW_MAX}
  const CELL_MAX = ${TABLE_CELL_MAX}
  // The grid selector of slice 139 (GRID_SELECTOR in src/main/browser/readPage.ts, B1.7): its registry numbers the grids, so its definition of a grid wins and a layout table is not one.
  const SCOPE = 'table:not([role="presentation"]):not([role="none"]), [role="grid"], [role="treegrid"]'
  const clean = (value) => String(value == null ? '' : value).replace(/\\s+/g, ' ').trim().slice(0, CELL_MAX)
  const reg = window[Symbol.for('claunes.read')]
  const grid = reg && reg.grids && reg.grids[N - 1]
  if (!grid) return { kind: 'none' }
  if (!grid.isConnected) return { kind: 'gone' }
  const own = (list) => Array.prototype.filter.call(list, (el) => el.closest(SCOPE) === grid)
  const rows = own(grid.querySelectorAll('tr, [role="row"]'))
  const headerCells = (row) => own(row.querySelectorAll('th, [role="columnheader"]'))
  const dataCells = (row) => own(row.querySelectorAll('td, [role="gridcell"], [role="cell"]'))
  const allCells = (row) => own(row.querySelectorAll('td, th, [role="gridcell"], [role="cell"], [role="rowheader"]'))
  const headerRows = rows.filter((row) => headerCells(row).length > 0)
  const dataRows = rows.filter((row) => dataCells(row).length > 0)
  let cols
  if (headerRows.length > 0) cols = headerCells(headerRows[0]).map((cell, i) => clean(cell.innerText) || 'Column ' + (i + 1))
  else cols = dataRows.length > 0 ? allCells(dataRows[0]).map((cell, i) => 'Column ' + (i + 1)) : []
  const value = (cell) => {
    const box = cell.querySelector('input[type="checkbox"], input[type="radio"]')
    if (box) return clean(String(box.checked))
    const aria = cell.matches('[role="checkbox"][aria-checked], [role="switch"][aria-checked]') ? cell : cell.querySelector('[role="checkbox"][aria-checked], [role="switch"][aria-checked]')
    if (aria) return clean(aria.getAttribute('aria-checked'))
    const field = cell.querySelector('input, textarea')
    if (field) return clean(field.value)
    const select = cell.querySelector('select')
    if (select) return clean(select.selectedIndex >= 0 && select.options[select.selectedIndex] ? select.options[select.selectedIndex].text : '')
    return clean(cell.innerText)
  }
  let picks = cols.map((name, i) => i)
  let picked = cols
  if (WANT) {
    picks = []
    for (const name of WANT) {
      const at = cols.indexOf(name)
      if (at < 0) return { kind: 'column', missing: name, cols }
      picks.push(at)
    }
    picked = WANT
  }
  const out = dataRows.slice(0, ROW_MAX).map((row) => {
    const cells = allCells(row)
    return picks.map((at) => (cells[at] ? value(cells[at]) : ''))
  })
  const aria = Number(grid.getAttribute('aria-rowcount'))
  const partial = aria > dataRows.length + headerRows.length
  const name = clean(grid.getAttribute('aria-label')) || clean((grid.querySelector('caption') || {}).innerText)
  const holder = grid.ownerDocument && grid.ownerDocument.defaultView ? grid.ownerDocument.defaultView.frameElement : null
  const at = holder && reg.frames ? Array.prototype.indexOf.call(reg.frames, holder) : -1
  return { kind: 'ok', name, frame: at + 1, cols, picked, rows: out, rowCount: dataRows.length, partial }
})()`
}

const number = (n: number): string => n.toLocaleString('en-US')

/** B2: the header line, the picked names and one line per row with tabs between the cells, cut at 20,000 characters. */
export function formatTable(n: number, value: Extract<TableValue, { kind: 'ok' }>): string {
  const head = `Grid ${n} "${value.name}": ${number(value.rowCount)} rows x ${number(value.cols.length)} columns${value.partial ? ', only the drawn rows' : ''}${value.frame > 0 ? ` (frame ${value.frame})` : ''}`
  const lines = [head, value.picked.join('\t'), ...value.rows.map((row) => row.join('\t')), ...(value.rowCount > TABLE_ROW_MAX ? [`(${TABLE_ROW_MAX} of ${number(value.rowCount)} rows listed)`] : [])]
  return cut(lines.join('\n'))
}
