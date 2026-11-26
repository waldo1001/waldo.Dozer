/** Slice 112 (B1): a cookie jar is an Electron partition; a page is a view on one. Pure names and the user agent; Electron is in `electronHost.ts`. */

export type JarOwner = { kind: 'profile'; id: string } | { kind: 'account'; id: string }

const OWNER_ID = /^[A-Za-z0-9_-]{1,64}$/

/** B1.1: `persist:` partitions live under Electron's userData and are kept on disk (docs/SDK-FACTS.md, check 2a). Never under a config dir. */
export function jarPartition(owner: JarOwner): string {
  if (!OWNER_ID.test(owner.id)) throw new Error('Invalid jar owner.')
  return `persist:claunes-browser-${owner.kind}-${owner.id}`
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** B1.3 (P17): the default user agent of Electron without its own token and the app's, so a site sees plain Chrome. */
export function plainChromeUserAgent(defaultUserAgent: string, appName: string): string {
  return defaultUserAgent.replace(/ Electron\/\S+/g, '').replace(new RegExp(` ${escapeRegExp(appName)}/\\S+`, 'g'), '')
}

/**
 * B1.2: the jar a session uses. A chat (no profile) has its account's jar; any other session has its profile's. A chat without an account, or a session
 * without a profile, has none, and the browser is not available for it.
 */
export function jarOwnerOf(summary: { profileId: string; accountId?: string | null }, chat: boolean): JarOwner | null {
  if (chat) return summary.accountId ? { kind: 'account', id: summary.accountId } : null
  return summary.profileId !== '' ? { kind: 'profile', id: summary.profileId } : null
}
