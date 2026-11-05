export type Attribution = 'mixed' | 'exact'

/** Root id of `~/.claude` (kept here so this file stays free of imports; `roots.ts` re-uses it). */
export const SOURCE_ROOT_ID = 'claude-home'

/**
 * Decision 30: transcripts that predate the Claunes install come from both accounts and cannot be attributed
 * reliably, so they are 'mixed'. `sourceMtime` is the source file's mtime (an ISO string or a Date), not the
 * copy time, because every imported file is copied after the install. `claunesInstalledAt` is the manifest's
 * `createdAt`. An unreadable time is 'mixed': never claim exactness without evidence.
 *
 * Decision 62 (slice 14a): a transcript in an ACCOUNT's config dir (`accountIds` holds the root id) was written by that
 * account's login alone, so it is 'exact' whatever its age. `~/.claude` (`claude-home`) is shared by the terminal
 * `claude` (clauth rotates its login) and Claude Desktop, so it is always 'mixed'.
 */
export function attributionFor(rootId: string, sourceMtime: string | Date, claunesInstalledAt: string | Date, accountIds?: ReadonlySet<string>): Attribution {
  if (rootId === SOURCE_ROOT_ID) return 'mixed'
  if (accountIds?.has(rootId)) return 'exact'
  const mtime = new Date(sourceMtime).getTime()
  const installed = new Date(claunesInstalledAt).getTime()
  if (Number.isNaN(mtime) || Number.isNaN(installed)) return 'mixed'
  return mtime < installed ? 'mixed' : 'exact'
}
