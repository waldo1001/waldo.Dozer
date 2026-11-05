# Slice 09: Archive copier, watcher and import

Wave 1. Depends on: foundations. Decisions: 29, 30 (import and compression). Owns `src/main/archive/copy/**`,
`tests/archiveCopy*.test.ts`. Indexing is slice 10; this slice only copies files and keeps a manifest.

## Goal

Every transcript under every profile's `projects/` folder is copied to `paths.archive()/<profileId>/<slug>/...`
live (debounced) and at session end, never destructively, including subagent and tool-result folders. Existing
transcripts are imported once in the background. Finished transcripts are gzipped.

## Facts

`docs/SDK-FACTS.md`, "Config files per config dir" and "Transcript JSONL". Source files only ever grow while a
session runs; a shrink or a rewrite means a new file (orphaned/superseded) or a bug: keep the old copy as a new version.

## Files and interfaces

`src/main/archive/copy/manifest.ts`: JSON manifest at `paths.archive()/manifest.json` (slice 10 mirrors rows into
`archive_files`; this slice must not depend on the database): `{ version: 1, files: Record<sourcePath, { archivePath, version, bytesCopied, sourceSize, sourceMtime, compressed, copiedAt }[]> }`,
atomic save, loaded at start.

`src/main/archive/copy/copier.ts` (pure logic + fs, tested with temp dirs)
```ts
export interface CopyDecision { kind: 'skip' | 'append' | 'new_version' | 'first' }
export function decide(sourceSize: number, sourceMtime: string, last?: ManifestEntry): CopyDecision
export async function copyOne(sourcePath: string, archiveDir: string, manifest: Manifest): Promise<CopyDecision>
```
`append` copies only the bytes past `bytesCopied` onto the existing archive file (same leading bytes assumed; verify the
first 4 KB of the archive file still match the source, else `new_version`). `new_version` writes `<name>.v<n>.jsonl`.
Never truncates, never deletes.

`src/main/archive/copy/watcher.ts`: `startArchiveWatcher({ roots: () => { profileId, configDir }[], debounceMs = 3000 })`
using `fs.watch` recursively on each `<configDir>/projects` (macOS supports `recursive: true`); per changed file a
debounced `copyOne`. Handles roots appearing later (new profiles) by re-scanning every 60 s.

`src/main/archive/copy/importer.ts`: `importExisting({ roots, manifest, onProgress, idle })` walks every `projects/`
folder, copies files not in the manifest, lowest priority: yields between files (`setImmediate`) and pauses while
`idle()` is false (slice 08 can pass "a session is streaming"). Resumable: the manifest is the checkpoint.

`src/main/archive/copy/compress.ts`: `compressFinished(manifest, olderThanMs = 24 h)`: gzip archive files whose source
mtime is older than the threshold and not yet compressed, write `<file>.gz`, verify by decompressing and comparing
size, then (the only delete in the archive, of a byte-identical uncompressed copy just verified) remove the plain file
and update `compressed`. Runs after import and daily.

`src/main/archive/copy/attribution.ts`: `attributionFor(profileId, copiedAt, claunesInstalledAt)`: `'mixed'` for files
whose source mtime predates the Claunes install (decision 30), else `'exact'`. Install time = manifest creation time.

## Behaviour

1. Archive layout mirrors the source: `<archive>/<profileId>/projects/<slug>/<session>.jsonl` plus the session folder.
2. The copier never opens a source for writing and never removes anything from a config dir.
3. Errors are logged (`log('warn','archive',...)`) and retried on the next change; one bad file never stops the watcher.

## Tests (temp dirs only; fake clock)

- decide: first, append (size grew), skip (same size and mtime), new_version (shrank or leading bytes differ).
- copyOne: appends exactly the new bytes; produces identical content after three growth steps; a rewritten source yields `.v2.jsonl` with the old copy intact.
- importer: copies a fixture tree of 3 sessions with subagent folders, reports progress, resumes after being stopped halfway (manifest checkpoint), pauses while `idle()` is false.
- compress: gzips only old files, round-trips byte-exact, leaves young files alone, never touches sources.
- watcher: a write to a watched file results in one copy after the debounce (use a short debounce in the test).
- attribution rule.

## Smoke

Point `CLAUNES_HOME` at a scratch folder and create a fixture profile whose config dir is a copy of a few real
transcript folders made with `cp -R` into the scratch folder (never the real `~/.claude`). Start the app, wait for the
import, confirm the archive tree and manifest. Append a line to a fixture transcript and confirm the archive copy grows.

## Done when

README rules; watcher and importer started from `src/main/index.ts` once a profile list exists (stub list if slice 02
is not merged: the default profile's config dir is enough).
