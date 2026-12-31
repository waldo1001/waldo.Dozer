import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { KEEP_FLUSH_MS, KEEP_LOGIN_SECONDS, keepLogins, keptCookie, type CookieLike, type CookieStoreLike, type KeptCookie } from '../src/main/browser/keepLogins'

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

/** Timers that run when the test says so. */
function fakeTimers() {
  const timers: { run: () => void; ms: number }[] = []
  return {
    timers,
    setTimer: (run: () => void, ms: number) => timers.push({ run, ms }),
    runAll: () => timers.splice(0).forEach((t) => t.run()),
  }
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

  it('T5 sets a session cookie again with its expiry', () => {
    const store = new FakeStore()
    keepLogins(store, { now: () => 5_000_000, setTimer: fakeTimers().setTimer })
    store.fire(sessionCookie)
    expect(store.sets).toHaveLength(1)
    expect(store.sets[0]?.expirationDate).toBe(5000 + 2_592_000)
  })

  it('T6 does nothing for a removal or a cookie with an expiry', () => {
    const store = new FakeStore()
    keepLogins(store, { setTimer: fakeTimers().setTimer })
    store.fire(sessionCookie, true)
    store.fire({ ...sessionCookie, session: false })
    expect(store.sets).toHaveLength(0)
  })

  it('T7 does not loop on its own change', () => {
    const store = new FakeStore()
    store.onSet = () => store.fire({ ...sessionCookie, session: false })
    keepLogins(store, { setTimer: fakeTimers().setTimer })
    store.fire(sessionCookie)
    expect(store.sets).toHaveLength(1)
  })

  it('T8 flushes once after a set, one timer at a time', async () => {
    const store = new FakeStore()
    const { timers, setTimer, runAll } = fakeTimers()
    keepLogins(store, { setTimer })
    store.fire(sessionCookie)
    store.fire({ ...sessionCookie, name: 'other' })
    await tick()
    expect(store.flushes).toBe(0)
    expect(timers.map((t) => t.ms)).toEqual([1_000])
    runAll()
    expect(store.flushes).toBe(1)
    store.fire({ ...sessionCookie, name: 'third' })
    await tick()
    expect(timers).toHaveLength(1)
    runAll()
    expect(store.flushes).toBe(2)
  })

  it('T9 ignores a rejected set and a rejected flush', async () => {
    const unhandled: unknown[] = []
    const seen = (reason: unknown): void => void unhandled.push(reason)
    process.on('unhandledRejection', seen)
    try {
      const store = new FakeStore()
      const { timers, setTimer, runAll } = fakeTimers()
      keepLogins(store, { setTimer })
      store.setResult = () => Promise.reject(new Error('no'))
      store.fire(sessionCookie)
      await tick()
      expect(timers).toHaveLength(0)
      store.setResult = () => Promise.resolve()
      store.fire(sessionCookie)
      await tick()
      expect(store.sets).toHaveLength(2)
      store.flushResult = () => Promise.reject(new Error('no'))
      runAll()
      await tick()
      await tick()
      expect(unhandled).toEqual([])
    } finally {
      process.off('unhandledRejection', seen)
    }
  })

  it('T10 keeps for 30 days and flushes after 1 s', () => {
    expect(KEEP_LOGIN_SECONDS).toBe(2_592_000)
    expect(KEEP_FLUSH_MS).toBe(1_000)
  })

  it('T11 never logs, and the host installs it once', () => {
    const rule = readFileSync(join(__dirname, '..', 'src', 'main', 'browser', 'keepLogins.ts'), 'utf8')
    for (const banned of ['console.', 'log(', 'import { log']) expect(rule).not.toContain(banned)
    const host = readFileSync(join(__dirname, '..', 'src', 'main', 'browser', 'electronHost.ts'), 'utf8')
    expect(host.split('keepLogins(ses.cookies)')).toHaveLength(2)
  })
})
