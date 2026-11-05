import type { Profile } from './contracts'

/**
 * Decision 60: `~/.claude` is shared by the terminal `claude` (login managed by clauth, which rotates it) and Claude Desktop's Code tab. Claunes uses it as a SOURCE only:
 * share-from source, MCP drift source, archive root (read-only). It never starts a session on it, never runs
 * `claude auth` for it, never syncs MCP servers into it and never applies the cleanupPeriodDays offer to it.
 */

export const SOURCE_PROFILE_NAME = '~/.claude'
export const SOURCE_PROFILE_ICON = '~'
export const SOURCE_PROFILE_COLOR = '#8a8a8a'

/** Names the default profile had before decision 60. Only these are renamed; a name the user chose is kept. */
export const LEGACY_DEFAULT_NAMES = ['Dynex', 'Dynex (default)'] as const

/** Absent means true, so older profiles.json files stay valid. */
export function isSourceOnly(profile: Pick<Profile, 'sessionsAllowed'>): boolean {
  return profile.sessionsAllowed === false
}

/** The text of every refusal, so main and renderer say the same thing. */
export function sourceOnlyMessage(profileName: string, what: 'sessions' | 'login' | 'mcp' | 'cleanup'): string {
  const base = `"${profileName}" is a source-only profile: its folder is shared by your terminal claude (login managed by clauth) and Claude Desktop's Code tab (its own login).`
  switch (what) {
    case 'sessions':
      return `${base} Claunes does not start, resume or send to sessions on it. Use a Claunes profile instead, or resume it in the terminal or Claude Desktop.`
    case 'login':
      return `${base} Claunes does not check, log in or log out its account.`
    case 'mcp':
      return `${base} Claunes does not add MCP servers to it; it only reads them.`
    case 'cleanup':
      return `${base} Claunes does not change its settings.`
  }
}

export const SOURCE_CARD_TEXT =
  "Shared by your terminal `claude` (login managed by clauth) and Claude Desktop's Code tab (its own login). Claunes uses this folder for shared skills, settings and MCP servers, and archives its history, but never runs sessions or logins here."

export const RESUME_IN_TERMINAL_REASON = 'Resume it in the terminal or Claude Desktop'

/** What `ensureDefault` changes on an existing default profile, or null when there is nothing to change (pure). */
export type DefaultMigration = Partial<Pick<Profile, 'name' | 'color' | 'icon' | 'sessionsAllowed' | 'lastAuthState' | 'lastAccountEmail' | 'lastAuthCheckedAt' | 'pendingAccountChange'>>

/**
 * Decision 60 at startup. A default profile still called "Dynex" or "Dynex (default)" becomes Terminal with the new
 * icon and color; its id stays. A name the user chose is kept. Every default profile becomes source-only, and the
 * account state it stored (it described a login Claunes no longer owns) is reset, so it can never sit in Needs me.
 */
export function migrateDefaultProfile(profile: Pick<Profile, 'name' | 'sessionsAllowed' | 'lastAuthState' | 'lastAccountEmail' | 'lastAuthCheckedAt' | 'pendingAccountChange'>): DefaultMigration | null {
  const changes: DefaultMigration = {}
  if ((LEGACY_DEFAULT_NAMES as readonly string[]).includes(profile.name)) {
    changes.name = SOURCE_PROFILE_NAME
    changes.color = SOURCE_PROFILE_COLOR
    changes.icon = SOURCE_PROFILE_ICON
  }
  if (profile.sessionsAllowed !== false) changes.sessionsAllowed = false
  if (profile.lastAuthState !== 'unknown') changes.lastAuthState = 'unknown'
  if (profile.lastAccountEmail !== null) changes.lastAccountEmail = null
  if (profile.lastAuthCheckedAt !== null) changes.lastAuthCheckedAt = null
  if (profile.pendingAccountChange) changes.pendingAccountChange = null
  return Object.keys(changes).length === 0 ? null : changes
}
