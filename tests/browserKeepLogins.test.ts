import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { KEEP_FLUSH_MS, KEEP_LOGIN_SECONDS, KEEP_SETTLE_MS, keepLogins, keptCookie, type CookieLike, type CookieStoreLike, type KeptCookie } from '../src/main/browser/keepLogins'

type Changed = Parameters<CookieStoreLike['on']>[1]

/** Records `set` and `flushStore`, and lets the test fire `changed`. */
class FakeStore implements CookieStoreLike {
  sets: KeptCookie[] = []
  flushes = 0
  setResult: () => Promise<void> = () => Promise.resolve()
  flushResult: () => Promise<void> = () => Promise.resolve()
  onSet: (details: KeptCookie) => void = () => {}
  private listeners: Changed[] = []
  on(_event: 'changed', listener: Changed): void {
    this.listeners.push(listener)
  }
  set(details: KeptCookie): Promise<void> {
    this.sets.push(details)
    this.onSet(details)
    return this.setResult()
  }
  flushStore(): Promise<void> {
    this.flushes++
    return this.flushResult()
  }
  fire(cookie: CookieLike, removed = false): void {
    for (const listener of this.listeners) listener({}, cookie, 'explicit', removed)
  }
}

/** Timers that run when the test says so, by their delay: 250 is the settle time of a cookie, 700 the flush. */
function fakeTimers() {
  const timers: { run: () => void; ms: number }[] = []
  const run = (ms: number): void => {
    const due = timers.filter((t) => t.ms === ms)
    for (const t of due) timers.splice(timers.indexOf(t), 1)
    for (const t of due) t.run()
  }
  return {
    timers,
    setTimer: (fn: () => void, ms: number) => timers.push({ run: fn, ms }),
    settle: () => run(250),
    flush: () => run(700),
  }
}

/** A store with the rule installed, and its timers. */
function kept(now: () => number = () => 5_000_000) {
  const store = new FakeStore()
  const clock = fakeTimers()
  keepLogins(store, { now, setTimer: clock.setTimer })
  return { store, ...clock }
}

const sessionCookie: CookieLike = { name: 'sess', value: 's1', domain: 'client.example.be', hostOnly: true, path: '/', secure: true, httpOnly: true, session: true, sameSite: 'lax' }
const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve))

describe('browser kept logins', () => {
  it('T1 gives a host-only session cookie an expiry of 30 days and no domain', () => {
    const kept = keptCookie(sessionCookie, 1000)
    expect(kept).toEqual({ url: 'https://client.example.be/', name: 'sess', value: 's1', path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: 2_593_000 })
    expect(kept).not.toHaveProperty('domain')
  })

  it('T2 leaves a cookie that is not a session cookie alone', () => {
    expect(keptCookie({ ...sessionCookie, session: false }, 1000)).toBeNull()
    const { session: _session, ...without } = sessionCookie
    expect(keptCookie(without, 1000)).toBeNull()
  })

  it('T3 keeps a domain cookie a domain cookie', () => {
    expect(keptCookie({ domain: '.example.be', hostOnly: false, secure: false, path: '/app', session: true, name: 'a', value: 'b' }, 0)).toEqual({
      url: 'http://example.be/app',
      domain: '.example.be',
      path: '/app',
      name: 'a',
      value: 'b',
      secure: false,
      httpOnly: false,
      sameSite: 'unspecified',
      expirationDate: KEEP_LOGIN_SECONDS,
    })
  })

  it('T4 fills a missing path and refuses a cookie without a domain', () => {
    const { path: _path, ...noPath } = sessionCookie
    for (const cookie of [noPath, { ...sessionCookie, path: '' }]) {
      const kept = keptCookie(cookie, 0)
      expect(kept?.path).toBe('/')
      expect(kept?.url.endsWith('/')).toBe(true)
    }
    const { domain: _domain, ...noDomain } = sessionCookie
    for (const cookie of [noDomain, { ...sessionCookie, domain: '' }, { ...sessionCookie, domain: '.' }]) expect(keptCookie(cookie, 0)).toBeNull()
  })

  it('T5 sets a session cookie again with its expiry, once it has settled', () => {
    const { store, timers, settle } = kept()
    store.fire(sessionCookie)
    expect(store.sets).toHaveLength(0)
    expect(timers.map((t) => t.ms)).toEqual([250])
    settle()
    expect(store.sets).toHaveLength(1)
    expect(store.sets[0]?.expirationDate).toBe(5000 + 2_592_000)
  })

  it('T6 does nothing for a removal or a cookie with an expiry', () => {
    const { store, timers } = kept()
    store.fire(sessionCookie, true)
    store.fire({ ...sessionCookie, session: false })
    expect(timers).toHaveLength(0)
    expect(store.sets).toHaveLength(0)
  })

  it('T7 does not loop on its own change', () => {
    const { store, timers, settle } = kept()
    // Electron reports an overwrite as the removal of the old cookie and then the new one.
    store.onSet = () => {
      store.fire(sessionCookie, true)
      store.fire({ ...sessionCookie, session: false })
    }
    store.fire(sessionCookie)
    settle()
    expect(timers).toHaveLength(0)
    expect(store.sets).toHaveLength(1)
  })

  it('T8 flushes once after a set, one timer at a time', async () => {
    const { store, timers, settle, flush } = kept()
    store.fire(sessionCookie)
    store.fire({ ...sessionCookie, name: 'other' })
    settle()
    await tick()
    expect(store.flushes).toBe(0)
    expect(timers.map((t) => t.ms)).toEqual([700])
    flush()
    expect(store.flushes).toBe(1)
    store.fire({ ...sessionCookie, name: 'third' })
    settle()
    await tick()
    expect(timers).toHaveLength(1)
    flush()
    expect(store.flushes).toBe(2)
  })

  it('T9 ignores a rejected set and a rejected flush', async () => {
    const unhandled: unknown[] = []
    const seen = (reason: unknown): void => void unhandled.push(reason)
    process.on('unhandledRejection', seen)
    try {
      const { store, timers, settle, flush } = kept()
      store.setResult = () => Promise.reject(new Error('no'))
      store.fire(sessionCookie)
      settle()
      await tick()
      expect(timers).toHaveLength(0)
      store.setResult = () => Promise.resolve()
      store.fire(sessionCookie)
      settle()
      await tick()
      expect(store.sets).toHaveLength(2)
      store.flushResult = () => Promise.reject(new Error('no'))
      flush()
      await tick()
      await tick()
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', seen)
    }
  })

  it('T10 keeps for 30 days, settles for 250 ms and flushes after 700 ms', () => {
    expect(KEEP_LOGIN_SECONDS).toBe(2_592_000)
    expect(KEEP_SETTLE_MS).toBe(250)
    expect(KEEP_FLUSH_MS).toBe(700)
  })

  it('T11 never logs, and the host installs it once', () => {
    const rule = readFileSync(join(__dirname, '..', 'src', 'main', 'browser', 'keepLogins.ts'), 'utf8')
    for (const banned of ['console.', 'log(', 'import { log']) expect(rule).not.toContain(banned)
    const host = readFileSync(join(__dirname, '..', 'src', 'main', 'browser', 'electronHost.ts'), 'utf8')
    expect(host.split('keepLogins(ses.cookies)')).toHaveLength(2)
  })

  it('T12 does not bring back a cookie the site removed right after', () => {
    const { store, settle } = kept()
    store.fire(sessionCookie)
    store.fire(sessionCookie, true)
    settle()
    expect(store.sets).toHaveLength(0)
  })

  it('T13 does not undo a cookie with an expiry that replaced it', () => {
    const { store, settle } = kept()
    store.fire(sessionCookie)
    store.fire({ ...sessionCookie, value: 'new', session: false })
    settle()
    expect(store.sets).toHaveLength(0)
  })

  it('T14 keeps only the newest value of a cookie that was replaced', () => {
    const { store, settle } = kept()
    store.fire(sessionCookie)
    store.fire(sessionCookie, true)
    store.fire({ ...sessionCookie, value: 's2' })
    store.fire({ ...sessionCookie, value: 's3' })
    settle()
    expect(store.sets.map((c) => c.value)).toEqual(['s3'])
  })

  it('T15 settles each cookie on its own, by name, domain and path', () => {
    const { store, settle } = kept()
    const cookies: CookieLike[] = [
      sessionCookie,
      { ...sessionCookie, domain: 'other.example.be' },
      { ...sessionCookie, domain: '.client.example.be', hostOnly: false },
      { ...sessionCookie, path: '/app' },
      { ...sessionCookie, name: 'sessc', domain: 'lient.example.be' },
    ]
    for (const cookie of cookies) store.fire(cookie)
    settle()
    expect(store.sets).toHaveLength(cookies.length)
  })

  it('T16 has a kept login on disk within 1 s', () => {
    expect(KEEP_SETTLE_MS + KEEP_FLUSH_MS).toBeLessThanOrEqual(1_000)
  })

  it('T17 counts the 30 days from the moment the site set the cookie', () => {
    let time = 5_000_000
    const { store, settle } = kept(() => time)
    store.fire(sessionCookie)
    time = 9_000_000
    settle()
    expect(store.sets[0]?.expirationDate).toBe(5000 + 2_592_000)
  })
})
