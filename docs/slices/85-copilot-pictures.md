---
slice: 85
title: Copilot pictures
parts: 85a, 85b
depends: 74, 80
owns.85a: src/main/sessions/copilot/pictures.ts, tests/copilotPictures.test.ts, tests/copilotPictureStore.test.ts
edits.85a: src/main/sessions/copilot/{translate,runner,history}.ts, src/main/sessions/codex/pictures.ts, src/main/sessions/manager.ts, src/main/ipc/sessions.ts, src/main/platform/paths.ts, src/main/archive/{copilotReplay,export}.ts, src/main/copilot/devFakeCopilot.ts, tests/fakes/fakeCopilotSessions.ts, tests/copilotTranslate.test.ts, tests/codexPictureFile.test.ts, docs/COPILOT-FACTS.md
owns.85b: src/renderer/src/chat/copilot/copilotPicture.ts, tests/copilotPictureView.test.ts
edits.85b: src/renderer/src/chat/{model.ts,codex/CodexPicture.tsx}
---

# Slice 85: Copilot pictures

`now`, released 2026-11-17 under waldo's standing instruction (decisions 918-931; P<n> is decision 917 + n), written 2026-11-17, not approved yet. Depends on: 74 (74b's `history.ts`, attachments and the window of 74c) and 80 (80b's
`copilotReplay.ts`, the `'Copilot'` export and the manager edits of 80b come first; this slice edits the same files after them). Decisions: 62,
63, 79, 133, 136, 630, 641, 706, 761, 779, 784, 786, 790-798 (Codex pictures), 815, 828, 829-832 (Codex export), 848, 851, 854; P1-P14 below.
Owns: see the frontmatter.

The Copilot counterpart of slice 75 (Codex pictures) and of the picture line of slice 79 (Codex export). waldo, 2026-11-17: "Go autonomous until
all is done. Spec and code all, at your best effort and take your recommended options." Every P below is the spec session's recommendation,
accepted under that standing instruction; each is listed for him to overrule later.

Export itself is not in this slice: slice 80 (B5, P10, decision 854) already exports a Copilot session as Markdown with `## Copilot` headings
through the read-only route. What 80 leaves out, and this slice adds, is the picture: 80's replay keeps 74a's notice for `session.binary_asset`
and its `toMarkdown` knows only `codex_picture`.

## Goal

A picture a Copilot session or chat makes appears in the chat like a Codex picture: inline, with its prompt as caption, a click to enlarge,
Reveal in Finder, Save as and "Use in next message". Claunes writes the picture from the inline bytes Copilot sends into its own folder
`<CLAUNES_HOME>/pictures/<account id>/<Copilot session id>/`, never into the Copilot home; a reopened session, the archive window and the
Markdown export (`Picture: <prompt>`) show it too. Image generation is switched on for every Copilot session and chat (the SDK leaves it off
when the config does not ask for it).

Out of scope, by name: pictures in the link view (`sessionLinks/view.ts`, Copilot links are roadmap row 7), a Claunes setting to switch image
generation off, the watermark option, pictures that tools other than image generation return (screenshots of an MCP tool, the `view` tool),
a picture usage figure, and every Claude and Codex path (unchanged).

## Verified against the code (2026-11-17, origin/main 00aff7d)

| Fact | Where | Consequence for this slice |
|---|---|---|
| `session.binary_asset` becomes the notice `Copilot made a picture. Pictures are shown with a later update.` (`IMAGE_NOTICE`), for every asset | `src/main/sessions/copilot/translate.ts:17`, `:71-72`; pinned by `tests/copilotTranslate.test.ts:54` | B1.1 removes it; the test changes |
| The runner's `sessionConfig()` passes `workingDirectory`, `streaming`, `model`, `reasoningEffort` and three handlers; no `imageGeneration` | `src/main/sessions/copilot/runner.ts:302-312` | B4.1 adds it |
| The same config is used for create and resume | `runner.ts:332-334` | B4.1 covers both |
| Every event the runner does not read itself goes through `translateCopilotEvent` | `runner.ts:431-432` | B4.2 puts the picture sink before it |
| `CopilotRunnerDeps` has `host`, `account`, `open`, `folder`, `run`, `now`; the manager builds it in `copilotRunner` | `runner.ts:17-27`; `src/main/sessions/manager.ts:2252-2259` | B4.3 adds `picturesRoot` |
| `codex_picture` is the only picture event: `{ itemId, bytes, width, height, prompt, at }` | `src/shared/contracts.ts:389-390` | P2: a new `copilot_picture` event |
| `sessions.picture`, `revealPicture`, `savePicture`, `attachPicture` are generic IPC methods; the manager's `pictureFile` decides | `contracts.ts:659-665`; `src/main/ipc/sessions.ts:91-105`; `manager.ts:713-757` | B3: a Copilot branch in `pictureFile`, no new IPC method |
| `pictureFile` returns `{ path, home, ext, bytes }`; for a session that is neither Codex nor live it throws `This is not a Codex session.` | `manager.ts:713`, `:729-735` | B3.1 answers a Copilot session before the Codex code |
| `openChecked` requires the real path inside `realpath(<codexHome>/generated_images)`, opens with `O_NOFOLLOW`, caps at 20 MB (`MAX_PICTURE_BYTES`), sniffs PNG/JPEG/WebP | `src/main/sessions/codex/pictures.ts:13-14`, `:134-157` | B3.2: an optional `root` replaces the folder; Codex callers pass none |
| `defaultPictureName` always writes `codex-picture-...`; `savePictureCopy` checks against `deps.codexHome` | `codex/pictures.ts:238-240`, `:246-275` | B3.3: an optional prefix and the `root` |
| `imageMediaType` sniffs PNG, JPEG, GIF, WebP; `pictureSize` reads PNG, JPEG, WebP headers | `src/shared/attachmentKinds.ts:87-93`; `codex/pictures.ts:76` | B2.3 reuses both; GIF is refused as in 75 |
| `grantPath` grants a path for the next message; `inspectPath` makes a `PickedFile` | `src/main/sessions/pickFiles.ts:18-22`; `manager.ts:751-757` | B3.4 reuses them |
| Paths go through `paths.ts`; nothing there yet for pictures; account config dirs are `accounts/<id>/<provider>` | `src/main/platform/paths.ts:12-48` | B2.1: `paths.copilotPictures(accountId)` = `<home>/pictures/<accountId>`, outside `accounts/` |
| The renderer maps `codex_picture` to the `picture` ChatItem and `MessageList` renders it with `CodexPicture`, also in an archive replay (`readOnly`) | `src/renderer/src/chat/model.ts:14`, `:198-200`; `MessageList.tsx:25`, `:80-81` | 85b maps `copilot_picture` to the same item |
| `CodexPicture` alt text is `A picture Codex made` | `src/renderer/src/chat/codex/CodexPicture.tsx:32`, `:133` | B5.2 |
| `toMarkdown` writes `Picture: <prompt>` (whitespace runs to one space) for `codex_picture` only | `src/main/archive/export.ts:56`, `:88-90` | B6.2 adds `copilot_picture` |
| The dev fake Copilot answers trigger words in the prompt (`approve-command`, `write-file`, `ask-question`, `plan-please`, `count-live`) and keeps its events in `<CLAUNES_HOME>/fake-copilot/<account id>.json` | `src/main/copilot/devFakeCopilot.ts:92-97`, `:138-170` | B7: `make-picture`, `echo-attachment` |
| 74b's `historyEvents(events, ctx)` translates through B7 of 74; 80b's `copilotReplay` feeds parsed `events.jsonl` lines to it (not coded yet) | `docs/slices/74-copilot-sessions.md:189-194`, `:301-302`; `docs/slices/80-copilot-archive.md` B3.4 | B4.4, B6.1 add `ctx.pictures` |
| 80a's index skips `session.binary_asset` lines; 80a copies `events.jsonl` byte-exact and refuses any other file directly in a session folder | `docs/slices/80-copilot-archive.md` B1.2, B2.2 | the archive keeps the picture bytes inside `events.jsonl`; P6 |
| An unknown permission kind is denied with `Claunes does not handle <kind> requests yet.` | `src/main/sessions/copilot/approvals.ts:21`, `:113` | M1 step 4 watches for it |

## Verified about Copilot (SDK 1.0.34, runtime 1.0.112)

Read in a `mktemp -d` folder from `npm pack @github/copilot-sdk@1.0.34` and `npm pack @github/copilot-sdk-darwin-arm64@1.0.34` (2026-11-17).

| Fact | Source | Consequence |
|---|---|---|
| `SessionConfig.imageGeneration?: ImageGenerationConfig` ("Image generation opt-in. Re-supply after runtime restart.", experimental) | `dist/types.d.ts:2566-2570` | B4.1 |
| `ImageGenerationConfig { enabled?, watermark?, saveToDisk? }`. `enabled`: "Opt in to image generation through an authorized Copilot image model. False disables it; omission defaults to disabled on create/cold resume ... Not persisted: re-supply after runtime restart. Policy, permissions, offline mode, and tool filters still apply." `saveToDisk`: "Save generated and edited images under the session-state directory's `images` folder ... Defaults to true" | `dist/types.d.ts:766-796` | today's sessions get no pictures at all (P1); `saveToDisk` is left unset (P7; amended by decision 963: Claunes sends `saveToDisk: false`) |
| `COPILOT-FACTS.md` says `imageGeneration` defaults to true: that is the CLI's own config setting (`help config`), not the SDK session option | `docs/COPILOT-FACTS.md:261`, `:321-322` | the SDK text wins for an SDK session; recorded in `COPILOT-FACTS.md` by 85a |
| `session.binary_asset` data: `{ assetId ("sha256:..."), byteLength, data (base64), description?, metadata?, mimeType, type: 'image' \| 'resource' }`; "Canonical bytes for a content-addressed binary asset shared by reference across events"; neither `ephemeral` nor `checkpoint` is set by the schema | `dist/generated/session-events.d.ts:10939-11005`, `:1113-1118` | B2 |
| A binary asset also holds the bytes of the user's own attachments: `AttachmentFile.assetId` and `AttachmentBlob.assetId` are "content-addressed id of the session.binary_asset event holding this attachment's model-facing bytes", "Internal ... Absent externally" | `session-events.d.ts:6283-6320`, `:6715-6744` | B2.2: an asset is not always a generated picture |
| A tool result carries `binaryResultsForLlm?: (PersistedBinaryImage \| OmittedBinaryResult \| BinaryAssetReference)[]` ("base64 inline or size-omitted markers") and `contents?:` blocks, one of which is `{ type: 'image', data (base64), mimeType }` | `session-events.d.ts:1023`, `:9551-9600`, `:9602-9657`, `:9785-9800` | B2.2 (b): inline bytes in the result |
| [strings] `runtime.node` holds `src/runtime/src/tools/image_generation.rs`, a wire declaration `image_generation`, error codes `image_generation_*` ("optionally 1 to 16 input_images"), `imageGenerationEnabled`, `imageGenerationSaveToDisk` and `saved_to: ` | `strings -n 6 prebuilds/darwin-arm64/runtime.node` | [inferred] the tool is named `image_generation` and takes a `prompt`; M1 confirms (P5) |
| [not verified] whether the live event stream carries `session.binary_asset` for a generated picture, or only the tool result's inline bytes; whether Copilot writes a file under `session-state/<id>/images/`; which plans or models may generate; whether image generation asks a permission | no probe ran it; no permission kind for images in the SDK's permission kinds | B2 handles both carriers; M1 answers the rest |

## Behaviour

### B1. Translation (85a, `copilot/translate.ts`)

1. `session.binary_asset` gives `[]` in `translateCopilotEvent`; `IMAGE_NOTICE` and its text are removed. Pictures come only from the sink (B2),
   which the runner (B4.2), the history (B4.4) and the archive replay (B6.1) call before `translateCopilotEvent` for every event.
2. Nothing else in B7 of 74 changes: the `image_generation` call still shows as a tool card with its result text.

### B2. The picture sink (85a, `copilot/pictures.ts`, `createCopilotPictures`)

One sink per session lifetime (a runner, one history read, one archive replay). It sees every event in order, never keeps base64 past the
event it came in, and never puts bytes or base64 into a `ChatEvent`, the log or IPC.

1. State: `imageCall` (the newest `image_generation` call of the current turn: `{ toolCallId, prompt }` or null), `inputs` (asset ids of the
   user's attachments), `seen` (asset ids met so far) and `shown` (picture ids already emitted).
   - `user.message`: `imageCall = null`; every `data.attachments[]` entry with a string `assetId` goes into `inputs` and `seen`.
   - `tool.execution_start` with `toolName === IMAGE_TOOL` (`'image_generation'`, P5): `imageCall = { toolCallId, prompt: arguments.prompt
     when a non-empty string, else null }`.
2. A picture candidate comes from either carrier (P3):
   - (a) `session.binary_asset` with `data.type === 'image'`, a string `data.data`, while `imageCall` is set, and whose `assetId` is in neither
     `inputs` nor `seen`. Any other asset only goes into `seen`. Caption: `imageCall.prompt`, else `data.description` when a non-empty
     string, else null.
   - (b) `tool.execution_complete` whose `toolCallId` is `imageCall.toolCallId` and `success === true`: every entry of `result.contents` and of
     `result.binaryResultsForLlm` with `type === 'image'` and a string `data`. Entries with only an `assetId` or an `omittedReason` give nothing
     (their bytes come through (a)). Caption: `imageCall.prompt`, else the entry's `description`, else null.
3. A candidate's bytes: `data` longer than `MAX_PICTURE_BASE64` (27,962,028 characters) is refused unread; else `Buffer.from(data, 'base64')`;
   then refused when empty or longer than `MAX_PICTURE_BYTES` (20,971,520, imported from `codex/pictures.ts`), or when `imageMediaType` of its
   first bytes is not `image/png`, `image/jpeg` or `image/webp`. The picture id is the lowercase hex SHA-256 of the bytes (`pictureId`). A
   picture id already in `shown` gives nothing (the same picture through both carriers, or twice in one history).
4. Store (P4): `storeCopilotPicture(dir, pictureId, ext, bytes)` writes `<dir>/<pictureId>.<ext>` (`png`, `jpg`, `webp`). `dir` is
   `<picturesRoot>/<copilotSessionId>`; `copilotSessionId` must match 80a's `SESSION_DIR` (`/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/`). The folder
   is made with `mkdirSync(..., { recursive: true, mode: 0o700 })`; its `realpath` must lie inside `realpath(picturesRoot)`. A regular file that
   already has the name is kept as it is (content-addressed). Else the bytes go to `<dir>/.<pictureId>.<ext>.<pid>-<8 random hex>.tmp`
   (`writeFileSync`, flag `wx`, mode `0o600`), then `renameSync` to the final name. A temp file left by a crash stays (no deletes) and is never
   read.
5. Success: `shown` gets the id, `imageCall.prompt` is kept for a second picture of the same call, and the sink returns
   `{ type: 'copilot_picture', pictureId, bytes: <decoded length>, width, height (pictureSize of the bytes, else null), prompt: <caption>, at }`.
6. Refusal: the sink returns one notice `{ type: 'notice', level: 'warning', text: 'Copilot made a picture that cannot be shown: <reason>.', at }`
   with reason `it is larger than 20 MB`, `it is not a PNG, JPEG or WebP picture` (also empty or broken base64) or `it could not be saved`
   (no session id yet, a bad id, a write error). One notice per candidate; a candidate refused once is not tried again through the other carrier
   (its asset id or its tool call is remembered).
7. Log: every `session.binary_asset` and every candidate of (b) logs `log('info', 'copilot', 'picture asset', { type, mimeType, byteLength,
   toolName: <the newest started tool of the turn or null>, shown: boolean, reason?: string })`. Never `data`, `description`, the prompt or a
   path. M1 reads this line.
8. `at`: the event's `timestamp` when it parses as a date (history, replay), else `now()`.

### B3. Reading, revealing, saving, attaching (85a, manager, `codex/pictures.ts`, `ipc/sessions.ts`)

1. `pictureFile(id, itemId)`: first, the summary (live, else `repository.get(id)`); when it is a Copilot summary (`isCopilotSummary`) the
   Copilot route answers and the Codex code below is never reached:
   - `itemId` must match `/^[0-9a-f]{64}$/`, `summary.accountId` must be set, `summary.copilotSessionId` must match `SESSION_DIR`; else
     `This picture is no longer available.` (`NO_PICTURE`).
   - `dir = join(paths.copilotPictures(summary.accountId), summary.copilotSessionId)`; for `ext` in `png`, `jpg`, `webp` the first
     `<dir>/<itemId>.<ext>` that `inspectPicture(path, '', { root: dir })` accepts is returned as `{ path: real, home: dir, ext, bytes, root: dir,
     prefix: 'copilot' }`; none: `NO_PICTURE`.
   - No live runner and no Copilot process is needed (an archive view and a session made before a restart read the same file); the account may be
     gone (the folder is Claunes' own).
   For a Codex or Claude session nothing changes (same checks, same texts, `root` and `prefix` absent).
2. `codex/pictures.ts`: `PictureDeps` gains `root?: string`, "the folder the picture must lie in; default `<codexHome>/generated_images`".
   `openChecked` uses `realpath(deps.root ?? join(codexHome, 'generated_images'))`. Nothing else changes; existing calls pass no `root`.
3. `defaultPictureName(now, ext, prefix: 'codex' | 'copilot' = 'codex')` gives `<prefix>-picture-<YYYY-MM-DD-HHmmss>.<ext>`;
   `savePictureCopy(..., deps)` gains `prefix?: 'codex' | 'copilot'` passed to it. `ipc/sessions.ts` `savePicture` passes
   `picture: root ? { root } : undefined` and `prefix` from `pictureFile`'s result. Dialog title `Save picture`, filters, overwrite confirmation
   and `CLAUNES_FAKE_PICTURE_SAVE` as in 75.
4. `picture` and `attachPicture` keep their code: they call `pictureFile`, so a Copilot picture is read with `readPicture(path, home, { root })`
   (the manager passes `{ root }` when `pictureFile` returned one) and attached with `inspectPath` and `grantPath`. Attached, the file goes to
   Copilot as `{ type: 'file', path }` (74b, P6 of 74, decision 779); the asset Copilot makes of it arrives after `user.message` with no image
   call running and is not shown again (B2.2 a).
5. `revealPicture` shows the file in `<CLAUNES_HOME>/pictures/<account id>/<Copilot session id>/` (`shell.showItemInFolder`, unchanged).

### B4. Sessions, chats, reopen (85a, `runner.ts`, `history.ts`, manager)

1. `sessionConfig()` adds `imageGeneration: { enabled: true }` (P1) for sessions and chats (decision 641 for Codex chats: pictures in a chat);
   `watermark` and `saveToDisk` are not set (P7; amended by decision 963: Claunes sends `saveToDisk: false`). It is passed on create and on every resume (the SDK does not persist it).
2. The runner holds one sink, made on first use with `dir: () => <deps.picturesRoot>/<host.summary().copilotSessionId>` (null while there is no
   session id). In `onEvent` every event goes to `sink.observe(event, at)` first; its events are emitted with `emit`, then the `switch` runs as
   today.
3. `CopilotRunnerDeps.picturesRoot: string`; the manager passes `paths.copilotPictures(account.id)`.
4. 74b's `historyEvents(events, ctx)`: `ctx.pictures?: CopilotPictureSink`; when given, every event goes to `ctx.pictures.observe` before its
   translation, and the picture and notice events keep their place in the order. The runner's `openHistory` passes a new sink for the history
   (same `dir`). The 300-event cap of 74b counts chat events as today.

### B5. The window (85b)

1. `model.ts`: the `picture` ChatItem gains `maker?: 'Copilot'` (optional; Codex items have none). A `copilot_picture` event becomes
   `copilotPictureItem(event)` = `{ kind: 'picture', itemId: event.pictureId, bytes, width, height, prompt, at, maker: 'Copilot' }`
   (`src/renderer/src/chat/copilot/copilotPicture.ts`).
2. `CodexPicture.tsx`: the alt text is `item.prompt ?? \`A picture ${item.maker ?? 'Codex'} made\``, in both places. Nothing else changes: same
   512 px, caption, size line, overlay, buttons `Reveal in Finder`, `Save as...`, `Use in next message` (not in a replay), the 20-entry cache
   (its key holds the session id and the item id, so ids of both providers never collide).

### B6. Archive replay and export (85a, `archive/copilotReplay.ts`, `archive/export.ts`)

1. 80b's `copilotReplay` passes `pictures: createCopilotPictures({ dir: () => <paths.copilotPictures(summary.accountId)>/<copilotSessionId>,
   now })` to `historyEvents` (P6). So the archive window shows the pictures of `events.jsonl` (the account's own, else the archive copy) and a
   picture missing from the folder (a session made outside Claunes, or before this slice) is written there once (P8). Nothing is written into
   the Copilot home or the archive; no runtime starts (decision 848 holds).
2. `toMarkdown`: `copilot_picture` gives the line `Picture: <prompt>` (whitespace runs to one space, trimmed) under the agent heading
   (`## Copilot`), `Picture` without a prompt; no bytes, no path (P9, as decision 831).
3. The export reads through the same route (80b, `EXPORT_REPLAY_LIMITS`), so B6.1 also runs for an export: Save as Markdown may write a picture
   into the picture folder. That is the only effect of an export besides the Markdown file.

### B7. The dev fake (85a, `devFakeCopilot.ts`)

1. `make-picture` in a prompt: `tool.execution_start { toolCallId: 'fake-picture', toolName: 'image_generation', arguments: { prompt: 'A small
   red square' } }`; when the session config has `imageGeneration.enabled === true`: `session.binary_asset { assetId: 'sha256:<hex of the
   bytes>', byteLength, data: FAKE_PICTURE_PNG_BASE64, mimeType: 'image/png', type: 'image' }`, then `tool.execution_complete { toolCallId:
   'fake-picture', success: true, result: { content: 'Generated 1 image.', contents: [{ type: 'image', data: FAKE_PICTURE_PNG_BASE64, mimeType:
   'image/png' }] } }`; otherwise `tool.execution_complete { toolCallId: 'fake-picture', success: false, error: { message: 'Image generation is
   not enabled for this session.' } }`. Then the usual reply.
2. `echo-attachment` in a prompt: right after `user.message`, before any tool, `session.binary_asset` of the same PNG with `assetId:
   'sha256:echo'`, `type: 'image'` (stands in for the asset Copilot makes of an attached picture).
3. `FAKE_PICTURE_PNG_BASE64`: a constant, the base64 of a valid 16 x 16 PNG (exported for the tests). The fake writes no picture file anywhere;
   its events are kept in its memory file as today.

## Interfaces

```ts
// src/shared/contracts.ts (add-only), ChatEvent:
  /** Slice 85 (add-only): Copilot only. A picture Copilot made: its id (SHA-256 hex of the bytes), size and prompt. The bytes come on request (`sessions.picture`), never in the log. */
  | { type: 'copilot_picture'; pictureId: string; bytes: number; width: number | null; height: number | null; prompt: string | null; at: IsoDate }

// src/main/platform/paths.ts
  /** Slice 85: the pictures of an account's Copilot sessions, written by Claunes from the bytes Copilot sends. Not a config dir, not archived. */
  copilotPictures: (accountId: string, env?: NodeJS.ProcessEnv) => join(claunesHome(env), 'pictures', accountId),

// src/main/sessions/copilot/pictures.ts
export const IMAGE_TOOL = 'image_generation'
export const MAX_PICTURE_BASE64 = 27_962_028
export const PICTURE_ID = /^[0-9a-f]{64}$/
export const unshownText = (reason: string): string => `Copilot made a picture that cannot be shown: ${reason}.`
export interface CopilotPictureSink { observe(event: CopilotEvent, at: string): ChatEvent[] }
export function createCopilotPictures(deps: { dir: () => string | null; root: string; now?: () => Date; write?: typeof storeCopilotPicture }): CopilotPictureSink
export function storeCopilotPicture(root: string, dir: string, pictureId: string, ext: 'png' | 'jpg' | 'webp', bytes: Buffer): string // the final path; throws on failure
export function copilotPictureDir(root: string, copilotSessionId: string | null | undefined): string | null // null unless SESSION_DIR matches

// src/main/sessions/copilot/runner.ts
export interface CopilotRunnerDeps { /* ... */ picturesRoot: string }

// src/main/sessions/copilot/history.ts (74b)
export function historyEvents(events: CopilotEvent[], ctx: { model: string | null; now?: () => Date; maxEvents?: number; pictures?: CopilotPictureSink }): ChatEvent[]

// src/main/sessions/codex/pictures.ts
export interface PictureDeps { open?; realpath?; idOf?; /** Slice 85: the folder the picture must lie in; default `<codexHome>/generated_images`. */ root?: string }
export function defaultPictureName(now: Date, ext: string, prefix?: 'codex' | 'copilot'): string
// savePictureCopy deps gain: prefix?: 'codex' | 'copilot'

// src/main/sessions/manager.ts
async pictureFile(id: SessionId, itemId: string, options?: { archive?: boolean }): Promise<{ path: string; home: string; ext: PictureInfo['ext']; bytes: number; root?: string; prefix?: 'copilot' }>

// src/renderer/src/chat/model.ts, ChatItem (optional field added)
  | { kind: 'picture'; itemId: string; bytes: number; width: number | null; height: number | null; prompt: string | null; at: string; maker?: 'Copilot' }

// src/renderer/src/chat/copilot/copilotPicture.ts
export function copilotPictureItem(event: Extract<ChatEvent, { type: 'copilot_picture' }>): PictureItem
```

## Decisions

Followed: 62, 63 (nothing written into a Copilot home), 79, 133 (nothing into a project), 136 (the Files panel stays locked; this is the
narrow route by picture id), 630 and 790-798 (the Codex pictures: same UI, same 20 MB cap, same checks on read), 641 (pictures in a chat),
779 (attachments by path), 786 (history on reopen), 828 (no symlinks), 831 (`Picture: <prompt>`), 848, 851, 854 (80's read-only route and
export).

| P | Choice | Answer |
|---|---|---|
| P1 | Image generation on or off | On for every Copilot session and chat: `imageGeneration: { enabled: true }` on create and resume. The SDK default is off; Copilot's policy, plan and model still decide. No Claunes setting to switch it off. |
| P2 | How a picture travels | A new `copilot_picture` ChatEvent with id, size and prompt; the bytes only on request through the existing `sessions.picture`. Codex's event stays as it is. |
| P3 | Which asset is a picture | Only the output of the image generation tool: a binary asset while an `image_generation` call runs in the turn and not one of the user's attachments, or inline image bytes in that call's result; duplicates by SHA-256 shown once. Other tools' images and the user's own attachments are not shown. |
| P4 | Where Claunes keeps a picture | `<CLAUNES_HOME>/pictures/<account id>/<Copilot session id>/<sha256>.<ext>`, written by Claunes (0700 folder, 0600 file, temp then rename), never in the Copilot home. No decision forbids it: decisions 62 and 63 cover config dirs and account dirs, and `pictures/` is neither. |
| P5 | The tool name | `image_generation`, from the runtime's strings, marked [inferred]; the log line of B2.7 lets M1 confirm it. |
| P6 | The archive | No separate archive copy: `events.jsonl`, copied byte-exact by 80a, holds the bytes; a replay rebuilds a missing picture file from it. |
| P7 | `saveToDisk` and `watermark` | Not set: Copilot's own defaults (its own file under `session-state/<id>/images/`, which 80a does not copy; the user's watermark preference). Amended by decision 963: Claunes sends `saveToDisk: false`. |
| P8 | Writing during an archive replay | Allowed into Claunes' picture folder only, so a session made outside Claunes shows its pictures. Narrows spec 80's "nothing is written" (B3.2 of 80) for that one folder. |
| P9 | Pictures in an export | A line `Picture: <prompt>` (or `Picture`), no bytes, no path, as decision 831. |
| P10 | A picture that cannot be shown | One warning notice `Copilot made a picture that cannot be shown: <reason>.` with the three reasons of B2.6. A failed image generation call shows only as its tool card (no extra notice). |
| P11 | Size cap | 20 MB decoded (`MAX_PICTURE_BYTES`, decision 792), 27,962,028 base64 characters before decoding; PNG, JPEG and WebP only. |
| P12 | Save as name | `copilot-picture-<YYYY-MM-DD-HHmmss>.<ext>`. |
| P13 | Parts | Two, in order: 85a main (sink, store, runner, history, manager, replay, export, fake), 85b the window. After 80, because 85a edits 80b's files. |
| P14 | Every literal text and limit of B1-B7 | As written. |

## Tests (Red first)

85a:
- `tests/copilotPictures.test.ts`: a sink over `user.message`, `tool.execution_start` (`image_generation`, prompt `p1`), `session.binary_asset` (image, the fake PNG) gives one `copilot_picture` with prompt `p1`, `width` 16, `bytes` the PNG length, and `JSON.stringify` of every returned event has no base64 of the PNG.
- `tests/copilotPictures.test.ts`: the same asset followed by the call's `tool.execution_complete` with the same bytes in `result.contents` gives one picture in total.
- `tests/copilotPictures.test.ts`: no `binary_asset`, only the `tool.execution_complete` with an image in `binaryResultsForLlm` gives the picture (carrier b).
- `tests/copilotPictures.test.ts`: an image asset after `user.message` with no tool started gives `[]`; an asset whose id is in the user message's `attachments[].assetId` gives `[]` even while an image call runs; a `type: 'resource'` asset gives `[]`; an asset during a `bash` call gives `[]`.
- `tests/copilotPictures.test.ts`: base64 of 27,962,029 characters gives the notice `Copilot made a picture that cannot be shown: it is larger than 20 MB.` without decoding (a `write` spy is not called); a GIF gives `... it is not a PNG, JPEG or WebP picture.`; `dir()` null gives `... it could not be saved.`
- `tests/copilotPictures.test.ts`: the log spy gets `picture asset` with `type`, `mimeType`, `byteLength`, `toolName`, `shown` and none of `data`, `description`, the prompt.
- `tests/copilotPictureStore.test.ts` (temp dir): `storeCopilotPicture` writes `<dir>/<id>.png` with mode 0600 in a 0700 folder; a second call with the same id keeps the file (same inode); a `dir` that is a symlink to outside the root throws; a session id `../x` gives `copilotPictureDir` null.
- `tests/copilotPictureStore.test.ts`: `inspectPicture(path, '', { root })` accepts a PNG inside `root` and throws for one outside; Codex `inspectPicture` without `root` still refuses a file outside `generated_images` (the existing tests of `tests/codexPictureFile.test.ts` stay green; one new case pins the default).
- `tests/copilotPictures.test.ts` (manager harness, fake Copilot): after `make-picture` the session log has one `copilot_picture`; `sessions.picture(id, pictureId)` returns a `data:image/png;base64,` URL; `pictureFile` returns `prefix: 'copilot'` and a path under `<CLAUNES_HOME>/pictures/<account id>/`; `attachPicture` returns a granted `PickedFile` that `send` accepts; an id `zz` throws `This picture is no longer available.`; a Claude session still throws `This is not a Codex session.`
- `tests/copilotPictures.test.ts`: the fake's recorded create config has `imageGeneration: { enabled: true }`, and so has the resume config after a restart; a fake session created directly with a config without `imageGeneration` answers `make-picture` with the failed tool result `Image generation is not enabled for this session.` and no picture.
- `tests/copilotPictures.test.ts`: `echo-attachment` gives no `copilot_picture`; a reopened session (fake history with the `make-picture` events) gives the picture again and `picture()` works after the folder file is deleted from the temp dir and rebuilt by the history.
- `tests/copilotPictures.test.ts`: the scratch Copilot home's file list and mtimes are the same before and after a `make-picture` turn.
- `tests/copilotTranslate.test.ts`: `session.binary_asset` now gives `[]` (replaces line 54).
- `tests/copilotArchiveReplay.test.ts` is 80b's; this slice adds to `tests/copilotPictures.test.ts`: `copilotReplay` of an archive-copy `events.jsonl` holding a `make-picture` turn gives a `copilot_picture` and writes the file into the temp picture folder; the archive and the account home snapshots are unchanged.
- `tests/copilotPictures.test.ts`: `toMarkdown` of a Copilot export with a `copilot_picture` (prompt `a  red\nsquare`) has `## Copilot` then `Picture: a red square`; without a prompt `Picture`; no `base64` and no `/pictures/` in the text.

85b:
- `tests/copilotPictureView.test.ts`: `copilotPictureItem` maps the event (`itemId` = `pictureId`, `maker: 'Copilot'`); `reduceEvents([<copilot_picture>]).items` has one `picture` item.
- `tests/copilotPictureView.test.ts`: the static render of `CodexPicture` with a Copilot item and a data URL has alt `A picture Copilot made` when there is no prompt, the three buttons, and `A picture Codex made` for an item without `maker`.

**Mutation** (85a): in `createCopilotPictures`, drop the `inputs`/`seen` check of B2.2 (a). The test "an asset whose id is in the user message's
`attachments[].assetId` gives `[]`" must fail.

## Smoke

Test copy only (`scripts/smoke.sh`): scratch `CLAUNES_HOME` and `--user-data-dir`, scratch `HOME`, `CLAUNES_TEST_COPY=1`,
`CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_LOGIN=1 CLAUNES_FAKE_COPILOT=1`, a Copilot account `Test-Copilot` and a profile `Test-Copilot-Profile`, all set on
the launch command itself. Restart with `SMOKE_RESTART=<pid>`. The window is driven with `scripts/eval-window.mjs`.

85a:
1. New session on `Test-Copilot-Profile`, send `make-picture`: the log has one `copilot_picture` with prompt `A small red square`;
   `<CLAUNES_HOME>/pictures/<account id>/<fake session id>/<64 hex>.png` exists (0600); `find <CLAUNES_HOME>/accounts/<account id>/copilot -newer
   <marker>` lists nothing written by Claunes.
2. `sessions.picture` returns a data URL; `savePicture` with `CLAUNES_FAKE_PICTURE_SAVE=<scratch>/out.png` writes a 16 x 16 PNG;
   `attachPicture` then `send` with `hello echo-attachment` shows no second picture.
3. A chat on `Test-Copilot` with `make-picture` shows a picture too.
4. Restart (`SMOKE_RESTART`), open the session: the picture is back. Archive: open the session, the picture shows; Export (`archive.exportMarkdown`
   through the bridge) has `## Copilot` and `Picture: A small red square`.

85b:
5. The picture shows inline with caption, size `16 x 16, <n> B`, the three buttons; a click opens the overlay, Escape closes it; in the archive view
   there is no `Use in next message`.

### Manual steps for waldo

M1 (after 85b lands, in a build from `scripts/build-app-copy.sh`, his own Copilot account):
1. In a Copilot session ask: `Make a picture of a red bicycle on a white background.` A picture appears inline with its prompt, or a tool card
   with an error. If an error says the plan or policy does not allow image generation, note its text: then his plan does not offer it, and the
   rest of M1 is skipped (the slice stays correct; the notice of B2.6 must not appear).
2. Reveal in Finder opens `~/.claunes/pictures/<account id>/<session id>/`; Save as writes `copilot-picture-<time>.png`; Use in next message, then
   `What color is the bicycle?` gets an answer about the picture and no second picture card.
3. Quit and reopen the app: the picture is back in the session; the archive shows it; Export has `Picture: ...`.
4. Note any notice `Claunes does not handle <kind> requests yet.` during step 1 (a permission kind for image generation) and, from
   `~/.claunes/logs`, the `picture asset` lines (tool name, type, mime type). Whether `session-state/<id>/images/` exists in the account's
   Copilot home is noted by listing it in Finder (read only). These go into `COPILOT-FACTS.md` and confirm or correct P5.
5. The same in a Copilot chat.

## Files

- 85a owns `src/main/sessions/copilot/pictures.ts`, `tests/copilotPictures.test.ts`, `tests/copilotPictureStore.test.ts`; edits:
  `copilot/translate.ts` (B1), `copilot/runner.ts` (B4.1-B4.3), `copilot/history.ts` (B4.4, 74b's file), `codex/pictures.ts` (B3.2, B3.3, two
  optional options), `manager.ts` (B3.1, B3.4, `picturesRoot`), `ipc/sessions.ts` (B3.3), `platform/paths.ts` (one entry),
  `archive/copilotReplay.ts` (B6.1, 80b's file), `archive/export.ts` (B6.2), `copilot/devFakeCopilot.ts` (B7), `tests/fakes/fakeCopilotSessions.ts`
  (record the create and resume config), `tests/copilotTranslate.test.ts` (line 54), `tests/codexPictureFile.test.ts` (one case),
  `docs/COPILOT-FACTS.md` (the `ImageGenerationConfig` facts above, marked [npm], and the [inferred] tool name).
- 85b owns `src/renderer/src/chat/copilot/copilotPicture.ts`, `tests/copilotPictureView.test.ts`; edits `chat/model.ts` (the optional `maker`, one
  case) and `chat/codex/CodexPicture.tsx` (the alt text).
- Shared one-liners: `src/shared/contracts.ts` (add-only, one ChatEvent member), `docs/slices/STATUS.md`, `README.md` (one line under the Copilot
  section).

## Done when

Each part: Red, Green, the mutation (85a), smoke, `STATUS.md` `review`, `claunes-reviewer` LAND, landed. M1 by waldo after 85b.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
  (The unverified Copilot facts are handled both ways in B2 and confirmed by M1; nothing in the code depends on which carrier arrives.)
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
