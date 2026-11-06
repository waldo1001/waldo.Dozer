---
slice: 33
title: Usage section in the right panel
parts: 33
depends: 24b, 27
owns.33: src/renderer/src/usage/**, tests/usageModel.test.ts, tests/usageSectionView.test.ts, tests/usageFold.test.ts
edits.33: src/renderer/src/chat/UsageBandView.tsx, src/renderer/src/chat/usageBand.ts, src/renderer/src/chat/useAccountUsage.ts, tests/usageBand.test.ts, src/renderer/src/chat/ChatPane.tsx, src/renderer/src/chat/chat.css, src/renderer/src/overview/SessionView.tsx, src/renderer/src/panel/RightPanel.tsx, src/renderer/src/shell/SettingsScreen.tsx, README.md, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 33: Usage section in the right panel

`now`, released by waldo 2026-11-06. One slice, one Sonnet session, renderer only. Depends on: 24b (panel frame), 27 (usage meter). Decisions: 5, 43, 86, 100, 104 (its placement is superseded by 156), 106, 133-155 (slice 17), and 156-170 (P1-P15 below, in order). Owns: `src/renderer/src/usage/**`, `tests/{usageModel,usageSectionView,usageFold}.test.ts`.

## Goal

The block-character band above the message box is gone. A designed usage block at the bottom of the right panel shows the plan limits of the session's account, on every tab: rounded bars, plain labels, the time to reset, and colour only when a limit is high. With the panel out of sight, a small dot on the header's Panel button warns from 70 %.

Out of scope, by name: anything in the main process (`src/main/usage/**` is not touched, so the call frequency, the triggers and the adapter stay as decided in 104 and 106); a pace marker (P10); a "last updated" text (P11); a refresh button; new windows (`seven_day_opus`, `seven_day_sonnet`, `extra_usage` stay out, decision 106 P3); usage on Done sessions, history or archive replays (no panel there, decision 100, slice 17 P19); changing slice 22's banner.

## Verified against the code (2026-11-06, commit `1a72d69`)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The band is rendered only in `ChatPane`, inside `.chat-column` before `<Composer>` | `src/renderer/src/chat/ChatPane.tsx:7,23,42,74` | Remove those four lines; the `usage` prop goes |
| References to the band exist only in `chat/usageBand.ts`, `chat/UsageBandView.tsx`, `chat/ChatPane.tsx`, `chat/chat.css`, `overview/SessionView.tsx`, `tests/usageBand.test.ts` | `grep -rln "UsageBand\|usageBand\|usage-band\|bandText\|bandItems" src tests scripts` | Those are all the code edits; docs of slice 27 stay as history |
| The band's CSS is one block from the comment `/* Slice 27: usage band above the composer. */` to the end of `.usage-bar.tone-failed` | `src/renderer/src/chat/chat.css:718-742` | Delete that block. Scoped under `.chat`, so it cannot reach the panel anyway |
| `useAccountUsage` is independent of the band; it subscribes to `usage:changed` and asks `api.usage.get` | `src/renderer/src/chat/useAccountUsage.ts:9-35` | Reused unchanged except its comment `No figures: no band.` |
| `visibleUsage` hides figures unless `usage.sessionIds` holds this session | `src/renderer/src/chat/usageBand.ts:56-59`, used at `overview/SessionView.tsx:49` | P5 drops the filter; `AccountUsage.sessionIds` stays in the contract, unused by the renderer |
| Main keeps figures per account while any run of the account lives, and answers `null` when off, unavailable or failed, and then emits `usage: null` | `src/main/usage/meter.ts:78-82,111-113,120-121,217` | "No figures" is `usage === null` or no windows, whatever the reason; main does not say why, so P6 hides the block |
| `UsageMeter` emits only when the windows differ, so the renderer's `fetchedAt` can be older than the last call | `src/main/usage/meter.ts:207` | One reason P11 shows no age |
| Window keys and labels from main: `five_hour`/`5h`, `seven_day`/`7d`, `model:<name>`/`<name>`, in that order | `docs/slices/27-usage-meter.md` B2.2; `src/main/usage/adapter.ts` | The renderer maps by `key` (P9); main's labels stay |
| `percent` is not clamped; `resetsAt` may be null | `src/shared/contracts.ts` `UsageWindow`; slice 27 B2.2 | The fill clamps; text shows the rounded real value |
| The Panel button and the panel exist only with `hasTerminal` (Claunes session, not Done) | `overview/SessionView.tsx:43,158-162,199-210` | The block and the dot follow that gate by construction |
| `panel.visible` is false when closed or when the narrow rule hides the panel | `panel/RightPanel.tsx:80`, `panel/panelState.ts:41-43` | Input of the dot rule (P12) |
| `.panel` is a flex column; `.panel-body` is `flex: 1; min-height: 0` | `panel/panel.css:1-9,41-44` | A `flex: none` block after `.panel-body` takes its height from the body |
| The terminal refits through a `ResizeObserver` on its host | `terminal/TerminalView.tsx:139-146` | The block appearing, folding or hiding refits the terminal with no new code |
| 17b replaces `RightPanel`'s `children` with `overview`, `files`, `terminal`, and changes `parsePanelState` and `mergeBroadcast` in `panelState.ts` | `docs/slices/17-right-panel.md` Panel rules 1-3 | This slice adds one prop to `RightPanel` that works with either body and does not touch `panelState.ts`, so the fold has its own storage key (P7). `slice-queue next` keeps 33 and 17b apart through `panel/**` |
| Slice 32 also edits `ChatPane.tsx` and `SessionView.tsx` | `docs/slices/32-composer-drafts.md` frontmatter | One concern each; the queue keeps them apart |
| Tokens exist in both themes: `--ok`, `--warn`, `--failed`, `--muted`, `--text`, `--line`, `--bg` | `src/renderer/src/styles.css:1-28` | The CSS uses them only, so dark mode follows |
| `.ov-button` is the header button class | `overview/overview.css:218`; `overview/SessionView.tsx:159` | The dot sits inside that button |
| `sessions.start` without `firstMessage` creates an empty session | `src/shared/contracts.ts:267-272` | Smoke step for P5 |
| Dev fake: 5h 24 %, 7d 60 %, Fable 0 %, and 5h 100 % after a message containing `usage limit` | `src/main/sessions/devFakeSdk.ts:14`; slice 27 B8.3 | Smoke needs no fake change; amber is covered by unit tests |
| Tests run in `environment: 'node'` with `renderToStaticMarkup`; effects do not run | `vitest.config.mts:12`, `tests/chatRunButton.test.ts:2` | Pure model plus a pure `UsageSectionView` |

No SDK, CLI or Electron behaviour is used beyond what slice 27 recorded.

## Behaviour

### B1. Remove the band

1. Delete `src/renderer/src/chat/UsageBandView.tsx`, `src/renderer/src/chat/usageBand.ts`, `tests/usageBand.test.ts`. This is source code in git, not user data; use `git rm`.
2. `ChatPane.tsx`: remove the `UsageBand` import, the `usage` prop in its props and destructuring, the JSX line, and `AccountUsage` from its type import.
3. `chat.css`: remove the block of the verification table.
4. `useAccountUsage.ts`: only the comment becomes `// No figures: nothing to show.`

### B2. Model (`src/renderer/src/usage/usageModel.ts`, pure)

All thresholds use the **rounded** percent, the number the user reads, so 89.6 shows `90%` in red with its word.

1. `displayPercent(p)` = `Math.round(p)`.
2. `usageTone(p)`: `displayPercent(p) >= 90` → `'failed'`; `>= 70` → `'warn'`; else `'calm'`.
3. `statusWord(p)`: `displayPercent(p) >= 100` → `'Limit reached'`; `>= 90` → `'Almost out'`; else `null`.
4. `usageLabel(window)`: key `five_hour` → `5-hour`; key `seven_day` → `Weekly`; otherwise `window.label` as sent.
5. `resetText(resetsAt, nowMs)`: `null` → `null`. `Date.parse(resetsAt) <= nowMs` → `Resetting…` (with the ellipsis character). Otherwise `m = Math.ceil((Date.parse(resetsAt) - nowMs) / 60000)`; `m >= 1440` → `Resets in ${floor(m/1440)}d ${floor((m%1440)/60)}h`; `m >= 60` → `Resets in ${floor(m/60)}h ${m%60}m`; else `Resets in ${m}m`.
6. `resetTitle(resetsAt, locale?, timeZone?)`: `null` → `undefined`; otherwise `new Date(resetsAt).toLocaleString(locale, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone })`.
7. `usageRows(usage, nowMs)`: one row per window in the given order: `{ key, label: usageLabel(w), valueText, fill, resetText, resetTitle, tone, }`. `valueText` = `${displayPercent}%`, prefixed `${word} · ` when `statusWord` is not null (`Almost out · 93%`). `fill` = the percent clamped to 0..100.
8. `highestWindow(usage)`: the window with the highest `displayPercent`, the first on a tie; `null` with no windows.
9. `figures(usage)`: `null` when `usage` is null or has no windows; else `usage`. Replaces `visibleUsage` (P5).
10. `panelDot(usage, panelVisible, nowMs)`: `null` when `panelVisible`, when `figures(usage)` is null, or when the highest window's tone is `calm`. Otherwise `{ tone, title }` with `title` = `${label} ${percent}%` plus `, ${resetText lower-cased}` when `resetText` is not null. Example: `Fable 78%, resets in 1d 14h`.

### B3. Fold state (`src/renderer/src/usage/usageFold.ts`)

1. localStorage key `claunes.usageSection`, value `{"folded":true}`. Default not folded. `parseUsageFold(raw)`: null, bad JSON, a non-object or a non-boolean `folded` → `false`.
2. `useUsageFold(): [boolean, (folded: boolean) => void]`: starts from storage, setting it saves and dispatches `window` event `claunes:usage-fold`, every mounted hook follows, so both panes fold together. Storage errors are swallowed (`panelState.ts:64-77` pattern). `window` undefined → `false`, no listener.

### B4. The block (`src/renderer/src/usage/UsageSection.tsx`, `usage.css`)

`UsageSection({ usage, accountLabel })`: renders nothing when `figures(usage)` is null. Otherwise it keeps `now` in state (`setInterval` every `USAGE_TICK_MS = 30_000`, cleared on unmount, no IPC on a tick), reads `useUsageFold()` and renders `UsageSectionView`.

`UsageSectionView({ usage, accountLabel, folded, onToggle, nowMs })`, pure:

```tsx
<section className="usage-section" aria-label="Usage limits">
  <button className="usage-head" aria-expanded={!folded} onClick={() => onToggle(!folded)}>
    <span className="usage-caret" aria-hidden>{folded ? '▸' : '▾'}</span>
    <span className="usage-title">Usage</span>
    {folded
      ? <span className="usage-summary">{tone !== 'calm' && <span className={`usage-dot tone-${tone}`} aria-hidden />}{label} {percent}%</span>
      : <span className="usage-account" title={accountLabel}>{accountLabel}</span>}
  </button>
  {!folded && (
    <div className="usage-rows">
      {/* per row */}
      <div className={`usage-row tone-${row.tone}`} key={row.key}>
        <div className="usage-row-top"><span className="usage-row-label">{row.label}</span><span className="usage-row-value">{row.valueText}</span></div>
        <div className="usage-track" role="meter" aria-label={row.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.fill}>
          <div className="usage-fill" style={{ width: `${row.fill}%` }} />
        </div>
        {row.resetText && <div className="usage-reset" title={row.resetTitle}>{row.resetText}</div>}
      </div>
    </div>
  )}
</section>
```

In the folded summary, `label`, `percent` and `tone` are those of `highestWindow`: no status word, no reset.

`usage.css`, exactly:

```css
.usage-section { flex: none; padding: 8px 12px 10px; border-top: 1px solid var(--line); background: var(--bg); font-size: 12px; }
.usage-head { display: flex; align-items: center; gap: 6px; width: 100%; padding: 2px 0; border: 0; background: none; color: var(--text); font-size: 12px; font-weight: 600; text-align: left; cursor: pointer; }
.usage-caret { flex: none; width: 10px; color: var(--muted); font-weight: 400; }
.usage-title { flex: none; }
.usage-account { margin-left: auto; min-width: 0; overflow: hidden; color: var(--muted); font-weight: 400; text-overflow: ellipsis; white-space: nowrap; }
.usage-summary { display: inline-flex; align-items: center; margin-left: auto; color: var(--text); font-weight: 400; font-variant-numeric: tabular-nums; white-space: nowrap; }
.usage-rows { display: flex; flex-direction: column; gap: 10px; margin-top: 8px; }
.usage-row { --usage-fill: var(--muted); }
.usage-row.tone-warn { --usage-fill: var(--warn); }
.usage-row.tone-failed { --usage-fill: var(--failed); }
.usage-row-top { display: flex; justify-content: space-between; gap: 8px; line-height: 16px; color: var(--text); }
.usage-row-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.usage-row-value { flex: none; font-variant-numeric: tabular-nums; }
.usage-track { height: 6px; margin: 3px 0; overflow: hidden; border-radius: 3px; background: color-mix(in srgb, var(--usage-fill) 18%, transparent); }
.usage-fill { height: 100%; border-radius: 3px; background: var(--usage-fill); transition: width 300ms ease; }
.usage-reset { color: var(--muted); font-size: 11px; line-height: 14px; }
.usage-dot { display: inline-block; flex: none; width: 7px; height: 7px; margin-right: 5px; border-radius: 50%; }
.usage-dot.tone-warn { background: var(--warn); }
.usage-dot.tone-failed { background: var(--failed); }
```

Text stays in text colours; only the bar and the dot carry the tone.

### B5. Into the panel (`panel/RightPanel.tsx`, `overview/SessionView.tsx`)

1. `RightPanelProps` gains `usage?: React.ReactNode`; `{usage}` renders directly after the `.panel-body` element, as a direct child of `<aside className="panel">`. Nothing else in that file changes.
2. `SessionView`: `const usage = figures(useAccountUsage(summary.accountId ?? null))`, and `<RightPanel controller={panel} usage={<UsageSection usage={usage} accountLabel={account?.label ?? 'Unknown account'} />}>`. The `usage=` prop on `ChatPane` and the `visibleUsage` import go.

### B6. The dot (`src/renderer/src/usage/UsagePanelButton.tsx`, `SessionView.tsx`)

1. `UsagePanelButton({ usage, pressed, panelVisible, onToggle })` replaces the `hasTerminal` Panel button in `SessionView` (lines 158-162). It keeps its own `now` tick (`USAGE_TICK_MS`), so `SessionView` and the chat do not re-render on a tick.
2. It renders `<button className="ov-button" aria-pressed={pressed} title={…} aria-label={…} onClick={onToggle}>`, with `<span className={`usage-dot tone-${dot.tone}`} aria-hidden />` before the text `Panel` when `panelDot(usage, panelVisible, now)` is not null.
3. With a dot: `title` = `${dot.title}. Show or hide the panel (⌘\)`, `aria-label` = `Panel, ${dot.title}`. Without: `title` = `Show or hide the panel (⌘\)` as today, no `aria-label`.
4. `pressed` = `panel.state.open`, `panelVisible` = `panel.visible`, `onToggle` = `panel.toggle`. A folded block counts as visible (P12). It imports `usage.css`.

### B7. Settings and README

1. `SettingsScreen.tsx:45`: the text becomes `Shows the 5-hour, weekly and per-model limits of the session's account in the right panel. Off: no usage section and no usage requests.` Heading `Usage meter`, the checkbox text `Show the usage meter` and the key `usageMeter` stay.
2. `README.md:112-115` becomes: `The right panel ends in a usage section with the plan limits of the session's account (5-hour, weekly, per model, with the time to reset), foldable with a click on its heading; with the panel out of sight, a dot on the Panel button warns from 70 %. Settings → Usage meter turns it off. (Slices 27 and 33, decisions 104 and 106 and the decisions of slice 33: built from the SDK's experimental usage call, at most one call per account per minute, hidden for API-key accounts and when no process of the account runs. Try it with the fake SDK: `CLAUNES_FAKE_SDK=1` shows 5-hour 24 %, Weekly 60 %, Fable 0 %, and `please hit the usage limit` turns the 5-hour bar red with "Limit reached".)`

## Interfaces

No change to `src/shared/**`, the preload or main. `contracts.ts` comments that still say "band" stay (add-only file).

```ts
// src/renderer/src/usage/usageModel.ts
export const USAGE_TICK_MS = 30_000
export type UsageTone = 'calm' | 'warn' | 'failed'
export interface UsageRow { key: string; label: string; valueText: string; fill: number; resetText: string | null; resetTitle: string | undefined; tone: UsageTone }
export interface PanelDot { tone: 'warn' | 'failed'; title: string }
export function displayPercent(percent: number): number
export function usageTone(percent: number): UsageTone
export function statusWord(percent: number): string | null
export function usageLabel(window: UsageWindow): string
export function resetText(resetsAt: string | null, nowMs: number): string | null
export function resetTitle(resetsAt: string | null, locale?: string, timeZone?: string): string | undefined
export function usageRows(usage: AccountUsage, nowMs: number): UsageRow[]
export function highestWindow(usage: AccountUsage): UsageWindow | null
export function figures(usage: AccountUsage | null): AccountUsage | null
export function panelDot(usage: AccountUsage | null, panelVisible: boolean, nowMs: number): PanelDot | null

// src/renderer/src/usage/usageFold.ts
export const USAGE_FOLD_KEY = 'claunes.usageSection'
export function parseUsageFold(raw: string | null): boolean
export function useUsageFold(): [boolean, (folded: boolean) => void]

// src/renderer/src/usage/UsageSection.tsx
export function UsageSection(props: { usage: AccountUsage | null; accountLabel: string }): React.JSX.Element | null
export function UsageSectionView(props: { usage: AccountUsage; accountLabel: string; folded: boolean; onToggle: (folded: boolean) => void; nowMs: number }): React.JSX.Element

// src/renderer/src/usage/UsagePanelButton.tsx
export function UsagePanelButton(props: { usage: AccountUsage | null; pressed: boolean; panelVisible: boolean; onToggle: () => void }): React.JSX.Element

// src/renderer/src/panel/RightPanel.tsx
interface RightPanelProps { /* existing */ usage?: React.ReactNode }
```

## Decisions

Followed: 5 (no SDK in the renderer), 43, 86, 100 (panel frame), 106 (P1-P3: frequency, no poll, which windows). Decision 104 stands except for where the meter draws; P1 supersedes that part.

Choices by waldo, 2026-11-06, each as recommended (P`n` is decision `155+n`):

- **P1. Placement.** Remove the band; a block pinned at the bottom of the right panel, under the tab body, on every tab. Alternatives: pinned on top, a section in slice 17's Overview, its own tab.
- **P2. Panel out of sight.** A dot on the Panel button from 70 %. Alternatives: nothing, or open the panel by default.
- **P3. Row design.** Two lines plus a reset line: label and percent, a thin rounded bar, a muted reset. Alternatives: compact with the reset in a tooltip, or a single line.
- **P4. Colour.** Neutral below 70 %, amber from 70 %, red from 90 %. Alternatives: accent until high, or green, amber, red.
- **P5. Which sessions.** Any session with a panel shows its account's figures when known, even without its own process; `visibleUsage` goes. Alternative: only a session whose own process runs.
- **P6. No figures.** The block is hidden, for whatever reason. Alternative: a placeholder line.
- **P7. Fold.** A click on the heading folds to one line with the highest limit; remembered and shared by the panes. Alternative: always open. Implementation: its own key `claunes.usageSection`, not `claunes.panel`, because 17b rewrites that state's parser and merge.
- **P8. Heading.** `Usage` and the account label, muted on the right. Alternative: only `Usage`.
- **P9. Labels.** `5-hour`, `Weekly`, and the server's name for model rows. Alternatives: with "weekly" on model rows, or keep `5h`, `7d`.
- **P10. No pace marker.** Alternative: a tick for the time gone in the window.
- **P11. No freshness text.** Alternatives: `Updated 3m ago` in a tooltip or visible, which need a main change.
- **P12. Dot timing.** Only while the panel is not visible; a folded block counts as visible. Alternative: always from 70 %.
- **P13. Status words.** From 90 %: `Almost out · 93%`; from 100 %: `Limit reached · 100%`; none below. Alternatives: also a word from 70 %, or numbers only.
- **P14. Reset text.** `Resets in 4h 10m`, with the local date and time as a tooltip, and `Resetting…` once the time has passed. Alternatives: absolute time, or both on the line.
- **P15. Settings.** The description text changes; the heading and checkbox keep `Usage meter`. Alternative: rename to `Usage`.

## Tests (Red first)

`tests/usageModel.test.ts` (pure, `NOW = Date.parse('2026-10-12T10:00:00Z')`):

1. `usageTone`: 69 → calm; 69.5 → warn; 70 → warn; 89 → warn; 89.6 → failed; 90 → failed; 130 → failed.
2. `statusWord`: 89 → null; 90 → `Almost out`; 99.4 → `Almost out`; 99.6 → `Limit reached`; 100 → `Limit reached`.
3. `usageLabel`: `{key:'five_hour',label:'5h'}` → `5-hour`; `{key:'seven_day',label:'7d'}` → `Weekly`; `{key:'model:Fable',label:'Fable'}` → `Fable`.
4. `resetText` with NOW: `12:10` → `Resets in 2h 10m`; `2026-10-15T13:00` → `Resets in 3d 3h`; `10:05` → `Resets in 5m`; `10:00:20` → `Resets in 1m`; `10:00:00` → `Resetting…`; `09:00` → `Resetting…`; null → null.
5. `resetTitle('2026-11-08T14:05:00Z', 'en-GB', 'UTC')` contains `Nov` and `14:05`; `resetTitle(null)` → undefined.
6. `usageRows`: percents 14, 93, 130 give `valueText` `14%`, `Almost out · 93%`, `Limit reached · 130%`, and `fill` 14, 93, 100; -5 gives `fill` 0; order as given.
7. `usageRows`: a window with `resetsAt: null` → `resetText` null and `resetTitle` undefined.
8. `highestWindow`: 14, 78, 59 → the 78 one; a tie at 60 → the first; `windows: []` → null.
9. `figures`: null → null; `windows: []` → null; `sessionIds: []` with windows → the same object (P5).
10. `panelDot` with the highest at 78: `panelVisible` true → null; false → `{ tone: 'warn', title: 'Fable 78%, resets in 1d 14h' }` with reset NOW + 2280 min.
11. `panelDot`: highest 93, not visible → tone `failed`; highest 69 → null; `null` usage → null; a highest window with no reset → title `Fable 78%`; a passed reset → title `Fable 78%, resetting…`.

`tests/usageFold.test.ts`:

12. `parseUsageFold`: null, `not json`, `[]`, `{"folded":"x"}` → false; `{"folded":true}` → true; `{"folded":false}` → false.

`tests/usageSectionView.test.ts` (`renderToStaticMarkup`, `UsageSectionView`, windows 5-hour 14 %, Weekly 59 %, Fable 78 %):

13. Open: holds `5-hour`, `Weekly`, `Fable`, `14%`, `Resets in`, the account label, `aria-expanded="true"`, three `role="meter"`, and `width:78%`; no character `█` or `░`.
14. Tones: the Fable row has class `usage-row tone-warn`, the 5-hour row `usage-row tone-calm`; a 93 % row has `tone-failed` and the text `Almost out · 93%`.
15. Folded: `aria-expanded="false"`, summary `Fable 78%`, one `usage-dot tone-warn`, no `role="meter"`, no account label.
16. Folded with all rows below 70 %: summary present, no `usage-dot`.
17. `UsageSection` with `usage: null` renders an empty string; `windows: []` too.
18. `UsagePanelButton` with a 78 % window, `panelVisible: false`: holds `usage-dot tone-warn`, `aria-pressed`, and a title starting `Fable 78%`; with `panelVisible: true`: no `usage-dot`, title exactly `Show or hide the panel (⌘\)`.
19. `RightPanel` with `usage={createElement('i', { id: 'u' })}` and a stub controller: the `<i id="u">` comes after the `panel-body` element's content; without the prop the markup holds no `usage-section`.
20. Source guard: walk `src/renderer/src` with `fs`; no file holds `UsageBand`, `usage-band`, `bandText`, `█` or `░`.

**Named mutation:** in `panelDot`, remove the `panelVisible` check → test 10 fails (a dot where it must be `null`). Show the failure, then revert.

## Smoke

Fake SDK, scratch home, test copy, no login:

```sh
export CLAUNES_HOME=$(mktemp -d); mkdir -p "$CLAUNES_HOME/work"
CLAUNES_FAKE_SDK=1 CLAUNES_FAKE_STEP_MS=50 SMOKE_KEEP=1 scripts/smoke.sh 9333   # note the pid it prints
E() { node scripts/eval-window.mjs 9333 "$1"; }
WAIT="new Promise(r => setTimeout(r, 1500))"
PANELBTN="[...document.querySelectorAll('.ov-button')].find(b => b.textContent.trim() === 'Panel')"
E "window.claunes.accounts.create({label:'Test-Usage-Acc'}).then(a => (window.__acc = a.id))"
E "window.claunes.profiles.create({name:'Test-Usage', color:'#336699', icon:'T', accountId: window.__acc}).then(p => (window.__p = p.id))"
E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/work', firstMessage: 'hello'}).then(s => (window.__s1 = s.id))"
E "[...document.querySelectorAll('.sp-title')].find(e => e.textContent === 'work').click(); $WAIT"
```

| Step | Command | Expect |
|---|---|---|
| S1 band gone | `E "document.querySelector('.usage-band')"` | null; `.chat-column` holds no `█` |
| S2 calm, closed | `E "$PANELBTN.querySelector('.usage-dot')"` | null (highest is 60 %) |
| S3 block | `E "$PANELBTN.click(); $WAIT.then(() => document.querySelector('.usage-section').innerText)"` | holds `Usage`, `Test-Usage-Acc`, `5-hour`, `24%`, `Weekly`, `60%`, `Fable`, `0%`, `Resets in` |
| S4 at the bottom, terminal refit | `E "(() => { const s = document.querySelector('.usage-section').getBoundingClientRect(), b = document.querySelector('.panel-body').getBoundingClientRect(), p = document.querySelector('.panel').getBoundingClientRect(); return [b.bottom <= s.top + 1, Math.abs(s.bottom - p.bottom) <= 1] })()"` | `[true, true]` |
| S5 neutral bar | `E "getComputedStyle(document.querySelector('.usage-fill')).backgroundColor === getComputedStyle(document.querySelector('.usage-reset')).color"` | true |
| S6 fold | `E "document.querySelector('.usage-head').click(); $WAIT.then(() => [document.querySelectorAll('.usage-row').length, document.querySelector('.usage-summary').innerText, localStorage.getItem('claunes.usageSection')])"` | `[0, 'Weekly 60%', '{"folded":true}']` |
| S7 unfold | `E "document.querySelector('.usage-head').click(); $WAIT.then(() => document.querySelectorAll('.usage-row').length)"` | 3 |
| S8 setting off | `E "window.claunes.settings.update({usageMeter:false}).then(() => $WAIT).then(() => document.querySelector('.usage-section'))"` | null; the panel and terminal stay |
| S9 setting on | `E "window.claunes.settings.update({usageMeter:true}).then(() => $WAIT).then(() => !!document.querySelector('.usage-section'))"` | true |
| S10 P5, an empty session on the same account | `E "window.claunes.sessions.start({profileId: window.__p, projectPath: '$CLAUNES_HOME/work'}).then(s => (window.__s2 = s.id)).then(() => $WAIT).then(() => { [...document.querySelectorAll('.ws-tab-main')].at(-1).click(); return $WAIT }).then(() => document.querySelector('.usage-section').innerText.includes('5-hour'))"` | true |
| S11 limit | `E "window.claunes.sessions.send(window.__s1, 'please hit the usage limit')"`, wait 65 s (throttle), then `E "document.querySelector('.usage-section').innerText"` | holds `Limit reached · 100%`; `.usage-row.tone-failed` exists |
| S12 dot | `E "$PANELBTN.click(); $WAIT.then(() => [$PANELBTN.querySelector('.usage-dot.tone-failed') !== null, $PANELBTN.title])"` | `[true, '5-hour 100%, resets in …. Show or hide the panel (⌘\\)']`; click again: the dot is gone and the block shows |
| S13 Settings text | Click `.footer-row` with text `Settings`, read `document.body.innerText` | holds `in the right panel` and `Show the usage meter`; no `above the message box` |
| S14 Done | `E "window.claunes.sessions.markDone(window.__s2)"`, open it from Done | no `.usage-section`, no Panel button |

The smoke checks structure, not looks; the look is M1. Stop the app by the pid `smoke.sh` printed; never another pid.

### Manual steps for waldo

- **M1 (after landing, look and feel):** open a build from `scripts/build-app-copy.sh` and judge the block on a real account in light and dark, at the minimum panel width of 260 px. Not blocking.

## Files

Owned (new): `src/renderer/src/usage/{usageModel.ts,usageFold.ts,UsageSection.tsx,UsagePanelButton.tsx,usage.css}`, `tests/{usageModel,usageFold,usageSectionView}.test.ts`.

Edits to files of other slices, one concern each:

- Removed: `src/renderer/src/chat/{UsageBandView.tsx,usageBand.ts}`, `tests/usageBand.test.ts`.
- `src/renderer/src/chat/ChatPane.tsx`, `chat.css`: the band goes (B1).
- `src/renderer/src/chat/useAccountUsage.ts`: the comment (B1.4).
- `src/renderer/src/panel/RightPanel.tsx`: the `usage` prop (B5.1).
- `src/renderer/src/overview/SessionView.tsx`: imports, `figures`, the `usage=` on `RightPanel`, `UsagePanelButton`; the `usage=` on `ChatPane` goes (B5.2, B6).
- `src/renderer/src/shell/SettingsScreen.tsx`: one text (B7.1).
- `README.md`: the paragraph (B7.2).
- `docs/slices/STATUS.md`, `docs/slices/README.md`: row 33 only.

Not touched: `src/main/**`, `src/shared/**`, `src/preload/**`, `panel/panelState.ts`, `panel/panel.css`, `Composer.tsx`, `tests/fakes/**`, `devFakeSdk.ts`, `package.json`.

## Done when

README rules: Red (tests 1-20 failing for the right reason), Green, the named mutation shown failing and reverted, `npm test`, `npm run typecheck`, `npm run build`, the smoke passed with its outputs in the commit body; `STATUS.md` row 33; the review by `claunes-reviewer` returned `LAND`; landed on `main` with "Slice 33" in the title. The final report lists M1.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
