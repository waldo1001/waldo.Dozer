import { BrowserWindow, WebContentsView, app, session, type DownloadItem, type Session } from 'electron'
import type { BrowserBounds } from '../../shared/contracts'
import type { DownloadLike, PageHost, PageView } from './host'
import { jarPartition, plainChromeUserAgent, type JarOwner } from './jar'
import { keepLogins } from './keepLogins'

/** Slice 112: the real `PageHost`. The only file of the browser that imports Electron's windows and views; nothing here is unit tested (the probe and the smoke are). */

/** A CDP command that does not answer must not hold a tool call for ever; the server's own cap is 60 s. */
const SEND_TIMEOUT_MS = 45_000

type Listener = (...args: any[]) => void

class ElectronDownload implements DownloadLike {
  constructor(private readonly item: DownloadItem) {}
  filename(): string {
    return this.item.getFilename()
  }
  url(): string {
    return this.item.getURL()
  }
  totalBytes(): number {
    return this.item.getTotalBytes()
  }
  receivedBytes(): number {
    return this.item.getReceivedBytes()
  }
  setSavePath(path: string): void {
    this.item.setSavePath(path)
  }
  pause(): void {
    this.item.pause()
  }
  resume(): void {
    this.item.resume()
  }
  cancel(): void {
    this.item.cancel()
  }
  on(event: 'updated' | 'done', listener: (state: 'completed' | 'cancelled' | 'interrupted' | 'progressing') => void): void {
    if (event === 'done') this.item.on('done', (_event, state) => listener(state))
    else this.item.on('updated', (_event, state) => listener(state === 'interrupted' ? 'interrupted' : 'progressing'))
  }
}

class ElectronView implements PageView {
  private attached = false
  private parent: BrowserWindow | null = null
  private readonly listeners = new Map<string, Listener[]>()
  /** 140b B6: frame id -> default execution context id, kept from the debugger's `Runtime.executionContext*` events. */
  private readonly contexts = new Map<string, number>()
  /** 148: the page's answer to "may this page be left?"; none means the page stays. */
  private decide: (() => boolean) | null = null

  constructor(
    readonly view: WebContentsView,
    private readonly host: ElectronPageHost,
    private readonly sessionId: string
  ) {
    const wc = view.webContents
    wc.on('did-stop-loading', () => this.emit('loaded'))
    wc.on('did-start-loading', () => this.emit('loading'))
    wc.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (isMainFrame) this.emit('failed', code, description, url)
    })
    wc.on('did-navigate', (_event, url) => this.emit('navigated', url))
    wc.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) this.emit('navigated', url)
    })
    wc.on('page-title-updated', () => this.emit('title'))
    wc.on('render-process-gone', () => this.emit('gone'))
    wc.on('zoom-changed', () => this.emit('zoom-changed'))
    // 148 (docs/SDK-FACTS.md, probe U-1 to U-5): the event fires inside the call that tries to leave; `preventDefault()` here lets the page go. Anything but `true` stays.
    wc.on('will-prevent-unload', (event) => {
      let leave = false
      try {
        leave = this.decide?.() === true
      } catch {
        // an exception counts as: the page stays
      }
      if (leave) event.preventDefault()
    })
    // B2.4: nothing opens a window; an address that may be opened loads in this same page (the page does that on `popup`).
    wc.setWindowOpenHandler(({ url }) => {
      this.emit('popup', url)
      return { action: 'deny' }
    })
    // B2.5: Chromium refuses file: from a page, but a CDP `Page.navigate` is not stopped by `will-navigate` (docs/SDK-FACTS.md); the page stops it here.
    wc.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) this.emit('will-leave', details.url)
    })
    wc.debugger.on('message', (_event, method, params) => {
      if (method === 'Runtime.consoleAPICalled') this.emit('console', params)
      else if (method === 'Runtime.executionContextCreated') {
        const context = params?.context
        const frameId = context?.auxData?.frameId
        if (context?.auxData?.isDefault === true && typeof frameId === 'string' && typeof context.id === 'number') this.contexts.set(frameId, context.id)
      } else if (method === 'Runtime.executionContextDestroyed') {
        for (const [frameId, id] of [...this.contexts]) if (id === params?.executionContextId) this.contexts.delete(frameId)
      } else if (method === 'Runtime.executionContextsCleared') this.contexts.clear()
    })
  }

  onStayAsked(decide: () => boolean): void {
    this.decide = decide
  }

  contextOf(frameId: string): number | null {
    return this.contexts.get(frameId) ?? null
  }

  private emit(event: string, ...args: unknown[]): void {
    for (const listener of this.listeners.get(event) ?? []) {
      try {
        listener(...args)
      } catch {
        // one listener must not stop the others
      }
    }
  }

  on(event: string, listener: Listener): void {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
  }

  async capture(width: number, height: number): Promise<string | null> {
    const image = await this.view.webContents.capturePage()
    if (image.isEmpty()) return null
    return image.resize({ width, height }).toPNG().toString('base64')
  }

  async send(method: string, params: Record<string, unknown> = {}): Promise<any> {
    const dbg = this.view.webContents.debugger
    // The first command comes after `load('about:blank')`: a command to a view that never loaded does not answer (docs/SDK-FACTS.md).
    if (!this.attached) {
      dbg.attach('1.3')
      this.attached = true
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        dbg.sendCommand(method, params),
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error(`The page did not answer (${method}).`)), SEND_TIMEOUT_MS)
        })
      ])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  async load(url: string): Promise<void> {
    try {
      await this.view.webContents.loadURL(url)
    } catch {
      // the outcome of a load is the `failed` event; an aborted one (a redirect, a second navigation) is not an error
    }
  }

  stop(): void {
    this.view.webContents.stop()
  }
  reload(): void {
    this.view.webContents.reload()
  }
  goBack(): void {
    this.view.webContents.navigationHistory.goBack()
  }
  goForward(): void {
    this.view.webContents.navigationHistory.goForward()
  }
  canGoBack(): boolean {
    return this.view.webContents.navigationHistory.canGoBack()
  }
  canGoForward(): boolean {
    return this.view.webContents.navigationHistory.canGoForward()
  }
  url(): string {
    return this.view.webContents.getURL()
  }
  title(): string {
    return this.view.webContents.getTitle()
  }
  loading(): boolean {
    return this.view.webContents.isLoading()
  }
  zoom(): number {
    return this.view.webContents.getZoomFactor()
  }

  place(window: 'parking' | 'main' | 'own', bounds: BrowserBounds, zoom: number): void {
    const target = this.host.windowFor(window, this.sessionId)
    if (this.parent !== null && this.parent !== target && !this.parent.isDestroyed()) this.parent.contentView.removeChildView(this.view)
    if (this.parent !== target) {
      target.contentView.addChildView(this.view)
      this.parent = target
    }
    this.view.setBounds(bounds)
    this.view.webContents.setZoomFactor(zoom)
  }

  close(): void {
    const wc = this.view.webContents
    this.host.forget(wc.id)
    try {
      if (this.attached && wc.debugger.isAttached()) wc.debugger.detach()
    } catch {
      // the target is gone already
    }
    try {
      if (this.parent !== null && !this.parent.isDestroyed()) this.parent.contentView.removeChildView(this.view)
    } catch {
      // not a child any more
    }
    this.parent = null
    if (!wc.isDestroyed()) wc.close()
  }
}

export interface ElectronHostDeps {
  /** `mainWindow()`: the window the panel's view is placed in. */
  mainWindow(): BrowserWindow | undefined
  /** 112c: the browser window of a session, while it is open. */
  ownWindow(sessionId: string): BrowserWindow | undefined
}

export class ElectronPageHost implements PageHost {
  private parking: BrowserWindow | undefined
  private readonly prepared = new WeakSet<Session>()
  private readonly views = new Map<number, ElectronView>()

  constructor(private readonly deps: ElectronHostDeps) {}

  /** B3.1: one hidden window for every page that is not on screen. Made on first use, never shown, closed on quit. */
  private parkingWindow(): BrowserWindow {
    if (this.parking === undefined || this.parking.isDestroyed()) this.parking = new BrowserWindow({ show: false, width: 1280, height: 1600, skipTaskbar: true, focusable: false })
    return this.parking
  }

  windowFor(window: 'parking' | 'main' | 'own', sessionId: string): BrowserWindow {
    if (window === 'parking') return this.parkingWindow()
    if (window === 'main') {
      const main = this.deps.mainWindow()
      if (main === undefined) throw new Error('The main window is not open.')
      return main
    }
    const own = this.deps.ownWindow(sessionId)
    if (own === undefined) throw new Error('The browser window is not open.')
    return own
  }

  forget(webContentsId: number): void {
    this.views.delete(webContentsId)
  }

  /** B1.4, once per session object: no site permission, plain Chrome, kept logins (slice 253), and the downloads of this jar go to the page that owns the view. */
  private prepareJar(ses: Session, onDownload: (item: DownloadLike, view: PageView) => void): void {
    if (this.prepared.has(ses)) return
    this.prepared.add(ses)
    ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.setUserAgent(plainChromeUserAgent(ses.getUserAgent(), app.getName()))
    keepLogins(ses.cookies)
    ses.on('will-download', (_event, item, webContents) => {
      const download = new ElectronDownload(item)
      const view = webContents ? this.views.get(webContents.id) : undefined
      if (view === undefined) download.cancel()
      else onDownload(download, view)
    })
  }

  async create(owner: JarOwner, onDownload: (item: DownloadLike, view: PageView) => void, sessionId: string): Promise<PageView> {
    const ses = session.fromPartition(jarPartition(owner))
    this.prepareJar(ses, onDownload)
    // B2.2: sandboxed, no preload, no Node: the page cannot reach the app's bridge (docs/SDK-FACTS.md).
    const view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true } })
    const made = new ElectronView(view, this, sessionId)
    this.views.set(view.webContents.id, made)
    return made
  }

  hostZoom(window: 'main' | 'own', sessionId: string): number {
    if (window === 'main') return this.deps.mainWindow()?.webContents.getZoomFactor() ?? 1
    return this.deps.ownWindow(sessionId)?.webContents.getZoomFactor() ?? 1
  }

  dispose(): void {
    if (this.parking !== undefined && !this.parking.isDestroyed()) this.parking.destroy()
    this.parking = undefined
  }
}
