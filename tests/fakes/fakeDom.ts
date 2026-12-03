import { READ_PAGE_SCRIPT, type ReadValue } from '../../src/main/browser/readPage'

// A tiny DOM, enough for READ_PAGE_SCRIPT and the helpers of label.ts (the repo has no jsdom): elements with a tag, attributes, text and children,
// text nodes, the selectors the scripts use, `id` lookup, labels, values and a settable box. The real DOM is proven in the smoke (slices 139, 147a).

export interface FakeBox {
  left: number
  top: number
  width: number
  height: number
}
export interface FakeProps {
  value?: string
  checked?: boolean
  labels?: FakeNode[]
  options?: FakeNode[]
  selectedIndex?: number
  rect?: FakeBox
  display?: string
}
export interface FakeDocument {
  defaultView: unknown
  baseURI: string
  title: string
  body: FakeNode
  documentElement: FakeNode
  querySelectorAll(selector: string): FakeNode[]
  getElementById(id: string): FakeNode | null
}

export class FakeText {
  readonly nodeType = 3
  constructor(readonly textContent: string) {}
}

export class FakeNode {
  readonly nodeType = 1
  parentElement: FakeNode | null = null
  readonly childNodes: Array<FakeNode | FakeText> = []
  clientLeft = 0
  clientTop = 0
  clientWidth = 100
  clientHeight = 20
  ownerDocument!: FakeDocument
  constructor(
    private readonly tag: string,
    readonly attrs: Record<string, string> = {},
    private readonly text = '',
    readonly props: FakeProps = {}
  ) {}
  get tagName(): string {
    return this.tag.toUpperCase()
  }
  get children(): FakeNode[] {
    return this.childNodes.filter((n): n is FakeNode => n instanceof FakeNode)
  }
  /** Like a browser's: the own text, then the text of every child, line by line; the inert state is not looked at. */
  get innerText(): string {
    const parts = [this.text, ...this.childNodes.map((n) => (n instanceof FakeText ? n.textContent : n.innerText))]
    return parts.filter((p) => p !== '').join('\n')
  }
  get textContent(): string {
    return this.innerText
  }
  get value(): string | undefined {
    return ['input', 'textarea', 'select'].includes(this.tag.toLowerCase()) ? (this.props.value ?? this.attrs.value ?? '') : undefined
  }
  get checked(): boolean {
    return this.props.checked ?? false
  }
  get labels(): FakeNode[] | undefined {
    return this.props.labels
  }
  get options(): FakeNode[] | undefined {
    return this.props.options
  }
  get selectedIndex(): number {
    return this.props.selectedIndex ?? -1
  }
  add(...nodes: Array<FakeNode | FakeText | string>): this {
    for (const n of nodes) {
      const node = typeof n === 'string' ? new FakeText(n) : n
      if (node instanceof FakeNode) node.parentElement = this
      this.childNodes.push(node)
    }
    return this
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null
  }
  getBoundingClientRect() {
    const r = this.props.rect ?? { left: 0, top: 0, width: 100, height: 20 }
    return { left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height, width: r.width, height: r.height }
  }
  getComputedStyleOf(): { visibility: string; overflowX: string; overflowY: string; display: string } {
    return { visibility: 'visible', overflowX: 'visible', overflowY: 'visible', display: this.props.display ?? 'block' }
  }
  private simple(sel: string): boolean {
    const tag = /^[a-z]+/.exec(sel)?.[0]
    if (tag && tag !== this.tag.toLowerCase()) return false
    for (const m of sel.slice(tag?.length ?? 0).matchAll(/(:not\()?\[([a-z-]+)(?:="([^"]*)")?\]\)?/g)) {
      const name = m[2]!
      const has = m[3] === undefined ? name in this.attrs : this.attrs[name] === m[3]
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

/** A document around `body`: every node gets its `ownerDocument`; `defaultView.getComputedStyle` answers visible, overflow visible and the node's `display`. */
export function makeDoc(...body: FakeNode[]): FakeDocument {
  const root = new FakeNode('html')
  const doc: FakeDocument = {
    defaultView: undefined,
    baseURI: 'http://x/',
    title: 'T',
    body: new FakeNode('body'),
    documentElement: root,
    querySelectorAll: (s: string) => root.querySelectorAll(s),
    getElementById: (id: string) => root.querySelectorAll(`[id="${id}"]`)[0] ?? null
  }
  doc.defaultView = { getComputedStyle: (el: FakeNode) => el.getComputedStyleOf(), frameElement: null }
  root.add(doc.body.add(...body))
  const tree = (n: FakeNode): void => {
    n.ownerDocument = doc
    n.children.forEach(tree)
  }
  tree(root)
  return doc
}

/** Runs READ_PAGE_SCRIPT on `body`: the value and the registry the script stores under `Symbol.for('claunes.read')`. */
export function runReadFull(body: FakeNode[]): { value: ReadValue; registry: { elements: unknown[]; labels: string[]; frames: unknown[]; grids: unknown[] } } {
  const doc = makeDoc(...body)
  const run = new Function('document', 'location', 'innerWidth', 'innerHeight', 'window', `return ${READ_PAGE_SCRIPT}`)
  const win: Record<symbol, unknown> = {}
  const value = run(doc, { href: 'http://x/' }, 1280, 800, win) as ReadValue
  return { value, registry: win[Symbol.for('claunes.read')] as never }
}

export function runRead(body: FakeNode[]): ReadValue {
  return runReadFull(body).value
}
