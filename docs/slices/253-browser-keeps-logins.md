---
slice: 253
title: Browser keeps logins
depends:
notWith:
owns.253: src/main/browser/keepLogins.ts, scripts/probe-browser-logins.mjs, scripts/fixtures/browser-logins/**, tests/browserKeepLogins.test.ts
edits.253: src/main/browser/electronHost.ts, docs/user/browser.md, CHANGELOG.md, CLAUDE.md, docs/SDK-FACTS.md, docs/DEVELOPMENT.md
---

# Slice 253: Browser keeps logins

Queued, released by waldo 2026-12-31. Depends on: nothing open (slice 112 and every browser slice after it are done). Decisions: 1271 (one cookie jar per profile), 1274 (one per account for chats), 1279
(no clear-website-data button) and 1280 (blank after a restart, logins kept) stand; 2755-2761 (P1-P7 below, in order) add to them. Owns: see the frontmatter. One part, main process only. It can run
beside 254a (no shared file); it shares `docs/user/browser.md` and `CHANGELOG.md` with 254b, which the queue keeps apart by itself.

## Goal

A website that signs waldo in "until the browser closes" (a session cookie, such as Moore You's `PHPSESSID`) stays signed in after he restarts Dozer, for 30 days. Today every
restart of Dozer (every new build) drops those logins, because Electron never writes a cookie without an expiry to disk.

Out of scope, by name: a site that signs out by its own rule (Moore You does after about 30 minutes without activity: P2, nothing is done about it); a keep-alive; sites that
keep their login in `sessionStorage` (per page, gone at restart: no fix here); sharing logins between profiles (P3); a button that clears website logins (P4); a switch to turn
this off (P5); tabs (slice 254).

## Verified against the code (2026-12-31, 10c40fb)

"one-off" = a probe the spec session ran on 2026-12-31 (Electron 45.2.3, macOS arm64, hidden window, scratch `--user-data-dir`, only its own server on 127.0.0.1). It is not in
the repo: B0 turns it into `scripts/probe-browser-logins.mjs`.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A jar is `session.fromPartition('persist:dozer-browser-<kind>-<id>')`, prepared once per `Session` object in `prepareJar` (permission handlers, user agent, `will-download`) | `src/main/browser/jar.ts:8-11`; `src/main/browser/electronHost.ts:256-268`, `:271-272` | `keepLogins` is installed in `prepareJar`, so every jar gets it exactly once (B2). |
| No code reads or writes a cookie today | `grep -rln "\.cookies\b" src tests` finds nothing | `keepLogins.ts` is the first and only place; the rule in `CLAUDE.md:36` is reworded (B4). |
| Electron 45.2.3 has no option to persist session cookies | `grep -nE "persistSession|persist_session|restore.*session cookie" node_modules/electron/electron.d.ts` finds nothing; `Cookie.session` and `CookiesSetDetails.expirationDate` exist (`electron.d.ts:7726`, `:22404`) | The only way is to give the cookie an expiry (B1). |
| A cookie without an expiry is gone after a restart; one with `Max-Age` stays | one-off: run 1 loads a page answering `Set-Cookie: sess=s1; Path=/; HttpOnly; SameSite=Lax` and `keep=k1; Path=/; Max-Age=3600` on `persist:probe-plain`; run 2 (same userData) sends only `keep=k1` | The problem is real and is Electron's, not Dozer's. |
| Re-setting the cookie from `cookies.on('changed')` with `expirationDate` keeps it | one-off: same page on `persist:probe-promoted` with the listener of B1: run 1 lists `sess` as `session: false`, 30 days, still `httpOnly: true`, `sameSite: 'lax'`, `hostOnly: true`; run 2 sends `sess=s1; keep=k1; js=j1` | B1 works for HTTP and for `document.cookie` cookies (`js=j1`), and keeps the cookie's flags. |
| `changed` arrives late: setting the event's value at once undoes what the site did right after | review of round 1 (2026-12-31), Electron 45.2.3: one response with `sess=old` then `sess=; Max-Age=0` left `sess=old`, then `sess=new; Max-Age=3600` left `sess=old`, the same through `document.cookie`; a `cookies.get` before the `set` is not enough (the redirect case failed 2 of 10) | The cookie settles first (B1.2). |
| The re-set does not loop | one-off: one `set` per cookie; the `changed` event of the re-set has `session: false` | The `session !== true` guard ends it (B1.1). |
| A site's logout still removes a kept cookie | one-off: `Set-Cookie: sess=; Path=/; Max-Age=0` after the promotion: the next request sends only `keep=k1` | Nothing special is needed for logout. |
| A normal quit writes the kept cookie; a kill 0.5 s after it was set loses it | one-off: `app.quit()` then run 2 lists `sess` (`session: false`); `SIGKILL` then run 2 lists nothing | `flushStore()` within 1 s after a promotion (B1.4). |
| Moore You's login page sets `PHPSESSID` with no `Expires` and no `Max-Age` | `curl -sI https://client.mooreyou.be/login` on 2026-12-31: `set-cookie: PHPSESSID=...; path=/; secure; httponly; samesite=lax` | The site in waldo's session is exactly this case. |
| In waldo's session the second Moore You login came about 30 minutes after his last action there, with Dozer running all the time | `dozer://session/5f158970-7f63-4f61-a1ed-c060af0c7467`: screenshots at 09:34:04 (Moore), 09:36:15 and 09:37:10 (SiteGround); the invoice reached Moore at 10:04; the next `navigate` to Moore answered the login page | That one was the site's own time-out; this slice does not change it (P2) and the guide says so (B5). |
| `electronHost.ts` is not unit tested ("nothing here is unit tested (the probe and the smoke are)") | `src/main/browser/electronHost.ts:6` | The rule lives in a pure file with its own test; the host only calls it. |

## Behaviour

### B0. The probe (step 1, before any code)

`scripts/probe-browser-logins.mjs`, run as `npx electron scripts/probe-browser-logins.mjs --user-data-dir="$(mktemp -d)"`. Same shape as `scripts/probe-browser-views.mjs`: a
hidden window, sandboxed `WebContentsView`s, only its own server on 127.0.0.1, one line per check (`ok` or `FAIL`), then `RESULT ok` and exit code 0, or `RESULT FAIL` and 1. The
script starts itself a second time for the checks after a restart (`child_process.spawnSync(process.execPath, [script, '--user-data-dir=<same>', '--run=2', '--port=<n>'])`), so
one command runs everything. It imports `keepLogins` from the built output or copies its rule inline; either way the rule it runs must be the one of B1.

| Check | Does | Must be |
|---|---|---|
| L1 | jar without `keepLogins`: load a page that sets `sess` (no expiry, HttpOnly, SameSite=Lax) and `keep` (`Max-Age=3600`); restart; load a page that echoes the `Cookie` header | `keep=k1` only |
| L2 | jar with `keepLogins`: the same | `sess=s1; keep=k1` |
| L3 | L2's jar before the restart: `cookies.get({ name: 'sess' })` | `session: false`, `httpOnly: true`, `sameSite: 'lax'`, `hostOnly: true`, `expirationDate` within 60 s of now + 2,592,000 |
| L4 | jar with `keepLogins`: the page runs `document.cookie = 'js=j1; path=/'`; restart | the echo holds `js=j1` |
| L5 | jar with `keepLogins`: set, then a page answering `Set-Cookie: sess=; Path=/; Max-Age=0` | the echo has no `sess` |
| L6 | jar with `keepLogins`: count the `set` calls for one `Set-Cookie` | exactly 1 |
| L8 | jar with `keepLogins`: one response sets `sess=old` and then `sess=; Max-Age=0` | the echo has no `sess` |
| L9 | the same with `sess=old` and then `sess=new; Max-Age=3600` | `sess=new` |
| L10 | L8 through two `document.cookie` writes in one script | the echo has no `sess` |
| L11 | L9 through `document.cookie` | `sess=new` |
| L12 | `sess=old` on a 302 to a page that deletes it | the echo has no `sess` |
| L13 | one response sets `sess=s1` twice; `cookies.get` | `session: false` |
| L7 | jar with `keepLogins`: set, wait 1.5 s, then `process.kill(process.pid, 'SIGKILL')` from inside the probe's own child; restart | the echo holds `sess=s1` (the flush of B1.4) |

Record the results in `docs/SDK-FACTS.md` under a new heading `## Built-in browser (slice 253)`. If L2, L3, L4, L5, L6 or one of L8 to L13 fails: stop and report (README rule 4); do not change
the rule on your own.

### B1. The rule (`src/main/browser/keepLogins.ts`, pure, no Electron import)

1. `keptCookie(cookie, nowSeconds)` returns null unless `cookie.session === true`. It also returns null when `cookie.domain` is missing or, after removing one leading `.`,
   empty. Otherwise it returns the same cookie with an expiry:
   - `url`: `https://` when `cookie.secure === true`, else `http://`; then the domain without a leading `.`; then `cookie.path`, or `/` when that is missing or empty.
   - `name`, `value`: unchanged.
   - `path`: `cookie.path`, or `/` when missing or empty.
   - `secure`: `cookie.secure === true`. `httpOnly`: `cookie.httpOnly === true`.
   - `sameSite`: `cookie.sameSite`, or `'unspecified'` when missing.
   - `domain`: `cookie.domain`, only when `cookie.hostOnly === false`; the key is absent otherwise (a host-only cookie stays host-only).
   - `expirationDate`: `nowSeconds + KEEP_LOGIN_SECONDS`, with `KEEP_LOGIN_SECONDS = 2_592_000` (30 days, P1).
2. `keepLogins(store, deps)` adds one `changed` listener to `store`. The event arrives late (the site may already have removed or replaced the cookie), so a cookie settles before it is set again. Per cookie, with the key `JSON.stringify([name, domain, path or '/'])`:
   - **Every** `changed` event of a key, removals and persistent cookies included, drops what is waiting for that key. Electron reports an overwrite as the removal of the old cookie and then the new one.
   - An event with `removed === false` whose `keptCookie(cookie, now() / 1000)` is not null then waits `KEEP_SETTLE_MS = 250`; when the timer fires and nothing dropped or replaced it, `store.set(details)`. A finished or dropped entry is removed, so no value stays in memory after it.
   - A rejection of `set` is ignored. Every other event does nothing.
3. The 30 days count from the moment the site sets the cookie (P5): the expiry is computed when the event arrives, not when the timer fires. Each time the site sets it again as a session cookie, it is kept again from that moment. A visit that does
   not set the cookie does not extend it.
4. After a `set` that resolved, `keepLogins` starts one timer of `KEEP_FLUSH_MS = 700` unless one is already running; when it fires it calls `store.flushStore()` once and
   ignores a rejection. So a kept login is on disk at most 950 ms (settle and flush) after the site set it (P5).
5. Nothing in this file, or anywhere else, logs, returns or stores a cookie's name or value (P5). There is no log call in `keepLogins.ts` at all.

### B2. Where it runs (`src/main/browser/electronHost.ts`)

1. `prepareJar` gets one line, after the `setUserAgent` call: `keepLogins(ses.cookies)`. It is covered by the existing `prepared` guard, so one listener per jar.
2. It applies to every jar: profile jars and account (chat) jars, in the real app and in a test copy (whose jars are scratch). There is no setting and no profile field (P5).
3. Nothing else in the browser changes: pages, tools, the panel and the server text are untouched.

### B3. What does not change

A site that expires its own session still signs waldo out (P2). The jar stays per profile (P3). Nothing deletes a jar or a cookie (P4). A cookie that already has an expiry is
never touched.

Accepted limits (decision 2776, amends 2759): a `Partitioned` session cookie gets a second, unpartitioned copy that the site's logout does not remove (it can stay for up to 30 days), and a site that deletes its cookie about 250 to 252 ms after setting it can get the old one back. A cookie set less than 250 ms before Dozer quits is not kept.

### B4. `CLAUDE.md`

Line 36, the bullet that starts `The built-in browser's jars`, becomes exactly (P6; `253` is this slice):

```
- The built-in browser's jars (website cookies) live under Electron's userData (Partitions/dozer-browser-*), never in a config dir and never under ~/.claude; nothing logs or copies them, and nothing reads them except `keepLogins` (slice 253), which gives a session cookie an expiry of 30 days inside its own jar so a login survives a restart; a test copy's scratch --user-data-dir gives it scratch jars.
```

### B5. Guide

See "User guide and changelog".

## Interfaces

```ts
// src/main/browser/keepLogins.ts
export const KEEP_LOGIN_SECONDS = 2_592_000
export const KEEP_SETTLE_MS = 250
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

export function keptCookie(cookie: CookieLike, nowSeconds: number): KeptCookie | null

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

export function keepLogins(store: CookieStoreLike, deps?: KeepLoginsDeps): void
```

`electronHost.ts`: `import { keepLogins } from './keepLogins'` and the one line of B2.1. If TypeScript does not accept `ses.cookies` as `CookieStoreLike` because of the
listener's event type, widen `CookieStoreLike.on` until it does; do not cast `ses.cookies` to `any`.

## Decisions

Standing: 1271, 1274 (who shares a jar), 1279 (no clear-website-data button), 1280 (blank after a restart, logins kept), 1285 (jars under userData, nothing deletes one).

| # | Choice | waldo's answer (2026-12-31) |
|---|---|---|
| P1 | May the browser keep logins that have no expiry over a restart of Dozer? | Yes, for 30 days. He accepts that Dozer's code touches a cookie in memory and that `CLAUDE.md` is reworded for it. |
| P2 | A site that signs out after a time without activity (Moore You, about 30 minutes) | Do nothing: the site's own rule stands, as in Chrome. The guide says it. No keep-alive. |
| P3 | Logins per profile (decision 1271) | Stays per profile. No shared jar, no profile field for it. |
| P4 | A button that clears a profile's website logins | Not now. Signing out is done on the site. Decision 1279 stands on this point. |
| P5 | Small rules | Every session cookie of every jar (profiles and chats) gets 30 days from the moment the site sets it. Always on, no switch. A site's logout still removes it. Written to disk within 1 s. Dozer never logs a cookie's name or value. |
| P6 | Wording | The changelog line, the guide paragraph and the `CLAUDE.md` bullet, as approved in the question's preview (they are quoted in this spec). |
| P7 | The cut | Two slices: 253 (this one) and 254 (tabs, three parts). |

## Tests (Red first)

`tests/browserKeepLogins.test.ts` (pure; a fake store that records `set` and `flushStore` calls and lets the test fire `changed`; fake timers through `deps.setTimer`):

- T1: `keptCookie({ name: 'sess', value: 's1', domain: 'client.example.be', hostOnly: true, path: '/', secure: true, httpOnly: true, session: true, sameSite: 'lax' }, 1000)` equals `{ url: 'https://client.example.be/', name: 'sess', value: 's1', path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: 2_593_000 }` and has no `domain` key.
- T2: the same cookie with `session: false`, and with `session` absent: null both times.
- T3: a domain cookie `{ domain: '.example.be', hostOnly: false, secure: false, path: '/app', session: true, name: 'a', value: 'b' }`: `url` is `http://example.be/app`, `domain` is `.example.be`, `path` is `/app`, `secure` and `httpOnly` are false, `sameSite` is `'unspecified'`.
- T4: `path` absent and `path: ''` both give `path: '/'` and a `url` ending in `/`; `domain` absent, `''` and `'.'` each give null.
- T5: `keepLogins(store, { now: () => 5_000_000 })`; fire `changed` with a session cookie and `removed: false`: no `set` yet, one timer of 250; run it: `store.set` was called once with `expirationDate` 5000 + 2_592_000.
- T6: fire `changed` with `removed: true` (session cookie), and with `removed: false` and a cookie that has `session: false`: `store.set` was never called.
- T7: no loop: the fake store's `set` fires the removal of the cookie and then the same cookie with `session: false`; after one session cookie and its settle timer `set` was called exactly once and no timer waits.
- T8: two session cookies, run the settle timers, after the resolved `set`s no `flushStore` yet and one timer of 700; run it: `flushStore` called once. A third cookie after that: a second timer, a second `flushStore`.
- T9: a `set` that rejects: no unhandled rejection (await a tick), no flush timer started, and a later cookie is still kept. A `flushStore` that rejects: no unhandled rejection. (The settle timer is run first.)
- T10: `KEEP_LOGIN_SECONDS` is 2_592_000, `KEEP_SETTLE_MS` is 250 and `KEEP_FLUSH_MS` is 700.
- T11 (source check, in the same file): the text of `src/main/browser/keepLogins.ts` contains none of `console.`, `log(` and `import { log`; the text of `src/main/browser/electronHost.ts` contains `keepLogins(ses.cookies)` exactly once.
- T12: a session cookie, then its removal, then the settle timer: no `set`.
- T13: a session cookie, then a cookie of the same key with `session: false`: no `set`.
- T14: a session cookie, its removal, the same key with value `s2` and then `s3`: one `set`, with `s3`.
- T15: the same name on another domain, on the domain cookie `.client.example.be` and on another path, and `sessc` on `lient.example.be`: all are set.
- T16: `KEEP_SETTLE_MS + KEEP_FLUSH_MS` is at most 1000.
- T17: the time moves on between the event and the settle timer: the expiry counts from the event.

**Mutation (required):** in `keptCookie`, return `expirationDate: nowSeconds` (without the 30 days): T1 and T5 must fail. Run the suite red, restore, green.

**Mutation of round 1 (required):** drop the line that removes the waiting entry on a later event of the same key: T12 and T13 must fail.

## Smoke

Step 0, the probe: `npx electron scripts/probe-browser-logins.mjs --user-data-dir="$(mktemp -d)"` prints `RESULT ok`, exit code 0 (B0).

Then, like slice 155's smoke (scratch folders only, no real account, `Test-*` profiles, the fake SDK, a test copy on 9333; stop only the smoke's own pid and the http server it
started). Fixtures in `scripts/fixtures/browser-logins/`: `set.html` (its script runs `document.cookie = 'sess=s1; path=/'` and sets the title `set`) and `read.html` (its script
sets the title to `document.cookie`, or `none` when that is empty).

```
scripts/build-app-copy.sh --adhoc
python3 -m http.server 8767 --bind 127.0.0.1 --directory scripts/fixtures/browser-logins &
H="$(mktemp -d)"
DOZER_HOME="$H" DOZER_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_APP="<that bundle>" scripts/smoke.sh 9333
```

Read the window with `node scripts/read-window.mjs 9333`, change it with `scripts/eval-window.mjs`.

1. Create a profile `Test-Logins` on a `Test-*` account of the scratch home and a session on it. Send `browser call navigate {"url":"http://127.0.0.1:8767/set.html"}`: the answer has `Title: set`.
2. Send `browser call navigate {"url":"http://127.0.0.1:8767/read.html"}`: `Title: sess=s1`.
3. Wait 2 s, then restart the copy on the same home: `DOZER_HOME="$H" DOZER_FAKE_SDK=1 SMOKE_KEEP=1 SMOKE_RESTART=<pid> SMOKE_APP="<that bundle>" scripts/smoke.sh 9333`.
4. In the same session send `browser call navigate {"url":"http://127.0.0.1:8767/read.html"}` again: `Title: sess=s1`. Before this slice it is `Title: none`: check that once on main, or by commenting out the line of B2.1 in a second build, and say in the report which you did.
### Manual steps for waldo

Not blocking. After the next deploy: sign in to Moore You in the Browser tab, quit Dozer and reopen it within half an hour, open Moore You again. You should be signed in. If you
are not, tell me: then Moore keeps its login somewhere else than the cookie.

## User guide and changelog

- `docs/user/browser.md`, section `## What it is`: after the paragraph that starts `Website logins are kept per profile`, a new paragraph (P6):
  `A site that signs you in only until the browser closes stays signed in for 30 days, also after you restart Dozer. A site can still sign you out itself, for example after half an hour without activity; then you log in again.`
- `CHANGELOG.md`, under `## Unreleased` (P6):
  `- The built-in browser keeps you signed in to websites after you restart Dozer, also on sites that only remember you until the browser closes. Such a login is kept for 30 days.`

## Files

Owned (no other slice edits them): `src/main/browser/keepLogins.ts`, `scripts/probe-browser-logins.mjs`, `scripts/fixtures/browser-logins/**`, `tests/browserKeepLogins.test.ts`.

Edited, one concern each: `src/main/browser/electronHost.ts` (the import and the one line of B2.1), `docs/user/browser.md` and `CHANGELOG.md` (above), `CLAUDE.md` (B4, the one
bullet), `docs/SDK-FACTS.md` (B0), `docs/DEVELOPMENT.md` (one paragraph `Built-in browser, kept logins (slice 253, ...)` in the style of the slice 155 paragraph). Shared
one-liners: `docs/slices/STATUS.md` (row 253), `docs/slices/README.md` (table row).

## Done when

README rules 1-5; the probe passed and its results are in `docs/SDK-FACTS.md`; `npm test`, `npm run typecheck`, `npm run build`; the mutation ran red then green; the smoke
passed; the STATUS row is `done`; the review by `dozer-reviewer` returned LAND; then land on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1. (B0 is step 1.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
