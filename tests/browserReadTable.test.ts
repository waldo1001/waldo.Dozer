import { describe, expect, it } from 'vitest'
import { TABLE_CELL_MAX, TABLE_ROW_MAX, formatTable, tableScript, type TableValue } from '../src/main/browser/table'
import { BROWSER_TOOL_LIST } from '../src/main/browser/toolset/index'
import { registeredBrowserTools } from '../src/main/browser/server'
import { setup } from './fakes/browserToolKit'

// Slice 142a: read_table (B1 the script, B2 the tool and its text).

const names = (n: number, prefix = 'Col'): string[] => Array.from({ length: n }, (_, i) => `${prefix} ${i + 1}`)
const ok = (over: Partial<Parameters<typeof formatTable>[1]> = {}): Parameters<typeof formatTable>[1] => ({
  kind: 'ok',
  name: 'User Setup',
  frame: 1,
  cols: names(45),
  picked: ['User ID', 'Register Time'],
  rows: [
    ['USER.A', 'false'],
    ['USER.J', 'true']
  ],
  rowCount: 10,
  partial: false,
  ...over
})

describe('tableScript (T1)', () => {
  it('compiles, carries the columns through JSON.stringify and reads the registry', () => {
    const all = tableScript(1, null)
    const some = tableScript(2, ['User ID', 'a"b'])
    expect(() => new Function('return ' + all)).not.toThrow()
    expect(() => new Function('return ' + some)).not.toThrow()
    expect(some).toContain(JSON.stringify(['User ID', 'a"b']))
    expect(some).toContain("Symbol.for('claunes.read')")
    expect(all).toContain('null')
    expect(TABLE_ROW_MAX).toBe(200)
    expect(TABLE_CELL_MAX).toBe(80)
  })
})

describe('formatTable (T2 to T4)', () => {
  it('T2: the header line, the picked names and one line per row with tabs', () => {
    expect(formatTable(1, ok())).toBe('Grid 1 "User Setup": 10 rows x 45 columns (frame 1)\nUser ID\tRegister Time\nUSER.A\tfalse\nUSER.J\ttrue')
  })

  it('T3: partial says only the drawn rows; more than 200 rows adds the count line and groups thousands', () => {
    expect(formatTable(1, ok({ partial: true, frame: 0 })).split('\n')[0]).toBe('Grid 1 "User Setup": 10 rows x 45 columns, only the drawn rows')
    const rows = Array.from({ length: 200 }, (_, i) => [`R${i}`, 'x'])
    const text = formatTable(1, ok({ rowCount: 1240, rows, frame: 0 }))
    expect(text.split('\n')[0]).toBe('Grid 1 "User Setup": 1,240 rows x 45 columns')
    expect(text.split('\n').at(-1)).toBe('(200 of 1,240 rows listed)')
  })

  it('T4: text over 20,000 characters is cut there with a line saying so', () => {
    const rows = Array.from({ length: 200 }, () => ['x'.repeat(80), 'y'.repeat(80)])
    const text = formatTable(1, ok({ rows, rowCount: 200 }))
    expect(text.endsWith('\n(cut at 20,000 characters)')).toBe(true)
    expect(text).toHaveLength(20_000 + '\n(cut at 20,000 characters)'.length)
  })
})

describe('read_table (T5 to T7)', () => {
  it('T5: none, gone and column answer the texts of B2', async () => {
    const { view, tools } = await setup()
    view.evaluate("Symbol.for('claunes.read')", { kind: 'none' })
    expect(await tools.read_table({ grid: 1 })).toEqual({ text: 'There is no grid 1. Read the page first.', isError: true })
    const gone = await setup()
    gone.view.evaluate("Symbol.for('claunes.read')", { kind: 'gone' })
    expect(await gone.tools.read_table({ grid: 2 })).toEqual({ text: 'Grid 2 is no longer on the page. Read the page again.', isError: true })
    const col = await setup()
    col.view.evaluate("Symbol.for('claunes.read')", { kind: 'column', missing: 'X', cols: names(25, 'C') })
    const result = await col.tools.read_table({ grid: 1, columns: ['X'] })
    expect(result.isError).toBe(true)
    expect(result.text).toBe(`Grid 1 has no column "X". Columns: ${names(20, 'C').join(', ')}, ...`)
  })

  it('T5: a grid that is not an integer of at least 1 sends nothing; a rejecting evaluate counts as none', async () => {
    const { view, tools } = await setup()
    expect(await tools.read_table({ grid: 0 })).toEqual({ text: 'There is no grid 0. Read the page first.', isError: true })
    expect(await tools.read_table({ grid: 1.5 })).toEqual({ text: 'There is no grid 1.5. Read the page first.', isError: true })
    expect(view.sentTo('Runtime.evaluate').filter((p) => String(p['expression']).includes("Symbol.for('claunes.read')"))).toHaveLength(0)
    const rejecting = await setup()
    rejecting.view.answers.set('Runtime.evaluate', () => {
      throw new Error('boom')
    })
    expect(await rejecting.tools.read_table({ grid: 1 })).toEqual({ text: 'There is no grid 1. Read the page first.', isError: true })
  })

  it('an ok value answers formatTable', async () => {
    const { view, tools } = await setup()
    view.evaluate("Symbol.for('claunes.read')", ok())
    expect(await tools.read_table({ grid: 1 })).toEqual({ text: formatTable(1, ok()) })
  })

  it('T6: columns that are empty or not an array mean all; a list is sent as it is', async () => {
    const { view, tools } = await setup()
    view.evaluate("Symbol.for('claunes.read')", { kind: 'none' })
    const sentScripts = (): string[] => view.sentTo('Runtime.evaluate').map((p) => String(p['expression'])).filter((e) => e.includes("Symbol.for('claunes.read')"))
    await tools.read_table({ grid: 1, columns: [] })
    await tools.read_table({ grid: 1, columns: 'x' })
    await tools.read_table({ grid: 1, columns: ['User ID'] })
    expect(sentScripts()).toEqual([tableScript(1, null), tableScript(1, null), tableScript(1, ['User ID'])])
  })

  it('T7: read_table is a read tool, queued, with the description of B2', () => {
    const tool = BROWSER_TOOL_LIST.find((t) => t.name === 'read_table')
    expect(tool).toBeDefined()
    expect(tool!.kind).toBe('read')
    expect(tool!.queued).toBeUndefined()
    expect(tool!.description).toBe(
      'Read a grid from the last read_page by its number: every column, also the ones scrolled out of view, one line per row with tabs between the cells. columns: only these column names.'
    )
    expect(registeredBrowserTools('read')).toContain('read_table')
  })
})

// A tiny DOM, enough for the row and cell walk of tableScript (the repo has no jsdom): elements with a tag, attributes and text, and the selectors the script uses.
// Copied in shape from the FakeNode of tests/browserReadPage.test.ts, which this slice does not edit.
class FakeNode {
  parentElement: FakeNode | null = null
  readonly children: FakeNode[] = []
  readonly isConnected = true
  ownerDocument: unknown = { defaultView: { frameElement: null } }
  constructor(
    readonly tagName: string,
    readonly attrs: Record<string, string> = {},
    readonly innerText = ''
  ) {}
  add(...nodes: FakeNode[]): this {
    for (const n of nodes) {
      n.parentElement = this
      this.children.push(n)
    }
    return this
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null
  }
  private simple(sel: string): boolean {
    const tag = /^[a-z]+/.exec(sel)?.[0]
    if (tag && tag !== this.tagName.toLowerCase()) return false
    for (const m of sel.matchAll(/(:not\()?\[([a-z-]+)="([^"]*)"\]\)?/g)) {
      const has = this.attrs[m[2]!] === m[3]
      if (m[1] ? has : !has) return false
    }
    return true
  }
  matches(selector: string): boolean {
    return selector.split(', ').some((s) => this.simple(s))
  }
  closest(selector: string): FakeNode | null {
    for (let p: FakeNode | null = this; p; p = p.parentElement) if (p.matches(selector)) return p
    return null
  }
  querySelector(selector: string): FakeNode | null {
    return this.querySelectorAll(selector)[0] ?? null
  }
  querySelectorAll(selector: string): FakeNode[] {
    const found: FakeNode[] = []
    const visit = (n: FakeNode): void => {
      for (const c of n.children) {
        if (c.matches(selector)) found.push(c)
        visit(c)
      }
    }
    visit(this)
    return found
  }
}

const runTable = (grid: FakeNode, n: number, columns: string[] | null): TableValue => {
  const win: Record<symbol, unknown> = { [Symbol.for('claunes.read')]: { elements: [], labels: [], frames: [], grids: [grid] } }
  return new Function('window', `return ${tableScript(n, columns)}`)(win) as TableValue
}
const cellOf = (role: string, text: string): FakeNode => new FakeNode('div', { role }, text)

describe('the rows of a grid (T8, slice 139 B1.7 over 142 B1.2)', () => {
  it('T8: a layout table inside a role=grid does not own the rows: the grid does, as read_page counts them', () => {
    const table = new FakeNode('table', { role: 'presentation' }).add(
      new FakeNode('tr', { role: 'row' }).add(cellOf('columnheader', 'A'), cellOf('columnheader', 'B')),
      new FakeNode('tr', { role: 'row' }).add(cellOf('gridcell', '1'))
    )
    const grid = new FakeNode('div', { role: 'grid', 'aria-label': 'P' }).add(table)
    const value = runTable(grid, 1, null)
    expect(value).toMatchObject({ kind: 'ok', name: 'P', cols: ['A', 'B'], picked: ['A', 'B'], rows: [['1', '']], rowCount: 1, partial: false })
    expect(tableScript(1, null)).toContain('table:not([role="presentation"]):not([role="none"]), [role="grid"], [role="treegrid"]')
  })

  it('T8: a plain table still reads its own header and rows', () => {
    const grid = new FakeNode('table', { 'aria-label': 'Plain' }).add(
      new FakeNode('tr').add(new FakeNode('th', {}, 'User ID'), new FakeNode('th', {}, 'Name')),
      new FakeNode('tr').add(new FakeNode('td', {}, 'USER.A'), new FakeNode('td', {}, 'Ann'))
    )
    expect(runTable(grid, 1, ['Name'])).toMatchObject({ kind: 'ok', cols: ['User ID', 'Name'], picked: ['Name'], rows: [['Ann']], rowCount: 1 })
  })
})
