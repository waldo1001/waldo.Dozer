import { describe, expect, it } from 'vitest'
import { READ_PAGE_SCRIPT, SIGN_IN_SCRIPT, formatRead, type ReadElement, type ReadValue } from '../src/main/browser/readPage'
import { SIGN_IN_TEXT } from '../src/main/browser/signIn'
import { loadOutcome } from '../src/main/browser/toolset/load'
import { createBrowserKit } from './fakes/fakeBrowserHost'

// Slice 139 (B1, B3, B4): the read_page script, its text, and the sign-in hint after a load.

const el = (n: number, over: Partial<ReadElement> = {}): ReadElement => ({ n, role: 'button', name: `B${n}`, row: '', state: '', x: n, y: n * 2, frame: 0, off: false, dialog: 0, ...over })
const value = (over: Partial<ReadValue> = {}): ReadValue => ({
  url: 'https://a.example/',
  title: 'A page',
  password: false,
  dialogs: [],
  frames: [],
  texts: [{ frame: 0, text: 'Hi' }],
  cut: false,
  elements: [],
  total: 0,
  grids: [],
  ...over
})

describe('formatRead (T2 to T5)', () => {
  it('T2: dialogs, frames, texts, elements and grids, line for line', () => {
    const v = value({
      dialogs: [{ frame: 1, role: 'alertdialog', text: 'The field No. cannot be found.' }],
      frames: [
        { n: 1, src: 'about:srcdoc', readable: true, x: 0, y: 48, w: 1280, h: 500 },
        { n: 2, src: 'https://other.example', readable: false, x: 0, y: 0, w: 0, h: 0 }
      ],
      texts: [
        { frame: 0, text: 'Shell text' },
        { frame: 1, text: 'Inner text\nsecond line' }
      ],
      elements: [
        el(1, { role: 'button', name: 'Shell button' }),
        el(2, { name: 'New', frame: 1 }),
        el(12, { role: 'checkbox', name: 'Register Time', row: 'USER.J', state: 'checked', x: 5363, y: 377, frame: 1, off: true }),
        el(14, { name: 'OK', x: 411, y: 537, frame: 1, dialog: 1 })
      ],
      total: 4,
      grids: [{ n: 1, name: 'User Setup', rows: 10, cols: 45, frame: 1 }]
    })
    expect(formatRead(v, 800, false)).toBe(
      [
        'Size: 1280x800',
        'URL: https://a.example/',
        'Title: A page',
        'Sign-in: no',
        '',
        'Dialog (frame 1, alertdialog): "The field No. cannot be found."',
        '  14. button "OK" at (411, 537)',
        '',
        'Frames:',
        'frame 1 about:srcdoc at (0, 48) 1280x500',
        'frame 2 https://other.example (not readable) at (0, 0) 0x0',
        '',
        'Text:',
        'Shell text',
        '--- frame 1 ---',
        'Inner text',
        'second line',
        '',
        'Elements:',
        '1. button "Shell button" at (1, 2)',
        '2. button "New" at (2, 4) (frame 1)',
        '12. checkbox "Register Time" in row "USER.J" [checked] at (5363, 377) (frame 1) (off screen)',
        '',
        'Grids:',
        'grid 1 "User Setup": 10 rows x 45 columns (frame 1)'
      ].join('\n')
    )
  })

  it('a dialog of the page itself has no frame in its line', () => {
    const v = value({ dialogs: [{ frame: 0, role: 'dialog', text: 'Sure?' }], elements: [el(1, { name: 'Yes', dialog: 1, off: true })], total: 1 })
    expect(formatRead(v, 800, false).split('\n').slice(4, 8)).toEqual(['', 'Dialog (dialog): "Sure?"', '  1. button "Yes" at (1, 2) (off screen)', ''])
  })

  it('T3: nothing to list gives the short form', () => {
    expect(formatRead(value(), 800, false)).toBe(['Size: 1280x800', 'URL: https://a.example/', 'Title: A page', 'Sign-in: no', '', 'Text:', 'Hi', '', 'Elements: none'].join('\n'))
  })

  it('T4: the cut notes', () => {
    expect(formatRead(value({ cut: true }), 800, false)).toContain('Hi\n(text cut at 20,000 characters)\n\nElements: none')
    const many = (total: number) => value({ elements: Array.from({ length: 300 }, (_, i) => el(i + 1)), total })
    expect(formatRead(many(412), 800, false).split('\n').at(-1)).toBe('(300 of 412 elements listed)')
    expect(formatRead(many(1240), 800, false).split('\n').at(-1)).toBe('(300 of 1,240 elements listed)')
    expect(formatRead(many(300), 800, false)).not.toContain('elements listed')
  })

  it('T5: a sign-in makes the fourth line the hint', () => {
    expect(formatRead(value(), 800, true).split('\n')[3]).toBe(SIGN_IN_TEXT)
  })

  it('a state of unchecked or mixed is printed', () => {
    const v = value({ elements: [el(1, { role: 'radio', state: 'unchecked' }), el(2, { role: 'checkbox', state: 'mixed' })], total: 2 })
    expect(formatRead(v, 800, false)).toContain('1. radio "B1" [unchecked] at (1, 2)\n2. checkbox "B2" [mixed] at (2, 4)')
  })
})

describe('the scripts (T6)', () => {
  it('compile as expressions', () => {
    expect(() => new Function('return ' + READ_PAGE_SCRIPT)).not.toThrow()
    expect(() => new Function('return ' + SIGN_IN_SCRIPT)).not.toThrow()
  })
  it('READ_PAGE_SCRIPT holds the limits and selectors of the spec', () => {
    for (const part of ["Symbol.for('claunes.read')", '300', '20000', '[role="checkbox"]', 'alertdialog', 'type="password"']) expect(READ_PAGE_SCRIPT).toContain(part)
  })
})

describe('loadOutcome after a load (T10)', () => {
  const evaluates = (view: { sent: Array<{ method: string }> }) => view.sent.filter((s) => s.method === 'Runtime.evaluate').length
  it('asks SIGN_IN_SCRIPT and adds the hint when it answers true', async () => {
    const kit = createBrowserKit()
    const view = await kit.viewOf('s1')
    const page = await kit.pages.ensure('s1')
    view.evaluate(SIGN_IN_SCRIPT, true)
    const outcome = await loadOutcome(page, { kind: 'loaded', url: 'https://a/', title: 'A' })
    expect(outcome).toEqual({ result: { text: `Opened https://a/\nTitle: A\n${SIGN_IN_TEXT}` }, loaded: true, signIn: true })
    expect(view.sent.at(-1)).toMatchObject({ method: 'Runtime.evaluate', params: { expression: SIGN_IN_SCRIPT, returnByValue: true } })
  })
  it('a sign-in host counts even when the script says false', async () => {
    const kit = createBrowserKit()
    const view = await kit.viewOf('s1')
    const page = await kit.pages.ensure('s1')
    view.evaluate(SIGN_IN_SCRIPT, false)
    const outcome = await loadOutcome(page, { kind: 'loaded', url: 'https://login.live.com/', title: 'A' })
    expect(outcome).toEqual({ result: { text: `Opened https://login.live.com/\nTitle: A\n${SIGN_IN_TEXT}` }, loaded: true, signIn: true })
  })
  it('an ordinary page stays without the hint', async () => {
    const kit = createBrowserKit()
    const view = await kit.viewOf('s1')
    const page = await kit.pages.ensure('s1')
    view.evaluate(SIGN_IN_SCRIPT, false)
    expect(await loadOutcome(page, { kind: 'loaded', url: 'https://a/', title: 'A' })).toEqual({ result: { text: 'Opened https://a/\nTitle: A' }, loaded: true, signIn: false })
  })
  it('a rejecting evaluate counts as false', async () => {
    const kit = createBrowserKit()
    const view = await kit.viewOf('s1')
    const page = await kit.pages.ensure('s1')
    view.answers.set('Runtime.evaluate', () => {
      throw new Error('gone')
    })
    expect(await loadOutcome(page, { kind: 'loaded', url: 'https://a/', title: 'A' })).toEqual({ result: { text: 'Opened https://a/\nTitle: A' }, loaded: true, signIn: false })
  })
  it('an exception of the script counts as false', async () => {
    const kit = createBrowserKit()
    const view = await kit.viewOf('s1')
    const page = await kit.pages.ensure('s1')
    view.answers.set('Runtime.evaluate', { exceptionDetails: {} })
    expect((await loadOutcome(page, { kind: 'loaded', url: 'https://a/', title: 'A' })).signIn).toBe(false)
  })
  it('failed and timeout send nothing', async () => {
    const kit = createBrowserKit()
    const view = await kit.viewOf('s1')
    const page = await kit.pages.ensure('s1')
    const before = evaluates(view)
    await loadOutcome(page, { kind: 'failed', url: 'https://a/', description: 'ERR_X' })
    await loadOutcome(page, { kind: 'timeout', url: 'https://a/' })
    expect(evaluates(view)).toBe(before)
  })
})

// A tiny DOM, enough for the grid part of READ_PAGE_SCRIPT (the repo has no jsdom): elements with a tag, attributes and text, and the selectors the script uses.
class FakeNode {
  parentElement: FakeNode | null = null
  readonly children: FakeNode[] = []
  clientLeft = 0
  clientTop = 0
  clientWidth = 100
  clientHeight = 20
  ownerDocument!: { defaultView: unknown; baseURI: string }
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
  getBoundingClientRect() {
    return { left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20 }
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

function gridsOf(...body: FakeNode[]): ReadValue['grids'] {
  const root = new FakeNode('html')
  const doc = { defaultView: undefined as unknown, baseURI: 'http://x/', title: 'T', body: new FakeNode('body', {}, 'text'), documentElement: root, querySelectorAll: (s: string) => root.querySelectorAll(s) }
  const win = { getComputedStyle: () => ({ visibility: 'visible', overflowX: 'visible', overflowY: 'visible' }), frameElement: null }
  doc.defaultView = win
  const tree = (n: FakeNode): void => {
    n.ownerDocument = doc
    n.children.forEach(tree)
  }
  root.add(doc.body.add(...body))
  tree(root)
  const run = new Function('document', 'location', 'innerWidth', 'innerHeight', 'window', `return ${READ_PAGE_SCRIPT}`)
  const win2: Record<symbol, unknown> = {}
  return (run(doc, { href: 'http://x/' }, 1280, 800, win2) as ReadValue).grids
}

const cell = (role: string, text: string) => new FakeNode('div', { role }, text)

describe('grids of ARIA divs (B1.7)', () => {
  it('counts role=columnheader cells as the columns and role=row rows with a gridcell as the rows', () => {
    const grid = new FakeNode('div', { role: 'grid', 'aria-label': 'Aria' }).add(
      new FakeNode('div', { role: 'row' }).add(cell('columnheader', 'A'), cell('columnheader', 'B'), cell('columnheader', 'C')),
      new FakeNode('div', { role: 'row' }).add(cell('gridcell', '1'), cell('gridcell', '2'), cell('gridcell', '3'))
    )
    expect(gridsOf(grid)).toEqual([{ n: 1, name: 'Aria', rows: 1, cols: 3, frame: 0 }])
  })

  it('does not skip a grid that holds only its header row', () => {
    const grid = new FakeNode('div', { role: 'grid', 'aria-label': 'Head' }).add(new FakeNode('div', { role: 'row' }).add(cell('columnheader', 'A'), cell('columnheader', 'B')))
    expect(gridsOf(grid)).toEqual([{ n: 1, name: 'Head', rows: 0, cols: 2, frame: 0 }])
  })

  it('still counts the th cells of a table', () => {
    const table = new FakeNode('table', { 'aria-label': 'T' }).add(
      new FakeNode('tr').add(new FakeNode('th', {}, 'A'), new FakeNode('th', {}, 'B')),
      new FakeNode('tr').add(new FakeNode('td', {}, '1'), new FakeNode('td', {}, '2'))
    )
    expect(gridsOf(table)).toEqual([{ n: 1, name: 'T', rows: 1, cols: 2, frame: 0 }])
  })
})
