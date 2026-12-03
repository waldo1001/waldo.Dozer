import { z } from 'zod'
import { formatTable, tableScript, type TableValue } from '../table'
import { fail, type BrowserTool } from './types'

/** Slice 142a (B2): the grid of the last `read_page` by its number, every column. It takes its turn in the queue like `read_page`. */
export const readTable: BrowserTool = {
  name: 'read_table',
  kind: 'read',
  description:
    'Read a grid from the last read_page by its number: every column, also the ones scrolled out of view, one line per row with tabs between the cells. columns: only these column names.',
  schema: { grid: z.number(), columns: z.array(z.string()).optional() },
  async handle(page, input) {
    const grid = input['grid']
    if (typeof grid !== 'number' || !Number.isInteger(grid) || grid < 1) return fail(`There is no grid ${String(grid)}. Read the page first.`)
    const asked = input['columns']
    const columns = Array.isArray(asked) && asked.length > 0 && asked.every((c) => typeof c === 'string') ? (asked as string[]) : null
    let value: TableValue = { kind: 'none' }
    try {
      const answer = await page.view.send('Runtime.evaluate', { expression: tableScript(grid, columns), returnByValue: true })
      const got = answer?.result?.value as { kind?: unknown } | undefined
      if (!answer?.exceptionDetails && got && typeof got === 'object' && (got.kind === 'gone' || got.kind === 'column' || got.kind === 'ok')) value = got as TableValue
    } catch {
      // an evaluate that fails counts as none
    }
    if (value.kind === 'gone') return fail(`Grid ${grid} is no longer on the page. Read the page again.`)
    if (value.kind === 'column') {
      const list = Array.isArray(value.cols) ? value.cols : []
      return fail(`Grid ${grid} has no column "${value.missing}". Columns: ${list.slice(0, 20).join(', ')}${list.length > 20 ? ', ...' : ''}`)
    }
    if (value.kind === 'ok') return { text: formatTable(grid, value) }
    return fail(`There is no grid ${grid}. Read the page first.`)
  }
}
