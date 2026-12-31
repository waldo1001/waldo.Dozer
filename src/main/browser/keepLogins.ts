/**
 * Slice 253: a website that signs the user in "until the browser closes" (a session cookie) stays signed in after a restart, for 30 days. Electron never
 * writes a cookie without an expiry to disk and has no option to (docs/SDK-FACTS.md), so the cookie is set again with one, inside its own jar.
 * The only code that reads a cookie. Nothing here writes a name or a value anywhere else. Pure: no Electron import; `electronHost.ts` installs it.
 */

export const KEEP_LOGIN_SECONDS = 2_592_000
/** A cookie is set again only once nothing happened to it for this long. */
export const KEEP_SETTLE_MS = 250
/** With the settle time, a kept login is on disk within 1 s. */
export const KEEP_FLUSH_MS = 700

/** What the rule reads of Electron's `Cookie`. */
export interface CookieLike {
  name: string
  value: string
  domain?: string
  hostOnly?: boolean
  path?: string
  secure?: boolean
  httpOnly?: boolean
  session?: boolean
  sameSite?: 'unspecified' | 'no_restriction' | 'lax' | 'strict'
}

/** Electron's `CookiesSetDetails`, as far as the rule fills it. */
export interface KeptCookie {
  url: string
  name: string
  value: string
  domain?: string
  path: string
  secure: boolean
  httpOnly: boolean
  sameSite: 'unspecified' | 'no_restriction' | 'lax' | 'strict'
  expirationDate: number
}

/** The cookie as it is to be set again, or null when it is left alone. */
export function keptCookie(cookie: CookieLike, nowSeconds: number): KeptCookie | null {
  if (cookie.session !== true) return null
  const domain = cookie.domain ?? ''
  const host = domain.replace(/^\./, '')
  if (host === '') return null
  const secure = cookie.secure === true
  const path = cookie.path || '/'
  return {
    url: `${secure ? 'https' : 'http'}://${host}${path}`,
    name: cookie.name,
    value: cookie.value,
    // A host-only cookie stays host-only: with a `domain` Chromium would send it to the subdomains too.
    ...(cookie.hostOnly === false ? { domain } : {}),
    path,
    secure,
    httpOnly: cookie.httpOnly === true,
    sameSite: cookie.sameSite ?? 'unspecified',
    expirationDate: nowSeconds + KEEP_LOGIN_SECONDS,
  }
}

/** What the rule needs of Electron's `Cookies`; `session.cookies` fits it. */
export interface CookieStoreLike {
  on(event: 'changed', listener: (event: unknown, cookie: CookieLike, cause: string, removed: boolean) => void): unknown
  set(details: KeptCookie): Promise<void>
  flushStore(): Promise<void>
}

export interface KeepLoginsDeps {
  /** Milliseconds; default `Date.now`. */
  now?: () => number
  /** Default `setTimeout`. */
  setTimer?: (run: () => void, ms: number) => unknown
}

export function keepLogins(store: CookieStoreLike, deps: KeepLoginsDeps = {}): void {
  const now = deps.now ?? Date.now
  const setTimer = deps.setTimer ?? ((run: () => void, ms: number) => setTimeout(run, ms))
  let flushPending = false
  const flushSoon = (): void => {
    if (flushPending) return
    flushPending = true
    setTimer(() => {
      flushPending = false
      store.flushStore().catch(() => {})
    }, KEEP_FLUSH_MS)
  }
  // `changed` arrives late: by then the site may have removed or replaced the cookie in the same response, and setting the event's value again would
  // undo that. So a cookie waits here until it is quiet, and any later change of it drops the wait.
  const settling = new Map<string, KeptCookie>()
  store.on('changed', (_event, cookie, _cause, removed) => {
    const key = JSON.stringify([cookie.name, cookie.domain, cookie.path || '/'])
    settling.delete(key)
    if (removed) return
    // The expiry counts from here, when the site set it. The change our own `set` makes has `session: false`, so it ends here the second time.
    const kept = keptCookie(cookie, now() / 1000)
    if (kept === null) return
    settling.set(key, kept)
    setTimer(() => {
      if (settling.get(key) !== kept) return
      settling.delete(key)
      store.set(kept).then(flushSoon, () => {})
    }, KEEP_SETTLE_MS)
  })
}
