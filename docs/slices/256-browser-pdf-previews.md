---
slice: 256
title: Previews a web page makes itself (blob:)
depends: 255
notWith:
owns.256: tests/browserBlobPreviews.test.ts
edits.256: src/shared/browser.ts, src/main/browser/pages.ts, src/main/browser/readPage.ts, scripts/probe-browser-tabs.mjs, tests/browserPages.test.ts, docs/user/browser.md, CHANGELOG.md, docs/SDK-FACTS.md, docs/DEVELOPMENT.md
---

# Slice 256: Previews a web page makes itself (blob:)

`queued`. Depends on: 255. Decisions: 1278 (amended by 2783), 1292, 2770, 2771, 2776 and 2783 to 2789 (P1 to P7 below). Owns: `tests/browserBlobPreviews.test.ts`.

## Goal

A web app that shows a PDF (or another preview) through a `blob:` address it made itself works in the built-in browser, in a new tab or in the same tab. Today that gives an
empty tab or nothing. The tab is named after the site, the download bar names the site, and `read_page` tells Claude to use `screenshot` on a PDF.

Out of scope, by name: typing or navigating to a `blob:` address (toolbar, `navigate`, `new_tab`: `openableUrl` does not change); reading the text of a PDF; a PDF inside a frame
of a page (it shows already, `read_page` says nothing about it); the viewer's print button (not tested); keeping a preview after its page dropped it; `data:`, `file:` and
every other scheme, which stay blocked.

## Verified against the code (2026-12-31, 1d309ac)

"one-off" = a probe the spec session ran on 2026-12-31 (Electron 45.2.3, macOS arm64, hidden window, sandboxed `WebContentsView` without preload, its own server on 127.0.0.1).
It is not in the repo; step 1 of the slice puts its checks in `scripts/probe-browser-tabs.mjs`. Slice 255 edits `pages.ts` too: find a function by name, not by line.

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| A page may open a tab only for an empty page, http or https | `src/main/browser/pages.ts:53`, `mayOpen`, used by `tabAsked` | B1.2. |
| The leave guard stops a main-frame navigation to any protocol but `http:`, `https:` and `about:` | `pages.ts`, `wire`, the `will-leave` handler | B1.3. The `setImmediate` and the `navigations` check stay as they are. |
| The toolbar, `navigate` and `new_tab` check with `openableUrl` | `src/main/ipc/browser.ts:25`, `toolset/navigate.ts:15`, `toolset/tabs.ts:52` | Not changed, so a typed `blob:` address stays refused. |
| `new URL('blob:https://a.example:8443/1').origin` is `https://a.example:8443`; for `blob:null/x`, `blob:file:///x` and `blob:blob:https://a/1` it is the text `null` | `node -e` | B1.1: one helper reads the site from the origin. |
| Chromium's PDF viewer works in these views without `plugins: true`, for http and for `blob:`; only the guard blocks `blob:` | one-off, `win-empty`, `win-direct`, `same`, `http-same`, `http-win`; screenshot looked at | No change to `electronHost.ts`. |
| The main frame keeps the `blob:` address; the viewer's own frames are subframes | one-off, `did-start-navigation` with `isMainFrame: false` | The guard never sees them. |
| A `blob:` HTML page has the origin of its site, `sandbox: true` and no `require` | one-off, `win-direct-html` | No more rights than the site (P1). |
| Without a title of its own, a `blob:` PDF is titled by its id (`42bb4eef-...`) and a `blob:` HTML page by its whole address | one-off, `getTitle()` | B2 covers both. |
| The label of a tab is its title, else its host; `new URL('blob:...').host` is empty | `src/shared/browser.ts:28`, `tabLabel`; used by `BrowserTabStrip.tsx:21` and `toolset/tabs.ts:13` | B2: one change covers the strip and `list_tabs`. |
| `document.contentType` is `application/pdf` in the main frame of a PDF; the real `READ_PAGE_SCRIPT` runs there and answers no texts, no frames, no elements and an empty title | one-off, the script of 1d309ac on `win-empty` and `http-same` | B3. |
| A page with a PDF in an `iframe` answers its own text and one readable frame | one-off, `iframe` | Not a PDF tab: unchanged. |
| `read_page` answers what `formatRead` makes of a `ReadValue` | `src/main/browser/readPage.ts:259`, `toolset/readPage.ts` | An optional field keeps every other answer as it is. |
| The site of a download is `new URL(item.url()).host`, empty for `blob:` | `pages.ts`, `takeDownload` | B4. |
| `DownloadBar.tsx` prints the site it is given | `src/renderer/src/browser/DownloadBar.tsx` | No renderer change. |
| The viewer's download button gives an ordinary `will-download` from the tab, named `<id>.pdf` | one-off, `win-empty-click` | It goes through **Save** and **Refuse** (1292). |
| A `blob:` file Chromium cannot show, in a new tab, becomes a download and leaves the tab's address empty | one-off, `win-direct-octet` | `onDownload` closes that tab already (2770, rule 6). |
| After the page called `URL.revokeObjectURL`, **Reload** fails with `ERR_FILE_NOT_FOUND` (-6) | one-off, `revoke` | The guide says so (P6). |

## Behaviour

### B1. What a page may open

1. `blobSite(url)` in `src/shared/browser.ts`: the host (with its port) of the http or https site that made a `blob:` address, else null. It is null for every address that is not
   `blob:`, for an origin of `null` (a sandboxed frame, a `data:` page), for `blob:file:` and for text that does not parse.
2. `mayOpen` in `pages.ts` also answers true when `blobSite(url) !== null`.
3. The `will-leave` handler also returns early (no stop) when `blobSite(String(url)) !== null`. `page.navigations` still counts it. Everything else is stopped as today.
4. Nothing else changes: the limit of 8, whose tab it is, the note `A new tab opened: tab 2, blob:https://...` and the jar are those of 254c.

### B2. The tab's name (`tabLabel`, `src/shared/browser.ts`)

1. With `blobSite(tab.url)` not null, a title counts as no title when it equals the address, the address without its `#...` part, or the text after the last `/` of the address
   without its `#...` part (both sides trimmed).
2. Without a title, such a tab is called by `blobSite(tab.url)`, for example `client.mooreyou.be`. A PDF with a title of its own keeps it.
3. Tabs on every other address keep the rule of 2771; an http PDF stays `f.pdf`.

### B3. `read_page` on a PDF (`src/main/browser/readPage.ts`)

1. `READ_PAGE_SCRIPT`: right after `const out = {...}`, `if (document.contentType === 'application/pdf') out.pdf = true`. On any other page the field is absent.
2. `formatRead`: with `value.pdf` true, the line under `Text:` is `PDF_TEXT` and `value.texts` is not printed. All other lines stay. So a PDF without a title answers:

```
Size: 1280x800
URL: blob:https://a.example/1
Title: 
Sign-in: no

Text:
This tab shows a PDF; its text cannot be read here. Use screenshot to see it.

Elements: none
```

3. This holds for a PDF on an http or https address too.

### B4. The download bar (`takeDownload`, `pages.ts`)

`site` is `blobSite(item.url())` when that is not null, else what it is today. A `data:` address keeps an empty site.

## Interfaces

```ts
// src/shared/browser.ts
/** 256 (B1.1): the host of the http or https site that made this `blob:` address; null for any other address. */
export function blobSite(url: string): string | null

// src/main/browser/readPage.ts
/** 256 (B3): what read_page says instead of the text of a PDF. */
export const PDF_TEXT = 'This tab shows a PDF; its text cannot be read here. Use screenshot to see it.'
export interface ReadValue {
  // ... as it is
  /** 256 (B3): the tab itself shows a PDF; absent on any other page. */
  pdf?: true
}
```

`src/shared/contracts.ts` does not change.

## Decisions

Follows 1292, 2770, 2771 and 2776. New, asked of waldo on 2026-12-31 and released as 2783 to 2789 (P1 to P7):

| P | Question | Answer |
|---|---|---|
| P1 | Which `blob:` addresses open (amends 1278) | Every `blob:` address made by an http or https site, opened by a page, in the same tab or a new one, with no more rights than that site. waldo and Claude still cannot type or navigate to one. |
| P2 | The tab's name | The site that made it, when the title is only the address or its id. A real title stays. |
| P3 | `read_page` on a PDF | One line: `This tab shows a PDF; its text cannot be read here. Use screenshot to see it.` Also for a PDF on an http address. |
| P4 | The download bar for a `blob:` file | It shows the site that made the file. |
| P5 | Changelog | The line under "User guide and changelog". |
| P6 | Guide | The first line of `## Limits` names previews, and a new line says a preview can be gone on **Reload**. |
| P7 | The cut | One part, after 255 (both edit `src/main/browser/pages.ts`). |

## Tests (Red first)

`tests/browserBlobPreviews.test.ts` (new; `createBrowserKit`, `FakeView`, `FakeDownload` as in `tests/browserTabPopups.test.ts`; nothing loads a page):
- T1: `blobSite` answers `a.example` for `blob:https://a.example/1`, `a.example:8443` for `blob:https://a.example:8443/1` and `127.0.0.1:8765` for `blob:http://127.0.0.1:8765/1`.
- T2: `blobSite` is null for `blob:null/1`, `blob:file:///x`, `blob:blob:https://a.example/1`, `https://a.example/`, `data:text/html,x`, `''` and `not a url`.
- T3: `view.askTab('blob:https://a.example/1')` is true; `view.askTab('blob:null/1')` and `view.askTab('blob:file:///x')` are false and leave `pages.state('s1')` equal to before.
- T4: `view.fire('will-leave', 'blob:https://a.example/1')`, one `setImmediate` later `view.stopped` is 0; the same with `blob:null/1` gives 1.
- T5: `will-leave` with `foo://x`, then `blob:https://a.example/1`, one `setImmediate` later: `view.stopped` is 0 (the newer navigation is counted).
- T6: `openableUrl('blob:https://a.example/1')` is null (the toolbar and the tools stay closed).
- T7: `tabLabel` with url `blob:https://a.example/42bb4eef-9812-4382-866c-697421c18cf7` answers `a.example` for the title `42bb4eef-9812-4382-866c-697421c18cf7`, for the whole address as title and for an empty title; and with `#page=2` after the url and the id as title.
- T8: the same url with title `Invoice 4711` answers `Invoice 4711`; `{ title: 'f.pdf', url: 'https://a.example/f.pdf' }` answers `f.pdf`.
- T9: a download whose `url()` is `blob:https://a.example:8443/1` waits with `site: 'a.example:8443'`; one with `data:text/plain,x` waits with `site: ''`. (The third argument of `new FakeDownload(name, size, address)`.)
- T10: `formatRead` of a `ReadValue` with `pdf: true`, no texts, no elements and an empty title equals the block of B3.2, line for line.
- T11: the same value without `pdf` has no `This tab shows a PDF` in it.
- T12: `READ_PAGE_SCRIPT` run with `runRead` of `tests/fakes/fakeDom.ts` on an ordinary page: `'pdf' in value` is false. The true case is checked by the probe.

`tests/browserPages.test.ts` (changed): the case `does not stop inside the event that reports the navigation` uses `foo://x` instead of `blob:https://a.example/1`; nothing else in it changes.

T40 of `tests/browserTabPopups.test.ts`, `tests/browserReadPage.test.ts`, `tests/browserReadInUse.test.ts`, `tests/browserToolReadPage.test.ts` and `tests/browserShared.test.ts` stay green unchanged.

**Mutation (required):** in the `will-leave` handler, leave out the `blobSite` check: T4 must fail.

## Smoke

**Step 1, before the code, the probe:** change `scripts/probe-browser-tabs.mjs`, checks G (the app's real `ElectronPageHost` and `BrowserPages`):
- The server also answers `/f.pdf`: a one-page PDF made in the script, `content-type: application/pdf`.
- `same-tab-blob`: the first tab ends on an address that starts with `blob:http://127.0.0.1`. `popup-then-blob`, `popup-then-blob-later`, `popup-page-then-blob` and `popup-then-blob-claude`: the first tab stays on `/opener` and the second ends on such an address.
- New `popup-pdf` (fetch `/f.pdf`, make a blob of type `application/pdf`, `window.open(blobUrl)`) and `http-pdf` (`location.href = '/f.pdf'`): the tab ends on its address and `READ_PAGE_SCRIPT` evaluated there answers `pdf: true`.
- New `popup-null-blob`: a frame with `sandbox="allow-scripts allow-popups"` and a `srcdoc` that calls `window.open` with a blob of its own: no tab ends on an address that starts with `blob:null`.
- `blocked-then-http-next-task` and `blocked-then-app-load` use `foo://x` instead of a blob, so that they still test a blocked address.
- The check that nothing blocked loaded accepts `blob:http` addresses besides the ones it accepts now, and nothing more.

Before the code the changed blob cases print `FAIL` (that is the Red of the guard); after it, `npx electron scripts/probe-browser-tabs.mjs --user-data-dir="$(mktemp -d)"` prints `RESULT ok`, exit code 0.
Report both outputs.

**Then** `npm test`, `npm run typecheck`, `npm run build`, and a test copy as in the Smoke section of `254-browser-tabs.md` (scratch folders, no real account, `Test-*` profiles, the fake SDK, a
port of the loop; stop only the smoke's own pid and the http server it started). Set `DOZER_HOME` on the launch command itself. Serve a scratch folder on 127.0.0.1 with a page that has two
buttons, one that opens a PDF blob with `window.open('')` and then `location`, one that opens it in the same tab, and one link that downloads a blob (`<a download="a.txt">`):

1. `click` on the first button: a second tab, in front, named `127.0.0.1:<port>`; `screenshot` shows the PDF. Look at the picture.
2. `read_page` in that tab has the line of P3. `list_tabs` names the tab `127.0.0.1:<port>`.
3. The second button: the first tab shows the PDF; **Back** returns to the page.
4. The download link: the bar says `a.txt from 127.0.0.1:<port>, ...`. Press **Refuse**.
5. Type the `blob:` address of the preview in the address field: `Only http and https addresses can be opened.`
6. The app still runs after all of it (its own pid).

Never press the print button of the viewer: it can open a real print dialog.

Manual steps for waldo: open a PDF preview in Moore You in the Browser tab of the installed app after the next deploy.

## User guide and changelog

`docs/user/browser.md`, `## Limits`: the first line becomes two lines:

```
- Only `http` and `https` addresses open, and previews a web page makes itself, such as a PDF. Permissions of a site (camera, location and so on) are denied.
- A preview can be gone when you press **Reload**; open it again from the web app.
```

`CHANGELOG.md`, under `## Unreleased`:

```
- The built-in browser shows PDF previews that a web app opens in a new tab, instead of an empty tab.
```

## Files

**256**, one part. Owned: `tests/browserBlobPreviews.test.ts`. Edited: `src/shared/browser.ts` (`blobSite`, `tabLabel`), `src/main/browser/pages.ts` (`mayOpen`, the `will-leave` handler,
`takeDownload`), `src/main/browser/readPage.ts` (B3), `scripts/probe-browser-tabs.mjs` (step 1), `tests/browserPages.test.ts` (the one address), `docs/user/browser.md`, `CHANGELOG.md`,
`docs/SDK-FACTS.md` (under `## Built-in browser (slice 254)`: the one-off facts of the table above, with the probe's new output; the line `A blocked preview in a new tab leaves that tab on
about:blank` becomes one about other blocked addresses), `docs/DEVELOPMENT.md` (one paragraph). Shared: the `STATUS.md` row. `docs/slices/254-browser-tabs.md` is not edited: P1 replaces what it
says about `blob:`.

## Done when

README rules, `STATUS.md` row, the review by `dozer-reviewer`, then land.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] The spec names the guide page and the changelog line, or says "Nothing visible to the user."
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
