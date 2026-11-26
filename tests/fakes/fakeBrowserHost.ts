/** Slice 112: a `PageHost` for tests. Nothing here loads a page or touches the network; CDP answers are scripted and events fire on demand. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserBounds, ClaunesEvents } from '../../src/shared/contracts'
import { BrowserPages, type BrowserPagesDeps } from '../../src/main/browser/pages'
import type { DownloadLike, PageHost, PageView } from '../../src/main/browser/host'
import { jarPartition, type JarOwner } from '../../src/main/browser/jar'

export type LoadOutcome = { kind: 'loaded'; title?: string } | { kind: 'failed'; code: number; description: string } | { kind: 'none' }

const fmt = (n: number): string => String(Math.round(n * 1000) / 1000)

export class FakeView implements PageView {
  /** One line per call, in order: `place ...`, `load <url>`, `attach` (before the first CDP command), then the CDP method names. */
  readonly log: string[] = []
  readonly sent: Array<{ method: string; params: Record<string, unknown> }> = []
  readonly placements: Array<{ window: 'parking' | 'main' | 'own'; bounds: BrowserBounds; zoom: number }> = []
  readonly loads: string[] = []
  readonly partition: string
  currentUrl = ''
  currentTitle = ''
  isLoading = false
  zoomFactor = 1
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
  private readonly listeners = new Map<string, Array<(...args: any[]) => void>>()

  constructor(
    readonly owner: JarOwner,
    readonly onDownload: (item: DownloadLike, view: PageView) => void
  ) {
    this.partition = jarPartition(owner)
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
    if (method === 'Page.captureScreenshot') return { data: 'RkFLRVBORw==' }
    return { result: {} }
  }

  async load(url: string): Promise<void> {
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
    this.reloaded += 1
    this.settle()
  }
  goBack(): void {
    this.wentBack += 1
    this.settle()
  }
  goForward(): void {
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
  close(): void {
    this.closed = true
    this.log.push('close')
  }

  /** Fires an event as the real view would. */
  fire(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) listener(...args)
  }
  /** A main-frame navigation finished: the url changes and `navigated` fires. */
  navigate(url: string): void {
    this.zoomFactor = 1 // Electron keeps zoom per partition and origin: a navigation to another origin resets it (docs/SDK-FACTS.md, slice 112a review)
    this.currentUrl = url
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
  async create(owner: JarOwner, onDownload: (item: DownloadLike, view: PageView) => void): Promise<PageView> {
    const view = new FakeView(owner, onDownload)
    this.views.push(view)
    return view
  }
  hostZoom(window: 'main' | 'own'): number {
    return this.zooms[window]
  }
}

export type PublishedEvent = { event: keyof ClaunesEvents; payload: unknown }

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
  const downloadDirs: Record<string, string | null> = { s1: '/tmp/claunes-browser-test/downloads', chat: null, ...(over.downloadDirs ?? {}) }
  const pages = new BrowserPages({
    host,
    ownerOf: (id) => owners[id] ?? null,
    downloadDirOf: (id) => downloadDirs[id] ?? null,
    isViewed: over.viewed ?? (() => false),
    stagingRoot: over.stagingRoot ?? join(tmpdir(), `claunes-browser-test-staging-${process.pid}`, 'browser-downloads'),
    publish: (event, payload) => void published.push({ event, payload }),
    ...(over.fs ? { fs: over.fs } : {}),
    ...(over.now ? { now: over.now } : {})
  })
  const viewOf = async (sessionId: string): Promise<FakeView> => {
    await pages.ensure(sessionId)
    return host.views.filter((v) => !v.closed).at(-1) as FakeView
  }
  const states = (sessionId?: string) =>
    published.filter((p) => p.event === 'browser:state' && (sessionId === undefined || (p.payload as ClaunesEvents['browser:state']).sessionId === sessionId)).map((p) => p.payload as ClaunesEvents['browser:state'])
  const activity = () => published.filter((p) => p.event === 'browser:activity').map((p) => p.payload as ClaunesEvents['browser:activity'])
  return { host, pages, published, viewOf, states, activity }
}
