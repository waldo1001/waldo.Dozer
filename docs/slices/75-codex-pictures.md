---
slice: 75
title: Codex pictures
parts: 75a, 75b
depends: 73
owns.75a: src/main/sessions/codex/pictures.ts, tests/codexPictures.test.ts, tests/codexPictureFile.test.ts
edits.75a: src/main/sessions/codex/{translate,runner,history}.ts, src/main/sessions/manager.ts, src/main/sessions/pickFiles.ts, src/main/ipc/sessions.ts, src/main/sessions/validate.ts, src/main/codex/devFakeCodex.ts, tests/fakes/fakeCodexThreads.ts, tests/codexTranslate.test.ts
owns.75b: src/renderer/src/chat/codex/{CodexPicture.tsx,pictureView.ts,picture.css}, tests/codexPictureView.test.ts
edits.75b: src/renderer/src/chat/{model.ts,MessageList.tsx,ChatPane.tsx}
---

# Slice 75: Codex pictures

`now`, released 2026-11-16. Depends on: 73 (done). Decisions: 79, 133, 136, 630, 641, 660, 675-703; P1-P9 below = 790-798. Owns: see the frontmatter.

Fifth spec of the Codex series (`docs/CODEX-ROADMAP.md`, row 5; its plain-chat half was slice 68). Facts: `docs/CODEX-FACTS.md`
"Models, usage, pictures" and probe L-7.

waldo, 2026-11-16: "take your recommendations" for every choice of the remaining Codex specs (5 to 8) and work without asking; each
choice below is the spec session's recommendation, accepted in advance, listed for him to overrule later.

## Goal

A picture Codex makes appears in the chat: inline, with its prompt as a caption, a click to enlarge, and Reveal in Finder, Save as and
"Use in next message". The file stays where Codex saved it (the account's `generated_images`); Claunes writes nothing there and never
sends megabytes of base64 through the event log. Out of scope: the archive copy of pictures (spec 7), picture usage figures (spec 6).

## Verified against the code (2026-11-16, commit 7188feb)

| Fact | Where | Consequence |
|---|---|---|
| `imageGeneration` becomes the notice `Codex made a picture. Pictures are shown with a later update.`; `CodexItem` has no `result`, `savedPath`, `revisedPrompt` | `src/main/sessions/codex/translate.ts:27-42`, `:87`, `:159-160` | B1 replaces it |
| Every event goes over IPC (`session:event`) and stays in `live.events`, returned whole by `sessions.events()` | `src/main/sessions/manager.ts:2022-2041`; `src/shared/contracts.ts:647`, `:763` | B1: the event carries an id, never the bytes |
| `ChatEvent` union and `ContentBlock` (three types, assumed in five places) | `contracts.ts:359-381`; `src/renderer/src/chat/model.ts:105` | P1: a new ChatEvent, not a ContentBlock |
| Consumers ignore unknown event types: the renderer model (`default: break`), the link view (`switch` without default output), the archive export (only `user_message`/`assistant_message`/`tool_result`) | `model.ts:195-197`; `src/main/sessionLinks/view.ts:66-100`; `src/main/archive/export.ts:49-76` | a new event type needs no change there |
| History rebuilds items through `translateItem` (`started`, then `completed`) with `itemsView: 'full'` | `src/main/sessions/codex/history.ts:36-53`; `runner.ts:752` | B1 covers reopened sessions |
| The CSP is `img-src 'self' data:` (meta tag); no custom protocol exists; the Files panel serves an image as a data URL over IPC (10 MB cap), through `openRegular` (`O_NOFOLLOW`) | `src/renderer/index.html:5`; `src/main/files/service.ts:55-57`, `:251-263`; `src/main/files/regular.ts:21-22` | P2: the same data-URL route, a new method |
| Every account `configDir` is refused in the Files panel (decision 136); files methods refuse a chat | `src/main/files/service.ts:124-159` | B2: a separate, narrow route by item id; the Files panel stays locked |
| `shell.showItemInFolder`, `dialog.showSaveDialog` (archive export, `ipc/archive.ts:23-30`), `fs.copyFile` with `COPYFILE_EXCL` (`handover/copy.ts:115`) | as named | B3 reuses these |
| A picked file is granted in `pickFiles.ts` (`grant(path)` private, `isGrantedPath`); a Codex image attachment goes in as `localImage` | `src/main/sessions/pickFiles.ts:11-21`; `src/main/sessions/codex/attachments.ts:78-81` | B3.3 grants the picture's path |
| L-7: `result` base64 of about 1.37 M characters, `savedPath` `CODEX_HOME/generated_images/<thread id>/exec-<call id>.png`, a 1.0 MB PNG | `docs/CODEX-FACTS.md:170-173`, `:265-267` | B2 limits |

## Behaviour

### B1. The event (75a, `translate.ts`, `pictures.ts`)

1. `CodexItem` gains `result?: string`, `savedPath?: string`, `revisedPrompt?: string | null`, `status?`.
2. A completed `imageGeneration` item with `status` `completed` and a `savedPath` gives `{ type: 'codex_picture', itemId, bytes,
   width, height, prompt: revisedPrompt ?? null, at }` (P1). `bytes`, `width`, `height` come from the file (B2.2), never from
   `result`; when the file cannot be read, from nothing: the event still comes with `bytes: 0, width: null, height: null`.
3. The runner keeps `itemId -> savedPath` for the session (`pictures.ts`, `PictureIndex`), also for items rebuilt by history. The
   base64 `result` is dropped right after translation; it never enters an event.
4. Without `savedPath`, or `status` other than `completed`: the notice `Codex could not make the picture: <error or status>.`
   (`warning`). The old notice text is removed.

### B2. Reading a picture (75a, `pictures.ts`, `readPicture`)

1. `sessions.picture(id, itemId)` returns `{ dataUrl, bytes, width, height }` or throws `This picture is no longer available.`
2. Checks, in order (P3): the item id is in the session's index; the real path is inside `realpath(<account Codex home>/generated_images)`;
   regular file opened with `O_NOFOLLOW`; size at most 20 MB (20,971,520 bytes); the signature is PNG, JPEG or WebP (sniffed, as
   `attachmentKinds.ts` does); then the data URL. Width and height from the PNG IHDR, the JPEG SOF or the WebP header (no new dependency).
3. Nothing else of the Codex home is read, listed or opened; `refusedRoots()` and the Files panel are unchanged.

### B3. Actions (75a main, 75b window)

1. `sessions.revealPicture(id, itemId)`: the B2 checks, then `shell.showItemInFolder(path)`.
2. `sessions.savePicture(id, itemId)`: the B2 checks, then a save dialog (title `Save picture`, default name
   `codex-picture-<YYYY-MM-DD-HHmmss>.<ext>`, filter for that extension), then `fs.copyFile` to the chosen path (overwrite only after the
   dialog's own replace confirmation). Cancel saves nothing. Returns `{ saved, path }`.
3. `sessions.attachPicture(id, itemId)` (P4): the B2 checks, then the path is granted (a new exported `grantPath` in `pickFiles.ts`)
   and returned as a `PickedFile`, so the window adds it to the draft as an attachment; it goes to Codex as `localImage` (68b).
4. All three refuse a session that is not a Codex session: `This is not a Codex session.`

### B4. The window (75b)

1. `model.ts`: a `codex_picture` event becomes a `ChatItem` `{ kind: 'picture', itemId, bytes, width, height, prompt, at }`.
2. `CodexPicture.tsx`: on first view it asks `sessions.picture` (once; a module-level cache of the last 20 data URLs, P5) and shows the
   image at most 512 px wide (P6), keeping the aspect ratio; while loading a box of the picture's size (or 512x512) with `Loading
   picture...`; on error the line `This picture is no longer available.`
3. Below it: the prompt in a muted line (cut to 300 characters, full text in the title tooltip) and the buttons `Reveal in Finder`,
   `Save as...`, `Use in next message`; size `<width> x <height>, <formatBytes(bytes)>`.
4. A click on the picture opens it full size in an overlay (P7) that closes on Escape, a click outside, or `Close`.
5. A Codex chat shows pictures the same way (decision 641: pictures in a chat).

## Interfaces

```ts
// src/shared/contracts.ts (add-only)
// ChatEvent
  | { type: 'codex_picture'; itemId: string; bytes: number; width: number | null; height: number | null; prompt: string | null; at: IsoDate }
// ClaunesApi.sessions
  picture(id: SessionId, itemId: string): Promise<{ dataUrl: string; bytes: number; width: number | null; height: number | null }>
  revealPicture(id: SessionId, itemId: string): Promise<void>
  savePicture(id: SessionId, itemId: string): Promise<{ saved: boolean; path: string | null }>
  attachPicture(id: SessionId, itemId: string): Promise<PickedFile>
// src/main/sessions/codex/pictures.ts
export const MAX_PICTURE_BYTES = 20_971_520
export interface PictureIndex { add(itemId: string, path: string): void; get(itemId: string): string | undefined }
export function readPicture(path: string, codexHome: string, deps?: { open?: ...; realpath?: ... }): { dataUrl: string; bytes: number; width: number | null; height: number | null }
export function pictureSize(head: Buffer): { width: number; height: number } | null
```

## Decisions

Followed: 79, 133, 136 (unchanged: the Files panel stays locked), 630, 641, 660, 675-703.

| P | Choice | Answer (spec session's recommendation, accepted in advance by waldo 2026-11-16) |
|---|---|---|
| P1 | How a picture travels | A new `codex_picture` ChatEvent with id, size and prompt; the bytes only on request. |
| P2 | Serving the bytes | A data URL per request over IPC (as the Files panel); no custom protocol, no CSP change. |
| P3 | Checks before reading | Inside the account's `generated_images`, regular file, no symlink, at most 20 MB, PNG/JPEG/WebP signature. |
| P4 | Picture input | "Use in next message" grants the file and adds it to the draft; it goes as `localImage`. |
| P5 | Cache | The last 20 data URLs in the window's memory. |
| P6 | Inline size | At most 512 px wide. |
| P7 | Enlarge | A click opens a full-size overlay; Escape or a click outside closes it. |
| P8 | A failed picture | The notice `Codex could not make the picture: <reason>.` |
| P9 | Parts | Two, in order: 75a main, 75b the window. |

## Tests (Red first)

75a:
- `tests/codexTranslate.test.ts`: a completed `imageGeneration` with `savedPath` and `revisedPrompt` gives one `codex_picture` with that prompt and no `result` anywhere in the event; without `savedPath` the B1.4 notice.
- `tests/codexPictureFile.test.ts` (temp dirs): `readPicture` of a 16x16 PNG inside `<home>/generated_images/t/` returns a `data:image/png;base64,` URL, `width` 16; a path outside `generated_images` throws; a symlink inside pointing outside throws; a 21 MB file throws; a `.png` with text content throws.
- `tests/codexPictureFile.test.ts`: `pictureSize` reads PNG, JPEG and WebP headers; garbage gives null.
- `tests/codexPictures.test.ts` (manager harness, fake Codex): after a fake picture turn `sessions.picture(id, itemId)` returns the data URL; an unknown item id throws `This picture is no longer available.`; `attachPicture` returns a granted `PickedFile` that `send` accepts; a Claude session throws `This is not a Codex session.`
- `tests/codexPictures.test.ts`: a reopened session's history (fake `thread/resume` with an `imageGeneration` item) gives the `codex_picture` and `picture()` works.

75b:
- `tests/codexPictureView.test.ts`: `pictureItem(event)` maps the event; the caption cuts at 300 characters; the size line reads `16 x 16, 70 B`; the cache keeps 20 and drops the oldest.
- `tests/codexPictureView.test.ts`: the rendered card (static render) has the three buttons and an `<img>` once the data URL is given.

**Mutation** (75a): in `readPicture`, drop the `generated_images` containment check. The "outside `generated_images` throws" test must fail.

## Smoke

Test copy with a scratch `CLAUNES_HOME`, scratch `HOME`, `CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_CODEX=1`. The dev fake
Codex answers a message containing `make-picture` with an `imageGeneration` item whose `savedPath` is
`<account Codex home>/generated_images/<thread id>/fake-picture.png`; **the fake never writes into the Codex home** (decisions 62, 63, 69;
the slice 68b block). The smoke's own setup step (the test scaffolding, not app code) copies a small PNG to that path in the scratch home
before sending, as Codex itself would; without it the window shows `This picture is no longer available.`, which is also checked.

75a: `make-picture` gives a `codex_picture` event; `sessions.picture` returns a data URL; `savePicture` with a stubbed dialog path writes the copy; `attachPicture` then `send` carries a `localImage`.
75b: the picture shows inline with caption and size; a click opens the overlay; Escape closes it; the three buttons work.

### Manual steps for waldo

In the final 0.8.4 M1: ask a Codex session or chat for a picture; it shows inline; Save as, Reveal in Finder and "Use in next message"
work; quit and reopen shows it again.

## Files

- 75a owns `src/main/sessions/codex/pictures.ts` and its tests; edits `edits.75a`.
- 75b owns `src/renderer/src/chat/codex/{CodexPicture.tsx,pictureView.ts,picture.css}` and its test; edits `edits.75b`.
- Shared one-liners: `src/shared/contracts.ts` (add-only), `docs/slices/STATUS.md`, `README.md` (one line under `## Codex`).

## Done when

Each part: Red, Green, the mutation (75a), smoke, `STATUS.md` `review`, `claunes-reviewer` LAND, landed.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
