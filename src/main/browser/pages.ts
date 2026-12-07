import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { APPEARANCE_CDP, DOWNLOAD_MAX_BYTES, PAGE_DEFAULT_HEIGHT, PAGE_WIDTH, fitPage, openableUrl } from '../../shared/browser'
import type { BrowserBounds, BrowserBoundsResult, BrowserPlacement, BrowserState, ClaunesEvents, PendingDownload, SessionId } from '../../shared/contracts'
import { realBrowserFs, safeFileName, uniqueName, type BrowserFs } from './downloads'
import type { DownloadLike, PageHost, PageView } from './host'
import { jarPartition, type JarOwner } from './jar'
import { passkeyPage } from './signIn'

/** Slice 112 (B2, B3, B6): one page per session, on the jar of its profile (its account for a chat). Electron only behind `PageHost`. */

export const NOT_AVAILABLE = 'The browser is not available for this session.'
export const CRASH_NOTE = 'The page crashed and was closed.'
/** 148 (B1): what the model is told with its next tool result when a page asked to stay while no load of its own waited. */
export const STAY_NOTE = 'The page asked to stay, so it was not left. Use navigate with leave: true to leave it.'
/** B4.2. */
export const LOAD_TIMEOUT_MS = 30_000
/** B2.6. */
export const STATE_INTERVAL_MS = 100
/** 148: the longest the repeat after Leave waits for the aborted load to end. */
const STAY_SETTLE_MS = 2_000
/** B10.3 (P26): the longest a tool action waits for the turn of its jar; the SDK's own tool timeout is 60 s. */
export const JAR_WAIT_MS = 20_000
export const JAR_BUSY = 'The browser is busy with another session on this profile. Try again.'
/** B4.5, B10.3: two animation frames, so a click or a re-zoom has painted before the next step. */
export const TWO_FRAMES = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))'
/** B2.9. */
const CONSOLE_KEEP = 200
const CONSOLE_TEXT_MAX = 500
const BOUNDS_MAX = 10_000

/** B2.2 (P6): a parked page is 1280 wide and as high as it was last shown (800 before it was ever shown), at zoom 1. */
const parked = (page: Page): BrowserBounds => ({ x: 0, y: 0, width: PAGE_WIDTH, height: page.pageHeight })

export interface BrowserPagesDeps {
  host: PageHost
  ownerOf(sessionId: SessionId): JarOwner | null
  /** `<session folder>/downloads`; null for a chat (no downloads). */
  downloadDirOf(sessionId: SessionId): string | null
  isViewed(sessionId: SessionId): boolean
  /** 155 (B5.1): how the pages of a session are shown; absent = standard. */
  modeOf?(sessionId: SessionId): 'standard' | 'dark'
  /** 112c (B8): the window of a session's page. Absent in tests that need none. `open`'s `onClosed` is called when the user closes the window. */
  window?: BrowserWindowPort
  publish<K extends 'browser:state' | 'browser:activity'>(event: K, payload: ClaunesEvents[K]): void
  /** `<userData>/browser-downloads` (decision 1292): a download is written here, in a folder per download, until the user answers. */
  stagingRoot: string
  fs?: Partial<BrowserFs>
  now?: () => number
  /** 120b (B5.5): the pointer's colours, read at every click. Absent in tests that do not care. */
  pointerColors?(): { fill: string; outline: string }
  /** 148 (B7): asks waldo whether to leave a page that asks to stay; true is Leave. Absent in tests that need none: the page stays. */
  confirmLeave?(sessionId: SessionId, window: 'main' | 'own'): Promise<boolean>
}

export interface BrowserWindowPort {
  open(sessionId: SessionId, onClosed: () => void): void
  /** Closes the window of a session if it has one; never calls `onClosed`. */
  close(sessionId: SessionId): void
}

export type LoadResult =
  | { kind: 'loaded'; url: string; title: string; leftAsked?: true }
  | { kind: 'failed'; url: string; description: string }
  | { kind: 'timeout'; url: string }
  | { kind: 'stayed'; url: string }

export interface ConsoleEntry {
  level: string
  text: string
}

interface TrackedDownload {
  item: DownloadLike
  pending: PendingDownload
  /** The safe name before a number was added; the final name is made again when the file moves. */
  baseName: string
  finalDir: string
  stagingDir: string
  staged: string
  /** The user said Save (B6.5): it left the list but its file is still being written. */
  saving: boolean
  /** Refused, capped or its page closed: what Chromium reports afterwards is ignored. */
  discarded: boolean
  finished: 'completed' | 'cancelled' | 'interrupted' | null
}

interface LoadWaiter {
  requested: string | null
  resolve(result: LoadResult): void
}

/** The page of one session. Created by `BrowserPages.ensure`; the tools read and drive it through `view`. */
export class Page {
  /** B2.10: what the model is told with its next tool result. */
  readonly notes: string[] = []
  readonly console: ConsoleEntry[] = []
  placement: BrowserPlacement = 'parked'
  /** 120a B2.1: the page's height in CSS px as the frame it was last shown in made it; the width is always 1280. */
  pageHeight: number = PAGE_DEFAULT_HEIGHT
  /** The downloads that wait for the answer, the oldest first (`BrowserState.downloads`). */
  readonly downloads: TrackedDownload[] = []
  /** The downloads the user said Save to, until their file is moved. */
  readonly saving: TrackedDownload[] = []
  /** The last `place` call, so the same call twice does not move the view twice. */
  lastPlaced = ''
  /** What `place` was last called with: Electron resets a view's zoom on a navigation, so it is put back (docs/SDK-FACTS.md). */
  lastPlace: { window: 'parking' | 'main' | 'own'; bounds: BrowserBounds; zoom: number } | null = null
  private readonly waiters = new Set<LoadWaiter>()
  /** 148 (B3): a load of a tool with `leave: true` is running; the page is allowed to go. */
  leave = false
  /** 148: the page asked to stay during such a load and was left. */
  asked = false
  /** 148 (B6): waldo said Leave; the repeated toolbar action leaves once. */
  leaveOnce = false
  /** 148 (B6): waldo's dialog is open. */
  asking = false
  /** 148 (B6): what waldo's toolbar started last, to repeat after Leave; null when none waits. */
  userRetry: (() => void) | null = null
  /** 146 (B5): the page is Entra's passkey page and the hint was not dismissed. */
  passkeyHint = false
  /** 155 (B5.3): what was last sent to the view; a standard page has been sent nothing. 'unknown' after a failed send (maybe half applied): the next refresh sends the wanted mode again. */
  appearance: 'standard' | 'dark' | 'unknown' = 'standard'

  constructor(
    readonly sessionId: SessionId,
    readonly view: PageView,
    /** B10.2: the partition of the page's jar; zoom is kept per partition and origin, and one action runs at a time per jar. */
    readonly jar: string
  ) {}

  note(text: string): void {
    this.notes.push(text)
  }

  takeNotes(): string[] {
    return this.notes.splice(0, this.notes.length)
  }

  /**
   * B4.2: runs `start` (which begins a load) and waits for the page to stop loading, for a main-frame failure or for 30 s. The waiter is in place before
   * `start` runs, so an event that fires at once is not lost. `requested` is the address the caller asked for (null for back, forward and reload).
   */
  load(start: () => void, requested: string | null, leave = false): Promise<LoadResult> {
    this.leave = leave
    this.asked = false
    return new Promise<LoadResult>((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const waiter: LoadWaiter = {
        requested,
        resolve: (result) => {
          if (timer !== undefined) clearTimeout(timer)
          this.waiters.delete(waiter)
          this.leave = false
          resolve(result)
        }
      }
      timer = setTimeout(() => waiter.resolve({ kind: 'timeout', url: requested ?? this.view.url() }), LOAD_TIMEOUT_MS)
      this.waiters.add(waiter)
      try {
        start()
      } catch (error) {
        waiter.resolve({ kind: 'failed', url: requested ?? this.view.url(), description: error instanceof Error ? error.message : String(error) })
      }
    })
  }

  settleLoaded(): void {
    const leftAsked = this.asked
    this.asked = false
    for (const waiter of [...this.waiters]) waiter.resolve({ kind: 'loaded', url: this.view.url(), title: this.view.title(), ...(leftAsked ? { leftAsked: true as const } : {}) })
  }

  /** 148 (B3): the page asked to stay and was not allowed to go: every waiting load ends. */
  settleStayed(): void {
    for (const waiter of [...this.waiters]) waiter.resolve({ kind: 'stayed', url: this.view.url() })
  }

  hasWaiters(): boolean {
    return this.waiters.size > 0
  }

  settleFailed(description: string, url: string): void {
    for (const waiter of [...this.waiters]) waiter.resolve({ kind: 'failed', url: url || waiter.requested || this.view.url(), description })
  }
}

/** B10.3, B10.7: the turn of one jar. `holder` is the page whose action runs (null when none does). */
interface Turn {
  running: boolean
  holder: Page | null
  waiting: Array<{ page: Page; grant(): void; timer: ReturnType<typeof setTimeout>; reject(error: Error): void }>
}

const isFiniteWithin = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= BOUNDS_MAX

export class BrowserPages {
  private readonly pages = new Map<SessionId, Page>()
  private readonly starting = new Map<SessionId, Promise<Page>>()
  /** Sessions closed while their page was still starting: the page is closed when it is up. */
  private readonly cancelled = new Set<SessionId>()
  /** B2.7: notes for the next page of a session whose page crashed. */
  private readonly carried = new Map<SessionId, string[]>()
  private readonly timers = new Map<SessionId, ReturnType<typeof setTimeout>>()
  /** B10.3: the turn of each jar. `running` is true from the grant to the release; `waiting` is the queue, oldest first. */
  private readonly turns = new Map<string, Turn>()
  private readonly fs: BrowserFs

  /** 120b (B5.5): the colours of the pointer for the next click; a fixed pair when the deps give none. */
  pointerColors(): { fill: string; outline: string } {
    return this.deps.pointerColors?.() ?? { fill: '#d97757', outline: '#ffffff' }
  }

  constructor(private readonly deps: BrowserPagesDeps) {
    this.fs = { ...realBrowserFs, ...(deps.fs ?? {}) }
  }

  /** The page of a session if it has one; never makes one. */
  peek(sessionId: SessionId): Page | undefined {
    return this.pages.get(sessionId)
  }

  /** B2.1: the page of a session, made on the first call. A session without an owner (B1.2) is refused. */
  ensure(sessionId: SessionId): Promise<Page> {
    const existing = this.pages.get(sessionId)
    if (existing) return Promise.resolve(existing)
    const starting = this.starting.get(sessionId)
    if (starting) return starting
    let owner: JarOwner | null
    try {
      owner = this.deps.ownerOf(sessionId)
    } catch (error) {
      return Promise.reject(error)
    }
    if (owner === null) return Promise.reject(new Error(NOT_AVAILABLE))
    this.cancelled.delete(sessionId)
    const promise = this.start(sessionId, owner).finally(() => this.starting.delete(sessionId))
    this.starting.set(sessionId, promise)
    return promise
  }

  /** B2.3: the order matters (docs/SDK-FACTS.md): parked, a blank load, then the debugger. */
  private async start(sessionId: SessionId, owner: JarOwner): Promise<Page> {
    const view = await this.deps.host.create(owner, (item, from) => this.onDownload(item, from), sessionId)
    const page = new Page(sessionId, view, jarPartition(owner))
    try {
      view.place('parking', parked(page), 1)
      await view.load('about:blank')
      await view.send('Runtime.enable')
      await view.send('Page.enable')
      await view.send('Emulation.setFocusEmulationEnabled', { enabled: true })
    } catch (error) {
      this.closeView(view)
      throw error
    }
    // 155 (B5.3): a standard page is sent nothing; a failure here leaves it standard and the next refresh tries again.
    if (this.appearanceOf(sessionId) === 'dark') await this.applyAppearance(page, 'dark')
    page.lastPlaced = this.key('parking', parked(page), 1)
    page.lastPlace = { window: 'parking', bounds: parked(page), zoom: 1 }
    if (this.cancelled.delete(sessionId)) {
      this.closeView(view)
      throw new Error(NOT_AVAILABLE)
    }
    const carried = this.carried.get(sessionId)
    if (carried) {
      page.notes.push(...carried)
      this.carried.delete(sessionId)
    }
    this.wire(page)
    this.pages.set(sessionId, page)
    this.changed(page)
    return page
  }

  /** 155 (B5.1): the appearance a session's pages should have; a throwing dependency means standard. */
  private appearanceOf(sessionId: SessionId): 'standard' | 'dark' {
    try {
      return this.deps.modeOf?.(sessionId) ?? 'standard'
    } catch {
      return 'standard'
    }
  }

  /** 155 (B5.3, B5.4): sends the calls of `want` in order; `page.appearance` follows on success and is 'unknown' after a failure. Never throws, never loads or places the page (P4). */
  private async applyAppearance(page: Page, want: 'standard' | 'dark'): Promise<void> {
    try {
      for (const call of APPEARANCE_CDP[want]) await page.view.send(call.method, { ...call.params })
      page.appearance = want
    } catch {
      page.appearance = 'unknown' // maybe half applied: the next refresh sends the wanted mode again
    }
  }

  /** 155 (B5.4, P3, P4): every open page takes the appearance of its profile now, without a reload; never rejects. */
  async refreshAppearance(): Promise<void> {
    for (const page of [...this.pages.values()]) {
      try {
        const want = this.appearanceOf(page.sessionId)
        if (want !== page.appearance) await this.applyAppearance(page, want)
      } catch {
        // one page does not stop the others
      }
    }
  }

  /** B2.4, B2.5, B2.6, B2.7, B2.9: what the view reports. */
  private wire(page: Page): void {
    const { view } = page
    view.onStayAsked(() => this.stayAsked(page))
    view.on('loaded', () => {
      page.userRetry = null
      page.leaveOnce = false
      page.settleLoaded()
      this.changed(page)
      this.eventReapply(page)
    })
    view.on('failed', (code: number, description: string, url: string) => {
      page.userRetry = null
      page.leaveOnce = false
      if (code === -3) return // an aborted load: the load that replaced it decides
      page.settleFailed(description, url)
      this.changed(page)
    })
    view.on('navigated', (url?: string) => {
      page.userRetry = null
      page.leaveOnce = false
      page.passkeyHint = passkeyPage(typeof url === 'string' ? url : view.url())
      this.changed(page)
      this.eventReapply(page)
    })
    view.on('zoom-changed', () => this.eventReapply(page))
    view.on('title', () => this.changed(page))
    view.on('loading', () => this.changed(page))
    view.on('console', (params: { type?: string; args?: Array<{ value?: unknown; description?: string }> }) => {
      const text = (params.args ?? [])
        .map((arg) => (arg.value !== undefined ? String(arg.value) : (arg.description ?? '')))
        .join(' ')
        .slice(0, CONSOLE_TEXT_MAX)
      page.console.push({ level: params.type ?? 'log', text })
      if (page.console.length > CONSOLE_KEEP) page.console.splice(0, page.console.length - CONSOLE_KEEP)
    })
    view.on('gone', () => {
      if (this.pages.get(page.sessionId) !== page) return
      this.close(page.sessionId)
      this.carried.set(page.sessionId, [CRASH_NOTE])
    })
    view.on('popup', (url: string) => {
      const target = openableUrl(String(url))
      if (target !== null) void view.load(target)
    })
    view.on('will-leave', (url: string) => {
      let protocol = ''
      try {
        protocol = new URL(String(url)).protocol
      } catch {
        // an address that does not parse is not one to follow
      }
      if (protocol !== 'http:' && protocol !== 'https:' && protocol !== 'about:') view.stop()
    })
  }

  /**
   * 148 (B4): a page asks to stay (Electron `will-prevent-unload`), called inside the call that tries to leave. true leaves the page anyway. The first rule that holds:
   * a tool with `leave: true`; waldo's Leave; an action of the model (its load ends as stayed, any other action gets a note); waldo's toolbar (the dialog opens, the page
   * stays for now); a parked page (a note); anything else (a link waldo clicked) just stays.
   */
  private stayAsked(page: Page): boolean {
    if (page.leave) {
      page.asked = true
      return true
    }
    if (page.leaveOnce) {
      page.leaveOnce = false
      return true
    }
    const turn = this.turns.get(page.jar)
    if (turn?.running === true && turn.holder === page) {
      if (page.hasWaiters()) page.settleStayed()
      else this.noteStay(page)
      return false
    }
    if (page.userRetry !== null) {
      const retry = page.userRetry
      page.userRetry = null
      void this.askLeave(page, retry)
      return false
    }
    if (page.placement === 'parked') this.noteStay(page)
    return false
  }

  private noteStay(page: Page): void {
    if (page.notes.at(-1) !== STAY_NOTE) page.note(STAY_NOTE)
  }

  /** 148 (B6): waldo's dialog; it does not block the main process. Leave repeats what the toolbar started, with the page allowed to go once. */
  private async askLeave(page: Page, retry: () => void): Promise<void> {
    page.asking = true
    let leave = false
    try {
      leave = (await this.deps.confirmLeave?.(page.sessionId, page.placement === 'window' ? 'own' : 'main')) === true
    } catch {
      // no dialog: the page stays
    }
    // The stay ends with its own `failed` (-3) and `loaded` events (docs/SDK-FACTS.md, U-1): they clear `leaveOnce` and must be over before the repeat starts.
    // A person takes longer than that; a test copy's instant answer does not.
    for (let waited = 0; leave && page.view.loading() && waited < STAY_SETTLE_MS; waited += 25) await new Promise((resolve) => setTimeout(resolve, 25))
    page.asking = false
    if (!leave || this.pages.get(page.sessionId) !== page) return
    page.leaveOnce = true
    page.userRetry = null
    try {
      retry()
    } catch {
      page.leaveOnce = false
    }
  }

  /** 148 (B6): what waldo's toolbar does. While the dialog is open a second action does nothing; the action is kept to repeat after Leave. */
  userLoad(page: Page, start: () => void): void {
    if (page.asking) return
    page.userRetry = start
    start()
  }

  /** Zoom is kept per partition and origin, and a navigation to another origin resets it: the zoom the page was placed with goes back on, every time. */
  private reapplyZoom(page: Page): void {
    const last = page.lastPlace
    if (last === null) return
    try {
      page.view.place(last.window, last.bounds, last.zoom)
    } catch {
      // Best effort: the window it was placed in may be gone (the main window was closed); that never blocks a load result or a state event.
    }
  }

  /** The pages of one jar that are on screen (panel or window): their zoom is the one a user sees. */
  private shownPagesOf(jar: string): Page[] {
    return [...this.pages.values()].filter((p) => p.jar === jar && (p.placement === 'panel' || p.placement === 'window'))
  }

  /**
   * B10.7 (decisions 1315-1316): the zoom re-apply that an event of the page starts, outside any tool action. While another page holds the turn of the jar
   * it does nothing (the holder's `act` restores the shown pages at its end). Otherwise the page puts its own zoom back and, when it is parked, the shown
   * pages of its jar get theirs back (a parked page shares the zoom of its origin with them). The holder's own events leave the shown pages alone until
   * its action ends: restoring them in the middle would change the zoom under its own click (P-c1).
   */
  private eventReapply(page: Page): void {
    const turn = this.turns.get(page.jar)
    const holder = turn?.running === true ? turn.holder : null
    if (holder !== null && holder !== page) return
    this.reapplyZoom(page)
    if (holder === null && page.placement === 'parked') {
      for (const shown of this.shownPagesOf(page.jar)) this.reapplyZoom(shown)
    }
  }

  /**
   * B10.3 (decisions 1293, 1295-1296): the only way a tool reaches a page. One action at a time per jar, in call order; the page puts its own zoom back
   * before the action (Electron keeps zoom per partition and origin, so another page of the jar may have changed it); after it, the other shown pages of
   * the jar get theirs back. A call that waited `JAR_WAIT_MS` rejects as busy and its action never runs.
   */
  async act<T>(page: Page, action: () => Promise<T>): Promise<T> {
    await this.takeTurn(page)
    try {
      this.reapplyZoom(page)
      try {
        await page.view.send('Runtime.evaluate', { expression: TWO_FRAMES, awaitPromise: true })
      } catch {
        // a page that cannot answer a two-frame wait still gets its action; the action reports its own failure
      }
      return await action()
    } finally {
      // B10.7: every shown page of the jar, the acting one included (its action may have left it on an origin with another zoom).
      for (const shown of this.shownPagesOf(page.jar)) this.reapplyZoom(shown)
      this.releaseTurn(page.jar)
    }
  }

  private takeTurn(page: Page): Promise<void> {
    let turn = this.turns.get(page.jar)
    if (!turn) {
      turn = { running: false, holder: null, waiting: [] }
      this.turns.set(page.jar, turn)
    }
    if (!turn.running && turn.waiting.length === 0) {
      turn.running = true
      turn.holder = page
      return Promise.resolve()
    }
    const queue = turn
    return new Promise<void>((resolve, reject) => {
      const entry = {
        page,
        grant: () => {
          queue.holder = page
          resolve()
        },
        reject,
        timer: setTimeout(() => {
          const at = queue.waiting.indexOf(entry)
          if (at >= 0) queue.waiting.splice(at, 1)
          reject(new Error(JAR_BUSY))
        }, JAR_WAIT_MS)
      }
      queue.waiting.push(entry)
    })
  }

  private releaseTurn(jar: string): void {
    const turn = this.turns.get(jar)
    if (!turn) return
    const next = turn.waiting.shift()
    if (!next) {
      turn.running = false
      turn.holder = null
      this.turns.delete(jar)
      return
    }
    clearTimeout(next.timer)
    next.grant() // the turn passes on: `running` stays true
  }

  state(sessionId: SessionId): BrowserState {
    const page = this.pages.get(sessionId)
    if (!page) return { exists: false, url: '', title: '', loading: false, canGoBack: false, canGoForward: false, placement: 'parked', downloads: [], passkeyHint: false }
    const url = page.view.url()
    return {
      exists: true,
      url: url === 'about:blank' ? '' : url,
      title: page.view.title(),
      loading: page.view.loading(),
      canGoBack: page.view.canGoBack(),
      canGoForward: page.view.canGoForward(),
      placement: page.placement,
      downloads: page.downloads.map((d) => ({ ...d.pending })),
      passkeyHint: page.passkeyHint
    }
  }

  /** B3.3. */
  setBounds(sessionId: SessionId, host: 'panel' | 'window', rect: BrowserBounds | null): BrowserBoundsResult {
    if (rect !== null && !(typeof rect === 'object' && isFiniteWithin(rect.x) && isFiniteWithin(rect.y) && isFiniteWithin(rect.width) && isFiniteWithin(rect.height))) throw new Error('Invalid bounds.')
    const page = this.pages.get(sessionId)
    if (!page) return 'no-page'
    if (host === 'panel' && page.placement === 'window') return 'elsewhere'
    // A late call of a window that is closing (or closed) must not move the page back into it.
    if (host === 'window' && page.placement !== 'window') return 'elsewhere'
    const target = host === 'panel' ? 'main' : 'own'
    const park = (result: 'hidden' | 'too-narrow'): BrowserBoundsResult => {
      this.place(page, 'parking', parked(page), 1)
      if (host === 'panel' && page.placement !== 'parked') {
        page.placement = 'parked'
        this.changed(page)
      }
      return result
    }
    if (rect === null) return park('hidden')
    const hostZoom = this.deps.host.hostZoom(target, sessionId)
    const fit = fitPage(rect.width * hostZoom, rect.height * hostZoom)
    if (fit === null) return park('too-narrow')
    this.place(page, target, { x: Math.round(rect.x * hostZoom), y: Math.round(rect.y * hostZoom), width: fit.width, height: fit.height }, fit.zoom)
    const placement: BrowserPlacement = host === 'panel' ? 'panel' : 'window'
    // B2.4: a new placement or a new page height is one state event.
    const moved = page.placement !== placement || page.pageHeight !== fit.pageHeight
    page.placement = placement
    page.pageHeight = fit.pageHeight
    if (moved) this.changed(page)
    return 'shown'
  }

  /**
   * Slice 122d (FIX 1, waldo): every page shown in the main window goes to the parking window, the way a hidden panel parks it (`setBounds(id, 'panel', null)`).
   * The main window is about to reload (a switch to or from a remote host): its page would not send a new rect, and a view left attached would stay painted
   * over the other side's UI. No page is closed; a page in a window of its own is left to that window (the switch closes it, which brings the page back).
   */
  parkPanelPages(): void {
    for (const [sessionId, page] of [...this.pages]) if (page.placement === 'panel') this.setBounds(sessionId, 'panel', null)
  }

  /**
   * B8.1: the page of the session in a window of its own (made first when there is none). The window is opened before the placement changes, so a window
   * that cannot open leaves the page where it was; the view goes to the parking window until the window's surface places it.
   */
  async popOut(sessionId: SessionId): Promise<void> {
    const page = await this.ensure(sessionId)
    this.deps.window?.open(sessionId, () => this.bringBack(sessionId))
    // Already in its window: only the window is focused. Parking it again would leave it behind a blank window (its surface sends no new rect).
    if (page.placement === 'window') return
    this.place(page, 'parking', parked(page), 1)
    page.placement = 'window'
    this.changed(page)
  }

  /** B8.4: the page goes back to the parking window and its window closes; the panel's surface places it at its next `setBounds`. */
  bringBack(sessionId: SessionId): void {
    const page = this.pages.get(sessionId)
    if (page !== undefined && page.placement === 'window') {
      page.placement = 'parked'
      this.place(page, 'parking', parked(page), 1) // before the window goes: a view that is a child of a closing window can go with it
      this.changed(page)
    }
    this.deps.window?.close(sessionId)
  }

  private key(window: string, bounds: BrowserBounds, zoom: number): string {
    return `${window} ${bounds.x},${bounds.y} ${bounds.width}x${bounds.height} ${zoom}`
  }

  private place(page: Page, window: 'parking' | 'main' | 'own', bounds: BrowserBounds, zoom: number): void {
    const key = this.key(window, bounds, zoom)
    if (key === page.lastPlaced) return
    page.view.place(window, bounds, zoom)
    page.lastPlaced = key
    page.lastPlace = { window, bounds, zoom }
  }

  /** B6.4 to B6.7 (decision 1292): a download of one of the pages. It is written to a staging folder and reaches the project folder only on Save. */
  private onDownload(item: DownloadLike, view: PageView): void {
    const page = [...this.pages.values()].find((p) => p.view === view)
    if (!page) {
      item.cancel() // B6.1
      return
    }
    const name = safeFileName(item.filename())
    const finalDir = this.deps.downloadDirOf(page.sessionId)
    if (finalDir === null) {
      item.cancel() // B6.2
      page.note('Downloads are not available in a chat.')
      return
    }
    const tooBig = `The download of ${name} was cancelled: it is larger than 500 MB.`
    if (item.totalBytes() > DOWNLOAD_MAX_BYTES) {
      item.cancel() // B6.3
      page.note(tooBig)
      return
    }
    const held = (candidate: string): boolean => page.downloads.some((d) => d.pending.name === candidate) || page.saving.some((d) => d.pending.name === candidate)
    const unique = uniqueName(name, (candidate) => held(candidate) || this.fs.exists(join(finalDir, candidate)))
    if (unique === null) {
      item.cancel()
      page.note(`The download of ${name} was cancelled: too many files with that name.`)
      return
    }
    let site = ''
    try {
      site = new URL(item.url()).host
    } catch {
      // a blob: or data: address has no host to show
    }
    const total = item.totalBytes()
    const id = randomUUID()
    const stagingDir = join(this.deps.stagingRoot, id)
    const tracked: TrackedDownload = {
      item,
      pending: { id, name: unique, site, bytes: total > 0 ? total : null },
      baseName: name,
      finalDir,
      stagingDir,
      staged: join(stagingDir, unique),
      saving: false,
      discarded: false,
      finished: null
    }
    // The listeners go in before the pause: a listener added after cancel() never fires (docs/SDK-FACTS.md).
    item.on('done', (state) => {
      if (state === 'progressing') return
      tracked.finished = state
      if (tracked.discarded) return
      if (state === 'completed') {
        // Waiting: the file stays staged until the answer. Saved: it is complete, so it moves now.
        if (tracked.saving) this.finalize(page, tracked)
        return
      }
      this.forget(page, tracked)
      if (this.pages.get(page.sessionId) !== page) return
      if (state === 'interrupted') page.note(`The download of ${unique} failed.`)
      this.changed(page)
    })
    let capped = false
    item.on('updated', () => {
      if (!capped && !tracked.discarded && item.receivedBytes() > DOWNLOAD_MAX_BYTES) {
        capped = true
        item.cancel() // B6.6
        this.discard(page, tracked)
        page.note(tooBig.replace(name, unique))
        this.changed(page)
      }
    })
    // Pause is best effort: a fast or small download is complete before it takes hold (docs/SDK-FACTS.md), so nothing is written to the project folder here.
    try {
      this.fs.mkdir(stagingDir)
      item.setSavePath(tracked.staged)
      item.pause()
    } catch {
      // Without a save path Electron would ask the user with its own dialog or save to its default folder: cancel it and say so.
      tracked.discarded = true
      try {
        item.cancel()
      } catch {
        // already gone
      }
      this.removeStaging(tracked)
      page.note(`The download of ${unique} failed.`)
      return
    }
    page.downloads.push(tracked)
    page.note(`A download of ${unique} is waiting for the user in the Browser tab.`)
    this.changed(page)
    this.publishActivity(page.sessionId, this.deps.isViewed(page.sessionId))
  }

  private removeStaging(tracked: TrackedDownload): void {
    try {
      this.fs.removeDir(tracked.stagingDir)
    } catch {
      // the next app start sweeps what is left
    }
  }

  /** Off the lists and its staging folder removed. */
  private forget(page: Page, tracked: TrackedDownload): void {
    for (const list of [page.downloads, page.saving]) {
      const at = list.indexOf(tracked)
      if (at >= 0) list.splice(at, 1)
    }
    this.removeStaging(tracked)
  }

  /** Refused, capped or closed: whatever Chromium says later is ignored. */
  private discard(page: Page, tracked: TrackedDownload): void {
    tracked.discarded = true
    this.forget(page, tracked)
  }

  /** B6.5, B6.7: the file is complete and the user said Save: it moves to `downloads/` under a name that is free now, and the staging folder goes. */
  private finalize(page: Page, tracked: TrackedDownload): void {
    for (const list of [page.downloads, page.saving]) {
      const at = list.indexOf(tracked)
      if (at >= 0) list.splice(at, 1)
    }
    const live = this.pages.get(page.sessionId) === page
    try {
      this.fs.mkdir(tracked.finalDir)
      // A name can appear between the check and the move (the move never overwrites): ask again, a few times.
      let moved: string | null = null
      for (let attempt = 0; attempt < 5 && moved === null; attempt++) {
        const final = uniqueName(tracked.baseName, (candidate) => this.fs.exists(join(tracked.finalDir, candidate)))
        if (final === null) break
        try {
          this.fs.move(tracked.staged, join(tracked.finalDir, final))
          moved = final
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
        }
      }
      if (moved === null) {
        if (live) page.note(`The download of ${tracked.baseName} was cancelled: too many files with that name.`)
      } else if (live) page.note(`Saved ${moved} to downloads/${moved}.`)
    } catch {
      if (live) page.note(`The download of ${tracked.pending.name} failed.`)
    }
    this.removeStaging(tracked)
    if (live) this.changed(page)
  }

  /** 146 (B5.2): hides the passkey hint of the page; nothing when there is no page or no hint. */
  dismissPasskeyHint(sessionId: SessionId): void {
    const page = this.pages.get(sessionId)
    if (!page || !page.passkeyHint) return
    page.passkeyHint = false
    this.changed(page)
  }

  /** B6.5: Save drops the download from the list at once (decision 1292); its file is moved when it is complete. Refuse cancels it and removes what was staged. */
  answerDownload(sessionId: SessionId, downloadId: string, answer: 'save' | 'refuse'): void {
    const page = this.pages.get(sessionId)
    const tracked = page?.downloads.find((d) => d.pending.id === downloadId)
    if (!page || !tracked) throw new Error('Unknown download.')
    if (answer === 'refuse') {
      try {
        tracked.item.cancel()
      } catch {
        // already complete: only its staged file is left to remove
      }
      this.discard(page, tracked)
      page.note(`The user refused the download of ${tracked.pending.name}.`)
      this.changed(page)
      return
    }
    tracked.saving = true
    page.downloads.splice(page.downloads.indexOf(tracked), 1)
    if (tracked.finished === 'completed') {
      this.finalize(page, tracked)
      return
    }
    page.saving.push(tracked)
    tracked.item.resume()
    this.changed(page)
  }

  /** B5.5: for the server, which owns the `revealed` flag of one launch. */
  isViewed(sessionId: SessionId): boolean {
    return this.deps.isViewed(sessionId)
  }

  publishActivity(sessionId: SessionId, reveal: boolean): void {
    this.deps.publish('browser:activity', { sessionId, reveal })
  }

  /** B2.6: at most one `browser:state` per 100 ms per session, the last state wins (trailing edge). */
  private changed(page: Page): void {
    const id = page.sessionId
    if (this.timers.has(id)) return
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id)
        if (this.pages.get(id) === page) this.deps.publish('browser:state', { sessionId: id, state: this.state(id) })
      }, STATE_INTERVAL_MS)
    )
  }

  private closeView(view: PageView): void {
    try {
      view.close()
    } catch {
      // the view may be gone already (a crashed page)
    }
  }

  /** B2.7: waiting downloads are cancelled, the view is closed, the session's next `ensure` starts a blank page. */
  close(sessionId: SessionId): void {
    if (this.starting.has(sessionId)) this.cancelled.add(sessionId)
    const page = this.pages.get(sessionId)
    if (!page) return
    this.pages.delete(sessionId)
    const timer = this.timers.get(sessionId)
    if (timer !== undefined) clearTimeout(timer)
    this.timers.delete(sessionId)
    for (const tracked of [...page.downloads, ...page.saving]) {
      try {
        tracked.item.cancel()
      } catch {
        // already finished
      }
      this.discard(page, tracked) // B6.8: nothing staged outlives its page
    }
    page.settleFailed('The page was closed.', '')
    this.closeView(page.view)
    this.deps.window?.close(sessionId) // B8.4
    this.deps.publish('browser:state', { sessionId, state: this.state(sessionId) })
  }

  /** On `will-quit`. */
  closeAll(): void {
    for (const id of [...this.pages.keys()]) this.close(id)
    this.deps.host.dispose?.()
  }
}
