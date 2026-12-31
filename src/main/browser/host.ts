import type { BrowserBounds } from '../../shared/contracts'
import type { JarOwner } from './jar'

/** Slice 112: everything Electron, behind two interfaces, so no test needs Electron. The real one is `electronHost.ts`, the fake `tests/fakes/fakeBrowserHost.ts`. */

export interface PageView {
  /** A CDP command over `webContents.debugger`. The debugger attaches at the first call, after `load('about:blank')` (docs/SDK-FACTS.md: before that a command never answers). */
  send(method: string, params?: Record<string, unknown>): Promise<any>
  /** 140b B6: the default execution context of the frame with this DevTools frame id, null when none is known (the frame is gone or never ran a script). */
  contextOf(frameId: string): number | null
  /** 120a B4 (docs/SDK-FACTS.md, probe B0): the view as a PNG of exactly `width x height` px (`capturePage()` resized), base64; null when nothing could be captured. */
  capture(width: number, height: number): Promise<string | null>
  /** Starts a load and settles when it ended; never rejects (a failed load is the `failed` event). */
  load(url: string): Promise<void>
  stop(): void
  reload(): void
  goBack(): void
  goForward(): void
  canGoBack(): boolean
  canGoForward(): boolean
  url(): string
  title(): string
  loading(): boolean
  zoom(): number
  /** Moves the view into the parking window, the main window or the session's own browser window (112c), at `bounds` and `zoom`. */
  place(window: 'parking' | 'main' | 'own', bounds: BrowserBounds, zoom: number): void
  /**
   * `loaded` (did-stop-loading), `failed` (code, description, url; main frame only), `navigated` (url; did-navigate and in-page), `title`, `loading` (did-start-loading),
   * `console` (the params of `Runtime.consoleAPICalled`), `gone` (render-process-gone), `tab-opened` (view, url; the page opened a tab: `view` is the new, adopted view, not yet in any window, `url` the address asked for),
   * `closed` (the contents were destroyed, also by the page's own `window.close()`), `will-leave` (url; a main-frame navigation that is not in-page), `zoom-changed` (the user zoomed with the wheel; the page puts its zoom back).
   */
  on(event: 'loaded' | 'failed' | 'navigated' | 'title' | 'loading' | 'console' | 'gone' | 'tab-opened' | 'closed' | 'will-leave' | 'zoom-changed', listener: (...args: any[]) => void): void
  /** 254c (C1): `decide` is called at once, inside Electron's window open handler, with the address the page asked for. Exactly `true` opens a tab; anything else opens nothing. One function; a later call replaces it. */
  onTabAsked(decide: (url: string) => boolean): void
  /** 148: `decide` is called at once when the page asks to stay (Electron `will-prevent-unload`); exactly `true` leaves the page anyway. One function; a later call replaces it. */
  onStayAsked(decide: () => boolean): void
  close(): void
}

export interface DownloadLike {
  filename(): string
  url(): string
  totalBytes(): number
  receivedBytes(): number
  setSavePath(path: string): void
  pause(): void
  resume(): void
  cancel(): void
  on(event: 'updated' | 'done', listener: (state: 'completed' | 'cancelled' | 'interrupted' | 'progressing') => void): void
}

export interface PageHost {
  /** B2.2 (the view and its `webPreferences`), B1.4 (the jar's session, once): a view that is not yet in any window. `onDownload` gets every `will-download` of its jar. */
  create(owner: JarOwner, onDownload: (item: DownloadLike, view: PageView) => void, sessionId: string): Promise<PageView>
  hostZoom(window: 'main' | 'own', sessionId: string): number
  /** Closes what the host made besides views (the parking window); called on quit. */
  dispose?(): void
}
