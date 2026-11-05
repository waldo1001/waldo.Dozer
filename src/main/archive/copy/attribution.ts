export type Attribution = 'mixed' | 'exact'

/**
 * Decision 30: transcripts that predate the Claunes install come from both accounts and cannot be attributed
 * reliably, so they are 'mixed'. `sourceMtime` is the source file's mtime (an ISO string or a Date), not the
 * copy time, because every imported file is copied after the install. `claunesInstalledAt` is the manifest's
 * `createdAt`. An unreadable time is 'mixed': never claim exactness without evidence.
 */
export function attributionFor(_profileId: string, sourceMtime: string | Date, claunesInstalledAt: string | Date): Attribution {
  const mtime = new Date(sourceMtime).getTime()
  const installed = new Date(claunesInstalledAt).getTime()
  if (Number.isNaN(mtime) || Number.isNaN(installed)) return 'mixed'
  return mtime < installed ? 'mixed' : 'exact'
}
