---
slice: 145
title: Collapsible Favorites
parts: 145
depends: 102
owns.145: src/renderer/src/spaces/FavoritesToggle.tsx, tests/spacesFavoritesFold.test.ts, tests/spacesFavoritesToggleView.test.ts
edits.145: src/renderer/src/spaces/favorites.ts, src/renderer/src/spaces/SpacesSection.tsx, src/renderer/src/spaces/spaces.css, tests/spacesFavoritesView.test.ts, docs/slices/STATUS.md, docs/slices/README.md
---

# Slice 145: Collapsible Favorites

`queued`, released by waldo 2026-12-03 (decisions 1612-1621). Depends on: 102 (done). Also follows 1195-1206 (Favorites); 1612 refines 1197. Owns: `src/renderer/src/spaces/FavoritesToggle.tsx`,
`tests/spacesFavoritesFold.test.ts`, `tests/spacesFavoritesToggleView.test.ts`. Renderer only. Never in parallel with a slice that edits
`src/renderer/src/spaces/SpacesSection.tsx` (none open on 2026-12-03).

## Goal

The `Favorites` label of the Spaces section becomes a fold toggle. Folded, it hides every favorite that has no open session and is not the
space being looked at, and the label counts how many are hidden: `Favorites (5)`. Favorites with an open session (on this Mac or a chat of
another Mac listed under them) stay visible. The fold is remembered across restarts.

Out of scope: folding the other spaces (that is `Show all` / `Show fewer`, slice 61), any change to `Show all (n)`, the order inside the
group (decision 1196), main process, database, IPC, `contracts.ts`.

## Verified against the code (2026-12-03, 3748466)

| Fact | Where (file:line, command) | Consequence for this slice |
|---|---|---|
| The group is rendered as a plain `<div className="sp-group-label">Favorites</div>`, then `favorites.map(renderBlock)`, then the rule when `shown.length > 0` | `src/renderer/src/spaces/SpacesSection.tsx:307-313` | The div becomes `<FavoritesToggle …/>`; `favorites.map` becomes `fold.shown.map`; the rule condition stays |
| `splitFavorites(spaces, query)` returns the visible, name-filtered favorites, sorted by name then path | `src/renderer/src/spaces/favorites.ts:8-12`, used at `SpacesSection.tsx:219` | The fold works on that list; the filter is already applied |
| "In view" for the other spaces: `s.active.length > 0 \|\| alsoOpen.has(s.path) \|\| s.path === keepPath` | `src/renderer/src/spaces/model.ts:25` | P3: the fold uses the same three conditions |
| `keepPath` = the space of the route or of the selected session | `SpacesSection.tsx:217`, `model.ts:33-38` (`selectedSpacePath`) | Passed to the fold as is |
| `alsoOpen` = paths with remote rows from `mergeRemote(spaces, …)` over every space, favorites included | `SpacesSection.tsx:222-224`, `src/renderer/src/remote/spaceMatch.ts:45` | PowerPilot with only a MacMini1 chat stays visible |
| The empty note shows only when `favorites.length === 0 && shown.length === 0` | `SpacesSection.tsx:315` | Unchanged: a folded group still counts as a group, so no `No open sessions.` under `Favorites (7)` |
| `Show all (n)` counts only non-favorites (`visibleSpaces(others, …)`) | `SpacesSection.tsx:226`, decision 1205 | P5: unchanged |
| The `Hidden spaces (n)` toggle: `<button className="sp-done-toggle" aria-expanded=…>` with `<span className="sp-caret" aria-hidden>▾/▸</span>` | `SpacesSection.tsx:319-324`, CSS `spaces.css:181-205` | P1: the Favorites toggle reuses `sp-done-toggle` and `sp-caret` |
| Section folds are stored in localStorage `claunes.sidebar.collapsed`, read and written inside try/catch | `src/renderer/src/shell/sidebarSections.ts:5`, `src/renderer/src/shell/ShellProvider.tsx:43-49,110-116` | P4: own key, same try/catch pattern; `sidebarSections.ts` (slice 23) is not edited |
| `tests/spacesFavoritesView.test.ts:61` asserts `SpacesSection.tsx` contains `'>Favorites<'` | `tests/spacesFavoritesView.test.ts:61` | That line changes to `'<FavoritesToggle'`; the rest of that test stays |
| `.sp-group-label` is asserted in CSS by `tests/spacesFavoritesView.test.ts:71` | `spaces.css:285` | The rule stays in the CSS (no longer used by the section; harmless) |
| `node scripts/slice-queue.mjs next --json` on 2026-12-03: `{"start":[],"waiting":[],…}` | command | No open slice edits these files |

## Behaviour

1. **Fold model.** `foldFavorites(favorites, o)` in `src/renderer/src/spaces/favorites.ts`:
   - `o.folded === false` or `o.query.trim() !== ''` → `{ shown: [...favorites], folded: 0 }` (P2: a filter with text ignores the fold).
   - Otherwise `shown` = the favorites, in the input order, where `s.active.length > 0 || o.alsoOpen.has(s.path) || s.path === o.keepPath`;
     `folded = favorites.length - shown.length` (P3).
2. **Label.** `favoritesLabel(folded: boolean, n: number)`: `folded && n > 0` → `` `Favorites (${n})` ``; otherwise `'Favorites'` (P6, P7).
   Open: `Favorites`, caret `▾`. Folded with n > 0: `Favorites (5)`, caret `▸`. Folded with 0 hidden (every favorite open, or a filter has
   text): `Favorites`, caret `▸`.
3. **Tooltip.** `favoritesTitle(folded: boolean, n: number)`: `folded && n === 1` → `'1 favorite folded'`; `folded && n > 1` →
   `` `${n} favorites folded` ``; otherwise `undefined` (no `title` attribute) (P8).
4. **Toggle.** `FavoritesToggle` in `src/renderer/src/spaces/FavoritesToggle.tsx` renders
   `<button type="button" className="sp-done-toggle sp-fav-toggle" aria-expanded={!folded} title={favoritesTitle(folded, n)} onClick={onToggle}>`
   with `<span className="sp-caret" aria-hidden>{folded ? '▸' : '▾'}</span>` then the label text (P1). It replaces the
   `sp-group-label` div at `SpacesSection.tsx:309`. No `aria-label`: the visible text names the button.
5. **Group layout** in `SpacesSection` (unchanged otherwise): the group is rendered while `favorites.length > 0` (the filtered list, not
   `fold.shown`); rows are `fold.shown.map(renderBlock)`; the rule `sp-fav-rule` stays under the same condition `shown.length > 0`
   (other spaces follow), also when no favorite row is shown (P9). The empty note condition stays `favorites.length === 0 && shown.length === 0`.
6. **Remembered.** Key `FAVORITES_FOLD_KEY = 'claunes.sidebar.favoritesFolded'` in `favorites.ts`. `parseFavoritesFolded(stored: string | null): boolean`
   is `stored === '1'`; `serializeFavoritesFolded(folded: boolean): string` is `'1'` or `'0'`. `SpacesSection` holds
   `const [favFolded, setFavFolded] = useState<boolean>(readFavoritesFolded)` where the local `readFavoritesFolded()` wraps
   `parseFavoritesFolded(localStorage.getItem(FAVORITES_FOLD_KEY))` in try/catch (catch → `false`), and a `useEffect` on `favFolded`
   writes `serializeFavoritesFolded(favFolded)` in try/catch (catch: comment `// Storage unavailable: the fold is just not remembered.`) (P4).
   Default (no key) is open.
7. **Show all.** `Show all (n)` and `Show fewer` neither count nor unfold favorites (P5). `headToggle` and `visibleSpaces` are not edited.
8. Expanding a folded favorite's Done list, the star, the menu and the order behave exactly as in slice 102.

## Interfaces

```ts
// src/renderer/src/spaces/favorites.ts (added; existing exports unchanged)
export const FAVORITES_FOLD_KEY = 'claunes.sidebar.favoritesFolded'
export function foldFavorites(
  favorites: readonly Space[],
  o: { folded: boolean; query: string; keepPath: string | null; alsoOpen: ReadonlySet<string> }
): { shown: Space[]; folded: number }
export function favoritesLabel(folded: boolean, n: number): string
export function favoritesTitle(folded: boolean, n: number): string | undefined
export function parseFavoritesFolded(stored: string | null): boolean
export function serializeFavoritesFolded(folded: boolean): '1' | '0'

// src/renderer/src/spaces/FavoritesToggle.tsx
export function FavoritesToggle(props: { folded: boolean; count: number; onToggle(): void }): React.JSX.Element
```

In `SpacesSection`:

```ts
const fold = useMemo(() => foldFavorites(favorites, { folded: favFolded, query, keepPath, alsoOpen }), [favorites, favFolded, query, keepPath, alsoOpen])
// …
<FavoritesToggle folded={favFolded} count={fold.folded} onToggle={() => setFavFolded((v) => !v)} />
{fold.shown.map(renderBlock)}
```

`alsoOpen` is declared after `favorites` today (`SpacesSection.tsx:224`); place the `fold` memo after `alsoOpen`.

## Decisions

Follows 1195-1206 (Favorites), 107/430 (empty notes), 1205 (`Show all` counts non-favorites). Choices waldo made on 2026-12-03, numbered at release:

- **1612** (P1) Look: the label becomes a button like `Hidden spaces (n)`: caret ▾/▸ before `Favorites`, the `sp-done-toggle` hover. Refines 1197 ("no caret of its own").
- **1613** (P2) Name filter: while `Filter spaces` has text the fold is ignored and every matching favorite shows; clearing the filter folds again.
- **1614** (P3) What stays visible when folded: a favorite with an open session on this Mac, a chat of another Mac listed under it, or the space being looked at (same rule as `visibleSpaces`, slice 51).
- **1615** (P4) Remembered across restarts in renderer localStorage under its own key; nothing in the database or a config dir.
- **1616** (P5) `Show all (n)` stays about the other spaces only; it neither counts nor unfolds favorites.
- **1617** (P6) The number counts only the folded-away favorites (not all favorites).
- **1618** (P7) Written `Favorites (5)`; when 0 are folded, just `Favorites` (with ▸ when folded).
- **1619** (P8) Tooltip only when folded with n > 0: `1 favorite folded` / `5 favorites folded`; no action tooltip.
- **1620** (P9) All favorites folded: label, then the thin rule (when other spaces follow), then the other spaces.
- **1621** (P10) One part, renderer only.

## Tests (Red first)

`tests/spacesFavoritesFold.test.ts` (pure; fixtures `Space` with `active: []` unless stated, paths `/a`, `/b`, `/c`):

- open: `foldFavorites([a,b], { folded: false, query: '', keepPath: null, alsoOpen: new Set() })` → `shown` paths `['/a','/b']`, `folded` 0.
- folded, none open: same with `folded: true` → `shown` `[]`, `folded` 2.
- folded, local session: `a.active = [summary]` → `shown` `['/a']`, `folded` 1.
- folded, remote chat: `alsoOpen: new Set(['/b'])` → `shown` `['/b']`, `folded` 1.
- folded, selected: `keepPath: '/c'` over `[a,b,c]` → `shown` `['/c']`, `folded` 2.
- folded, order kept: `[a,b,c]` with `/a` and `/c` open → `shown` `['/a','/c']`.
- folded, filter text: `query: 'x'` → every input favorite shown, `folded` 0; `query: '  '` → treated as empty (fold applies).
- `favoritesLabel(false, 3)` → `'Favorites'`; `(true, 5)` → `'Favorites (5)'`; `(true, 0)` → `'Favorites'`.
- `favoritesTitle(true, 1)` → `'1 favorite folded'`; `(true, 5)` → `'5 favorites folded'`; `(true, 0)` and `(false, 5)` → `undefined`.
- `parseFavoritesFolded(null)` → false; `('1')` → true; `('0')`, `('true')`, `('')` → false; `serializeFavoritesFolded(true)` → `'1'`, `(false)` → `'0'`.
- `FAVORITES_FOLD_KEY` equals `'claunes.sidebar.favoritesFolded'`.

`tests/spacesFavoritesToggleView.test.ts` (`renderToStaticMarkup`, mock `lib/api` as in `tests/spacesFavoritesView.test.ts:8`):

- open: `FavoritesToggle({ folded: false, count: 0 })` → contains `class="sp-done-toggle sp-fav-toggle"`, `aria-expanded="true"`, `▾`, `Favorites`, no `title=`.
- folded with count: `{ folded: true, count: 5 }` → `aria-expanded="false"`, `▸`, `Favorites (5)`, `title="5 favorites folded"`.
- folded with 0: `{ folded: true, count: 0 }` → text `Favorites` without `(`, no `title=`.
- render calls nothing: `onToggle` spy not called.
- wiring (source text of `SpacesSection.tsx`, comments stripped as in `spacesFavoritesView.test.ts:13`): contains `foldFavorites(favorites,`, `fold.shown.map(renderBlock)`, `<FavoritesToggle`, `FAVORITES_FOLD_KEY`; does not contain `favorites.map(renderBlock)`; does not contain `className="sp-group-label"`.
- wiring: the text between `<FavoritesToggle` and `sp-fav-rule` contains `fold.shown.map`, and the rule condition is still `shown.length > 0`.

`tests/spacesFavoritesView.test.ts`: line 61 `expect(section).toContain('>Favorites<')` becomes `expect(section).toContain('<FavoritesToggle')`. No other change.

**Mutation:** in `foldFavorites`, drop `|| o.alsoOpen.has(s.path)`. The test "folded, remote chat" must fail.

## Smoke

Scratch only, fake SDK, `Test-*` profiles. Inside Claunes (`CLAUNES_AGENTS_SESSION=1`) build a copy first with `scripts/build-app-copy.sh --adhoc`
and `export SMOKE_APP=<bundle it prints>`; never touch the running app. Expected output after `#`.

```sh
CLAUNES_HOME=$(mktemp -d); export CLAUNES_HOME
mkdir -p "$CLAUNES_HOME/Alpha" "$CLAUNES_HOME/Beta" "$CLAUNES_HOME/Gamma"
CLAUNES_HOME="$CLAUNES_HOME" CLAUNES_FAKE_SDK=1 SMOKE_KEEP=1 scripts/smoke.sh 9391     # TEST COPY banner; "app left running, pid <PID>"
E() { node scripts/eval-window.mjs 9391 "$1"; }
W='new Promise(r => setTimeout(r, 900))'
ACC=$(E "window.claunes.accounts.create({label:'Test-Acc'}).then(a => a.id)" | tr -d '"')
P=$(E "window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', accountId: '$ACC'}).then(p => p.id)" | tr -d '"')
# Beta last: if a start selects its session, the selection sits on a space that stays open
for D in Gamma Alpha Beta; do E "window.claunes.sessions.start({profileId: '$P', projectPath: '$CLAUNES_HOME/$D'}).then(s => s.id)"; done
SA=$(E "window.claunes.sessions.spaces().then(l => l.find(s => s.name === 'Alpha').active[0].id)" | tr -d '"')
SG=$(E "window.claunes.sessions.spaces().then(l => l.find(s => s.name === 'Gamma').active[0].id)" | tr -d '"')
E "Promise.all(['Alpha','Beta','Gamma'].map(n => window.claunes.sessions.setSpaceFavorite('$CLAUNES_HOME/' + n, true))).then(() => window.claunes.sessions.markDone('$SA')).then(() => window.claunes.sessions.markDone('$SG')).then(() => $W)"
E "window.dispatchEvent(new Event('focus')); $W.then(() => [document.querySelector('.sp-fav-toggle')?.textContent, [...document.querySelectorAll('.sp-title')].map(e => e.textContent)])"
#   ["▾Favorites",["Alpha","Beta","Gamma"]]
E "document.querySelector('.sp-fav-toggle').click(); $W.then(() => [document.querySelector('.sp-fav-toggle').textContent, document.querySelector('.sp-fav-toggle').title, [...document.querySelectorAll('.sp-title')].map(e => e.textContent)])"
#   ["▸Favorites (2)","2 favorites folded",["Beta"]]   (Beta still has its open session; if a space or session is selected, its space also stays)
E "const i = document.querySelector('.sp-filter'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(i,'a'); i.dispatchEvent(new Event('input',{bubbles:true})); $W.then(() => [document.querySelector('.sp-fav-toggle').textContent, [...document.querySelectorAll('.sp-title')].map(e => e.textContent)])"
#   ["▸Favorites",["Alpha","Beta","Gamma"]]   (filter shows every match)
E "localStorage.getItem('claunes.sidebar.favoritesFolded')"
#   "1"
```

Restart with `SMOKE_RESTART=<PID>` (same `CLAUNES_HOME` on the command) and read `.sp-fav-toggle` again: `▸Favorites (2)` (remembered). Then stop
only the printed test copy: `kill <PID>`.

Manual steps for waldo (after landing, on his real build):

- **M1** Click `Favorites`: favorites without a session disappear, the label reads `Favorites (n)`; PowerPilot (MacMini1 chat) and
  waldo.Claunes.Agents stay. Restart the app: still folded.
- **M2** Folded, type a favorite's name in `Filter spaces`: it shows; clear the filter: it folds away again.

## Files

Owned: `src/renderer/src/spaces/FavoritesToggle.tsx`, `tests/spacesFavoritesFold.test.ts`, `tests/spacesFavoritesToggleView.test.ts`.

Edits:
- `src/renderer/src/spaces/favorites.ts`: the six exports of Interfaces.
- `src/renderer/src/spaces/SpacesSection.tsx`: `favFolded` state + effect, the `fold` memo, the toggle in place of the label div, `fold.shown.map`.
- `src/renderer/src/spaces/spaces.css`: append `.sp-fav-toggle { margin-top: 2px; }` (no other change; `.sp-group-label` stays).
- `tests/spacesFavoritesView.test.ts`: line 61 only.
- `docs/slices/STATUS.md`: own row. `docs/slices/README.md`: own row.

## Done when

All tests green (`npm test`, `npm run typecheck`), the mutation shown failing and reverted, the smoke output matches, the `STATUS.md` row is
`done`, `claunes-reviewer` returned LAND, then the coder lands on main.

## Sonnet-codeable checklist (the spec session ticks every box before handing over)

- [x] Every file to create or edit is named with its path; every function with its signature.
- [x] Every behaviour has the literal strings, numbers and exit codes it needs.
- [x] Every claim about existing code has a file:line or command in the verification table.
- [x] Every test is one line with setup, call and assertion; the mutation names the test it breaks.
- [x] Every choice is a `P<n>` with waldo's answer, or already a numbered decision. No open choices, no assumptions.
- [x] Nothing in the spec needs the SDK, the CLI or Electron behaviour that `docs/SDK-FACTS.md` does not record; otherwise a probe is step 1.
- [x] The smoke section never touches `~/.claude`, `~/.clauth`, a real account, `/Applications` or the running app.
