import type { Account, BrowserMode, Profile, SharedItem } from '../../shared/contracts'
import { SHARED_ITEMS } from '../../shared/contracts'

/** What `profiles.json` held before decision 62: a profile was a config dir with its own login. */
export interface V1Document {
  version: 1
  profiles: Array<Profile & { sessionsAllowed?: boolean }>
}

/** What the store keeps on disk for a profile in v2 (the config dir and the auth fields live on the account). */
export interface StoredProfile {
  id: string
  name: string
  color: string
  icon: string
  accountId: string | null
  sharedItems: SharedItem[]
  mcpServerNames: string[]
  defaultModel: string | null
  defaultPermissionMode: Profile['defaultPermissionMode']
  /** Slice 68b (B13): Codex profiles only; absent in a file written before it. */
  defaultCodexMode?: Profile['defaultCodexMode']
  defaultEffort?: string | null
  /** Slice 74b (B11.4): Copilot profiles only; absent in a file written before it. */
  defaultCopilotMode?: Profile['defaultCopilotMode']
  telemetryEnabled: boolean
  /** Slice 63: absent in a file written before it; reads as off. */
  chromeEnabled?: boolean
  /** Slice 155 (P1, P6): the built-in browser. `load()` fills it from `browserEnabled` when it is absent. */
  browserMode?: BrowserMode
  /** Slice 186 (P8): false = no Dozer guide and no link tools; absent = on. */
  dozerTools?: boolean
  /** Slice 201: Local model accounts only; absent = off. */
  autoWithoutAsking?: boolean
  /** Slice 112, legacy: only read (by `load()`), never written. */
  browserEnabled?: boolean
  cleanupOfferedAt?: string | null
  createdAt: string
  deletedAt: string | null
}

export interface V2Document {
  version: 2
  accounts: Account[]
  profiles: StoredProfile[]
}

export interface MigrationResult {
  doc: V2Document
  /** Config dirs that held links made by the old model; the caller removes the symlinks (and only symlinks) in them. */
  unlinkIn: string[]
}

/**
 * Decision 66, pure. Every live non-default profile becomes one account that KEEPS the profile's id, config dir, login
 * and transcripts, plus the same profile attached to it. The old default profile record (`~/.claude`) and deleted
 * profiles are dropped. Keeping the id keeps the archive folder `<archive>/<id>` and the session rows valid.
 * Items a profile shared from `~/.claude` stay selected; items it shared from another Dozer profile are not
 * carried over (the source is `~/.claude` now), nor is the chain.
 */
export function migrateV1(doc: V1Document): MigrationResult {
  const defaultIds = new Set(doc.profiles.filter((p) => p.isDefault).map((p) => p.id))
  const accounts: Account[] = []
  const profiles: StoredProfile[] = []
  const unlinkIn: string[] = []
  for (const p of doc.profiles) {
    if (p.isDefault || p.deletedAt !== null) continue
    accounts.push({
      id: p.id,
      label: p.name,
      configDir: p.configDir,
      lastAccountEmail: p.lastAccountEmail ?? null,
      lastAuthState: p.lastAuthState ?? 'unknown',
      lastAuthCheckedAt: p.lastAuthCheckedAt ?? null,
      pendingAccountChange: p.pendingAccountChange ?? null,
      createdAt: p.createdAt,
      deletedAt: null
    })
    const fromSource = p.shareFromId !== null && defaultIds.has(p.shareFromId)
    profiles.push({
      id: p.id,
      name: p.name,
      color: p.color,
      icon: p.icon,
      accountId: p.id,
      sharedItems: fromSource ? (p.sharedItems ?? []).filter((i) => (SHARED_ITEMS as readonly string[]).includes(i)) : [],
      mcpServerNames: [],
      defaultModel: p.defaultModel ?? null,
      defaultPermissionMode: p.defaultPermissionMode,
      telemetryEnabled: p.telemetryEnabled,
      cleanupOfferedAt: p.cleanupOfferedAt ?? null,
      createdAt: p.createdAt,
      deletedAt: null
    })
    unlinkIn.push(p.configDir)
  }
  return { doc: { version: 2, accounts, profiles }, unlinkIn }
}
