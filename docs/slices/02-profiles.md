# Slice 02: Profiles, config dirs and sharing links

Wave 1. Depends on: foundations. Decisions: 8, 9, 10, 11, 12, 13, 16, 19, 39, 41, 46.
Owns `src/main/profiles/**` (env.ts is there already), `src/main/ipc/profiles.ts`, `tests/profiles*.test.ts`, `tests/links*.test.ts`.

## Goal

Profile CRUD backed by `~/.claunes/profiles.json`, creation of a profile's config dir with symlinks to its share-from
profile, first-run adoption of `~/.claude` as the default profile, deletion to the Trash, and the login-shell PATH.

## Facts

- Decision 41: the default profile's `configDir` is `~/.claude` (`paths.defaultClaudeDir()`), and sessions run with
  `CLAUDE_CONFIG_DIR` set to it. Decision 46: profiles live in `profiles.json`, not SQLite.
- Linkable items and verified symlink behaviour: `docs/SDK-FACTS.md`, "Config files per config dir".
- Never link or copy `.credentials.json`, `.claude.json`, `projects/`, `file-history/`, `plans/`, `sessions/`.

## Files and interfaces

`src/main/profiles/store.ts`
```ts
export class ProfileStore {
  constructor(file = paths.profilesFile())           // JSON: { version: 1, profiles: Profile[] }
  list(): Profile[]                                   // excludes deleted
  get(id): Profile | undefined
  create(input: NewProfile): Profile                  // id = randomUUID(); configDir = paths.profileConfigDir(id); createdAt now
  update(id, changes: Partial<NewProfile>): Profile
  markDeleted(id): void
  ensureDefault(): Profile                            // decision 10: creates { name: 'Dynex', icon: 'D', color: '#d97757', isDefault: true, configDir: ~/.claude, telemetryEnabled: false } once
  save(): void                                        // atomic: write temp file, rename
}
```
Validation (throw `ProfileError` with a user-readable message): name 1..40 chars and unique among live profiles;
icon 1 grapheme; color matches `#rrggbb`; `shareFromId` must exist, not be the profile itself, and the target must not
itself have a `shareFromId` (no chains, decision 11); `sharedItems` only from `SHARED_ITEMS`.

`src/main/profiles/links.ts` (pure planning + an applier, tested separately)
```ts
export interface LinkAction { kind: 'link' | 'unlink' | 'keep' | 'conflict'; item: SharedItem; path: string; target?: string }
export function planLinks(configDir: string, sourceDir: string | null, items: SharedItem[], existing: (p: string) => 'missing' | 'symlink' | 'real'): LinkAction[]
export function applyLinks(actions: LinkAction[]): void       // creates/removes symlinks only; never deletes a real file or folder
```
Rules: a `real` entry where a link should go is a `conflict` (reported, never replaced). Unlinking only removes a
symlink. `plugins` links the whole `plugins` folder. With `sourceDir === null` every existing symlink of a shared item
is unlinked. The source profile's items that do not exist yet (e.g. no `agents` folder) are created empty in the
source first, so the link is never dangling.

`src/main/profiles/configDir.ts`: `prepareConfigDir(profile, store)`: `mkdir -p`, then `applyLinks(planLinks(...))`.
Called on create, on update of `shareFromId`/`sharedItems`, and at app start for every live profile (self-heal).

`src/main/profiles/trash.ts`: `moveToTrash(path)` using Electron `shell.trashItem`. Decision 19.

`src/main/profiles/loginShell.ts`: `captureLoginShellPath(): Promise<string | undefined>` runs
`$SHELL -ilc 'echo -n "$PATH"'` with a 5 s timeout, once, cached. Used by the session manager (slice 06) via
`getLoginShellPath()`.

`src/main/ipc/profiles.ts`: `registerProfiles()` wiring `api.profiles.*` from `contracts.ts`. `delete` must call
`isProfileBusy(id)` from `src/main/sessions/busy.ts`: if that module does not exist yet (slice 06 in progress), create it
with `export const isProfileBusy = (_id: string): boolean => false` and leave the TODO for slice 06.

## Behaviour

1. `ensureDefault()` is idempotent and runs at startup (add the call in `src/main/index.ts` after `registerAllIpc()`).
2. Creating a profile with `shareFromId` writes links immediately; the profile's own `settings.json` is a link, so
   "per-profile defaults" are only the Claunes fields on the profile (decision 13).
3. Deleting: refuse when busy, refuse `isDefault`, otherwise unlink shared items first (so the Trash copy holds no
   links into the source), move `paths.home()/profiles/<id>` to the Trash, mark deleted, save.
4. Every file write of this slice stays under `paths.home()` except the symlinks inside config dirs and the empty
   item folders created in a source profile (rule 2 of the links module).

## Tests (write first, with `CLAUNES_HOME` pointing at a temp dir and a fake `~/.claude` passed explicitly)

- store: create/list/update/markDeleted round-trip through the file; a second `ProfileStore` on the same file sees the same data; write is atomic (no partial file after a simulated crash: write to `.tmp` then rename).
- validation: duplicate name, bad color, share chain, self share, unknown item each throw `ProfileError`.
- ensureDefault: creates once, with `configDir` equal to the given default dir and `telemetryEnabled: false`.
- planLinks: fresh dir gives `link` for each item; existing real folder gives `conflict`; `sourceDir null` gives `unlink` for symlinks only; item missing in source is created empty.
- applyLinks: creates symlinks that resolve to the source; `unlink` on a real file does nothing and is reported.
- delete: refuses default and busy profiles; moves the folder (use a fake trash function injected into the deleter) and leaves the source profile untouched.

## Smoke

`CLAUNES_HOME=$(mktemp -d) scripts/smoke.sh` still prints the diagnostics window; `profiles.json` exists with the
default profile. Then from a node script using the built main modules is not possible, so verify IPC through the
window: open DevTools console (`--remote-debugging-port`) and run
`window.claunes.profiles.create({name:'Test-A', color:'#336699', icon:'A', shareFromId:<default id>, sharedItems:['skills']})`,
then check that `<CLAUNES_HOME>/profiles/<id>/claude/skills` is a symlink to `~/.claude/skills` (read-only on the real folder).
Delete it through `window.claunes.profiles.delete(id)` and confirm the folder is in the Trash.

## Done when

README rules, `STATUS.md`, and `DECISIONS.md` has no new open question from this slice.
