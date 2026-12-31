/** Slice 112: a `PageHost` for tests. Nothing here loads a page or touches the network; CDP answers are scripted and events fire on demand. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserBounds, DozerEvents } from '../../src/shared/contracts'
import { BrowserPages, type BrowserPagesDeps } from '../../src/main/browser/pages'
import type { DownloadLike, PageHost, PageView } from '../../src/main/browser/host'
import { jarPartition, type JarOwner } from '../../src/main/browser/jar'

export type LoadOutcome = { kind: 'loaded'; title?: string } | { kind: 'failed'; code: number; description: string } | { kind: 'none' }

const fmt = (n: number): string => String(Math.round(n * 1000) / 1000)

/** B10.6: Electron keeps zoom per partition and origin (docs/SDK-FACTS.md). `about:blank` and anything that is not http(s) is one origin of its own. */
const originOf = (url: string): string => {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : 'about:blank'
  } catch {
    return 'about:blank'
  }
}

export class FakeView implements PageView {
  /** One line per call, in order: `place ...`, `load <url>`, `attach` (before the first CDP command), then the CDP method names. */
  readonly log: string[] = []
  readonly sent: Array<{ method: string; params: Record<string, unknown> }> = []
  readonly placements: Array<{ window: 'parking' | 'main' | 'own'; bounds: BrowserBounds; zoom: number }> = []
  readonly loads: string[] = []
  /** 120a B4: the `capture(width, height)` calls, and the base64 PNG one answers (null: the capture failed). */
  readonly captures: Array<{ width: number; height: number }> = []
  captureData: string | null = 'RkFLRVBORw=='
  readonly partition: string
  currentUrl = ''
  currentTitle = ''
  isLoading = false
  back = false
  forward = false
  closed = false
  stopped = 0
  reloaded = 0
  wentBack = 0
  wentForward = 0
  attached = false
  /** What a load does: the fake fires the matching event by itself, in a microtask. */
  outcome: LoadOutcome = { kind: 'loaded' }
  /** Scripted CDP answers by method; a function gets the params. */
  readonly answers = new Map<string, unknown | ((params: Record<string, unknown>) => unknown)>()
  /** 140b B6: frame id -> default execution context id, as the debugger's events would build it. */
  readonly contexts = new Map<string, number>()
  /** 148: while true, load, reload, goBack and goForward ask the decide function first; on `false` (or without one) they change nothing and fire no event. */
  staysOn = false
  private decide: (() => boolean) | null = null
  /** 254c: the answer to a page that asks for a new tab; `spawn` is how the host makes the view a page opened. */
  private tabDecide: ((url: string) => boolean) | null = null
  private readonly listeners = new Map<string, Array<(...args: any[]) => void>>()

  constructor(
    readonly owner: JarOwner,
    readonly onDownload: (item: DownloadLike, view: PageView) => void,
    /** `<partition> <origin>` to zoom, shared by every view of the host (B10.6). */
    private readonly zooms: Map<string, number> = new Map(),
    private readonly spawn: (() => FakeView) | null = null
  ) {
    this.partition = jarPartition(owner)
  }

  private get zoomKey(): string {
    return `${this.partition} ${originOf(this.currentUrl)}`
  }

  /** The zoom of this view's partition and current origin, 1 when none was set; assigning sets it for every view of that partition and origin. */
  get zoomFactor(): number {
    return this.zooms.get(this.zoomKey) ?? 1
  }
  set zoomFactor(value: number) {
    this.zooms.set(this.zoomKey, value)
  }

  /** Answers every `Runtime.evaluate` whose expression `match`es with `value`; the first match wins. */
  evaluate(match: string | RegExp, value: unknown): void {
    const previous = this.answers.get('Runtime.evaluate')
    this.answers.set('Runtime.evaluate', (params: Record<string, unknown>) => {
      const expression = String(params['expression'] ?? '')
      if (typeof match === 'string' ? expression.includes(match) : match.test(expression)) return { result: { value } }
      return typeof previous === 'function' ? previous(params) : (previous ?? { result: {} })
    })
  }

  async send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    if (!this.attached) {
      this.attached = true
      this.log.push('attach')
    }
    this.log.push(method)
    this.sent.push({ method, params })
    const answer = this.answers.get(method)
    if (typeof answer === 'function') return (answer as (p: Record<string, unknown>) => unknown)(params)
    if (answer !== undefined) return answer
    if (method === 'Runtime.evaluate' && String(params['expression']).includes('devicePixelRatio')) return { result: { value: 1 } }
    return { result: {} }
  }

  contextOf(frameId: string): number | null {
    return this.contexts.get(frameId) ?? null
  }

  async capture(width: number, height: number): Promise<string | null> {
    this.captures.push({ width, height })
    this.log.push(`capture ${width}x${height}`)
    return this.captureData
  }

  onStayAsked(decide: () => boolean): void {
    this.decide = decide
  }

  onTabAsked(decide: (url: string) => boolean): void {
    this.tabDecide = decide
  }

  /** 254c: calls the decide function as the real window open handler would; false when there is none. */
  askTab(url: string): boolean {
    return this.tabDecide === null ? false : this.tabDecide(url)
  }

  /** 254c: what the real view does on `window.open`: asks, and on yes makes the new view (not yet in a window) and fires `tab-opened`. */
  openTab(url: string): FakeView | null {
    if (!this.askTab(url) || this.spawn === null) return null
    const view = this.spawn()
    this.fire('tab-opened', view, url)
    return view
  }

  /** Calls the decide function as the real view would (a page that asks to stay); false when there is none. */
  askStay(): boolean {
    return this.decide === null ? false : this.decide()
  }

  /** 148: true when the page stays (the decide function said no, or there is none). */
  private stays(): boolean {
    return this.staysOn && this.decide?.() !== true
  }

  async load(url: string): Promise<void> {
    if (this.stays()) return
    this.log.push(`load ${url}`)
    this.loads.push(url)
    this.currentUrl = url
    this.settle()
  }

  private settle(): void {
    const outcome = this.outcome
    queueMicrotask(() => {
      if (outcome.kind === 'loaded') {
        if (outcome.title !== undefined) this.currentTitle = outcome.title
        this.fire('loaded')
      } else if (outcome.kind === 'failed') this.fire('failed', outcome.code, outcome.description, this.currentUrl)
    })
  }

  stop(): void {
    this.stopped += 1
  }
  reload(): void {
    if (this.stays()) return
    this.reloaded += 1
    this.settle()
  }
  goBack(): void {
    if (this.stays()) return
    this.wentBack += 1
    this.settle()
  }
  goForward(): void {
    if (this.stays()) return
    this.wentForward += 1
    this.settle()
  }
  canGoBack(): boolean {
    return this.back
  }
  canGoForward(): boolean {
    return this.forward
  }
  url(): string {
    return this.currentUrl
  }
  title(): string {
    return this.currentTitle
  }
  loading(): boolean {
    return this.isLoading
  }
  zoom(): number {
    return this.zoomFactor
  }
  place(window: 'parking' | 'main' | 'own', bounds: BrowserBounds, zoom: number): void {
    this.placements.push({ window, bounds, zoom })
    this.zoomFactor = zoom
    const at = bounds.x !== 0 || bounds.y !== 0 ? `${bounds.x},${bounds.y} ` : ''
    this.log.push(`place ${window} ${at}${bounds.width}x${bounds.height} zoom ${fmt(zoom)}`)
  }
  on(event: string, listener: (...args: any[]) => void): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
  }
  /** As the real view: `closed` fires once, when its contents are destroyed (by the app or by the page's own `window.close()`). */
  close(): void {
    if (this.closed) return
    this.closed = true
    this.log.push('close')
    this.fire('closed')
  }

  /** Fires an event as the real view would. */
  fire(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) listener(...args)
  }
  /** A main-frame navigation finished: the url changes and `navigated` fires. */
  navigate(url: string): void {
    this.currentUrl = url // zoom follows the origin it reads (B10.6): another origin has its own, 1 until set
    this.fire('navigated', url)
  }
  /** A console message as CDP sends it (`Runtime.consoleAPICalled`). */
  console(type: string, ...texts: string[]): void {
    this.fire('console', { type, args: texts.map((value) => ({ type: 'string', value })) })
  }
  sentTo(method: string): Array<Record<string, unknown>> {
    return this.sent.filter((s) => s.method === method).map((s) => s.params)
  }
}

export class FakeDownload implements DownloadLike {
  readonly log: string[] = []
  private readonly listeners = new Map<string, Array<(state: any) => void>>()
  received = 0
  /** Where `setSavePath` was told to write; `write` plays Chromium and puts bytes there. */
  savePath: string | null = null
  constructor(
    private readonly file = 'report.bin',
    private readonly size = 1000,
    private readonly address = 'https://files.example/get/report.bin'
  ) {}
  filename(): string {
    return this.file
  }
  url(): string {
    return this.address
  }
  totalBytes(): number {
    return this.size
  }
  receivedBytes(): number {
    return this.received
  }
  setSavePath(path: string): void {
    this.log.push(`setSavePath ${path}`)
    this.savePath = path
  }
  /** What Chromium does with the save path: the file appears (a fast download is complete while still "paused"). */
  write(content = 'data'): void {
    if (this.savePath === null) throw new Error('no save path yet')
    mkdirSync(dirname(this.savePath), { recursive: true })
    writeFileSync(this.savePath, content)
  }
  pause(): void {
    this.log.push('pause')
  }
  resume(): void {
    this.log.push('resume')
  }
  cancel(): void {
    this.log.push('cancel')
  }
  on(event: 'updated' | 'done', listener: (state: 'completed' | 'cancelled' | 'interrupted' | 'progressing') => void): void {
    this.log.push(`on ${event}`)
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
  }
  fire(event: 'updated' | 'done', state: 'completed' | 'cancelled' | 'interrupted' | 'progressing'): void {
    for (const listener of this.listeners.get(event) ?? []) listener(state)
  }
}

export class FakeBrowserHost implements PageHost {
  readonly views: FakeView[] = []
  readonly zooms = { main: 1, own: 1 }
  /** B10.6: the zoom Electron keeps per partition and origin, shared by every view. */
  readonly sharedZooms = new Map<string, number>()
  /** 254c: called with every view the host makes, before anyone uses it (to script its answers). */
  onViewMade: ((view: FakeView) => void) | null = null
  async create(owner: JarOwner, onDownload: (item: DownloadLike, view: PageView) => void): Promise<PageView> {
    return this.make(owner, onDownload)
  }
  private make(owner: JarOwner, onDownload: (item: DownloadLike, view: PageView) => void): FakeView {
    const view: FakeView = new FakeView(owner, onDownload, this.sharedZooms, () => this.make(owner, onDownload))
    this.views.push(view)
    this.onViewMade?.(view)
    return view
  }
  hostZoom(window: 'main' | 'own'): number {
    return this.zooms[window]
  }
}

export type PublishedEvent = { event: keyof DozerEvents; payload: unknown }

/** A `BrowserPages` on the fake host, with sessions mapped to owners. `s1` and `s2` are on profile p1 and p2; `chat` is on account a1; `nobody` has no owner. */
export function createBrowserKit(over: Partial<BrowserPagesDeps> & { stagingRoot?: string; owners?: Record<string, JarOwner | null>; downloadDirs?: Record<string, string | null>; viewed?: () => boolean } = {}) {
  const host = new FakeBrowserHost()
  const published: PublishedEvent[] = []
  const owners: Record<string, JarOwner | null> = {
    s1: { kind: 'profile', id: 'p1' },
    s2: { kind: 'profile', id: 'p2' },
    s3: { kind: 'profile', id: 'p1' },
    chat: { kind: 'account', id: 'a1' },
    nobody: null,
    ...(over.owners ?? {})
  }
  const downloadDirs: Record<string, string | null> = { s1: '/tmp/dozer-browser-test/downloads', chat: null, ...(over.downloadDirs ?? {}) }
  const pages = new BrowserPages({
    host,
    ownerOf: (id) => owners[id] ?? null,
    downloadDirOf: (id) => downloadDirs[id] ?? null,
    isViewed: over.viewed ?? (() => false),
    stagingRoot: over.stagingRoot ?? join(tmpdir(), `dozer-browser-test-staging-${process.pid}`, 'browser-downloads'),
    publish: (event, payload) => void published.push({ event, payload }),
    ...(over.fs ? { fs: over.fs } : {}),
    ...(over.now ? { now: over.now } : {}),
    ...(over.pointerColors ? { pointerColors: over.pointerColors } : {}),
    ...(over.confirmLeave ? { confirmLeave: over.confirmLeave } : {}),
    ...(over.modeOf ? { modeOf: over.modeOf } : {}),
    ...(over.window ? { window: over.window } : {})
  })
  /** The view of Claude's tab (tab 1 is made when there is none). */
  const viewOf = async (sessionId: string): Promise<FakeView> => (await pages.ensure(sessionId)).view as FakeView
  /** 254a: the views of the session's tabs, in the order of the tabs. */
  const viewsOf = (sessionId: string): FakeView[] => pages.tabsOf(sessionId).map((page) => page.view as FakeView)
  const states = (sessionId?: string) =>
    published.filter((p) => p.event === 'browser:state' && (sessionId === undefined || (p.payload as DozerEvents['browser:state']).sessionId === sessionId)).map((p) => p.payload as DozerEvents['browser:state'])
  const activity = () => published.filter((p) => p.event === 'browser:activity').map((p) => p.payload as DozerEvents['browser:activity'])
  return { host, pages, published, viewOf, viewsOf, states, activity }
}
