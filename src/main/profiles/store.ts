import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import {
  ACCOUNT_PROVIDERS,
  type AccountProvider,
  CODEX_MODES,
  COPILOT_MODES,
  PERMISSION_MODES,
  SHARED_ITEMS,
  type Account,
  type AccountId,
  type LocalEndpoint,
  type NewAccount,
  type NewProfile,
  type Profile,
  type ProfileId,
  type SharedItem
} from '../../shared/contracts'
import { browserModeOf } from '../../shared/browser'
import { currentToolName } from '../../shared/oldNames'
import { providerOf } from '../../shared/provider'
import { normalizeBaseUrl, validateLocalEndpoint } from '../local/endpoint'
import { mapLegacy, type LegacyOption } from '../platform/legacyPath'
import { log } from '../platform/log'
import { paths } from '../platform/paths'
import { renameWithRetry } from '../platform/renameRetry'
import { currentLegacy } from '../platform/startMove'
import { isGrantableTool } from '../sessions/toolGrants'
import { applyLinks, inspectPath, planLinks } from './links'
import { migrateV1, type StoredProfile, type V1Document, type V2Document } from './migrateV1'

/** Normalizes an address; anything that is not text or not an address is left for `validateLocalEndpoint` to refuse with the address text. */
function tryNormalize(baseUrl: string): string {
  try {
    return normalizeBaseUrl(baseUrl)
  } catch {
    return baseUrl
  }
}

/** A problem the user can fix; the message is shown as is. */
export class ProfileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProfileError'
  }
}

/** What `updateAccount` accepts: the label plus the auth fields the auth monitor writes back. */
export type AccountChanges = Partial<Pick<NewAccount, 'label'>> &
  Partial<Pick<Account, 'lastAccountEmail' | 'lastAuthState' | 'lastAuthCheckedAt' | 'pendingAccountChange'>> &
  Partial<Pick<Account, 'nestWithoutAsking' | 'lastLocalCheck'>> & {
    /** Slice 186a (B2.1): a local account's address, token and context window. A key `model` is refused: the model is fixed. */
    local?: Partial<LocalEndpoint>
  }

/** What `update` accepts: the editable fields. Auth state lives on the account now (decision 62). */
export type ProfileChanges = Partial<NewProfile> & Partial<Pick<Profile, 'cleanupOfferedAt'>>

export interface ProfileStoreOptions {
  /** Environment used to resolve DOZER_HOME for new config dirs. Defaults to process.env. */
  env?: NodeJS.ProcessEnv
  /** Writes the temp file of an atomic save. Tests inject a failing one to simulate a crash. */
  writeTemp?: (path: string, data: string) => void
  /** The setup source (decision 65). Defaults to `~/.claude`; tests never name the real folder. */
  sourceDir?: string
  /** Decision 2201: the old and the new data folder. Defaults to `currentLegacy(env)`, which is none in a test copy without an old folder. */
  legacy?: LegacyOption
}

const COLOR = /^#[0-9a-fA-F]{6}$/
const NAME_MAX = 40
const MCP_NAME_MAX = 200
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * Decisions 46 and 62: accounts and profiles live in one JSON file (`profiles.json`, version 2). Writes are atomic
 * (temp file + rename). A version 1 file (decision 66) is migrated on load and saved once.
 */
export class ProfileStore {
  private data: V2Document

  constructor(
    private readonly file: string = paths.profilesFile(),
    private readonly options: ProfileStoreOptions = {}
  ) {
    this.data = this.load()
    this.rewriteLegacyPaths()
  }

  /**
   * Decision 2201 (narrows 2137): an account made before the move still stores its folder under the old data folder. While that is the
   * link to the new one, the stored path becomes the new path, saved once. A Claude login is keyed to the path, so those accounts sign in
   * again; the login state is reset to unknown until the next check. Only the stored path changes: nothing is written into a config dir.
   */
  private rewriteLegacyPaths(): void {
    const legacy = 'legacy' in this.options ? this.options.legacy : currentLegacy(this.options.env ?? process.env)
    const moved: string[] = []
    for (const account of this.data.accounts) {
      const current = mapLegacy(account.configDir, legacy)
      if (current === account.configDir) continue
      account.configDir = current
      account.lastAuthState = 'unknown'
      account.lastAuthCheckedAt = null
      moved.push(account.id)
    }
    if (moved.length === 0) return
    this.save()
    log('info', 'profiles', 'account folders now stored under the new data folder', { accounts: moved.length })
  }

  /** Decision 65: `~/.claude`, the read-only setup source. */
  sourceDir(): string {
    return this.options.sourceDir ?? paths.defaultClaudeDir()
  }

  // ---- accounts ----

  listAccounts(): Account[] {
    return this.data.accounts.filter((a) => a.deletedAt === null).map((a) => ({ ...a }))
  }

  /** Every account id ever stored, deleted ones included: archive folders and sessions keep referring to them. */
  allAccountIds(): string[] {
    return this.data.accounts.map((a) => a.id)
  }

  getAccount(id: AccountId): Account | undefined {
    return this.listAccounts().find((a) => a.id === id)
  }

  createAccount(input: NewAccount): Account {
    return this.createAccounts([input])[0]!
  }

  /** Slice 186a (B3.5): all accounts are validated, then stored with one `persist`; when one is invalid or the save fails, none is stored. */
  createAccounts(inputs: NewAccount[]): Account[] {
    const made: Account[] = []
    const undo = (): void => {
      this.data.accounts.splice(this.data.accounts.length - made.length, made.length)
    }
    for (const input of inputs) {
      const id = randomUUID()
      const provider = input.provider ?? 'claude'
      const account: Account = {
        id,
        label: input.label.trim(),
        // Slice 66: a Codex account's folder is its CODEX_HOME; a Claude account's is its CLAUDE_CONFIG_DIR. A local model account (slice 186) has the Claude layout.
        configDir:
          provider === 'codex'
            ? paths.accountCodexHome(id, this.options.env)
            : provider === 'copilot'
              ? paths.accountCopilotHome(id, this.options.env)
              : paths.accountConfigDir(id, this.options.env),
        provider,
        ...(input.local ? { local: { ...input.local, baseUrl: tryNormalize(input.local.baseUrl) } } : {}),
        lastAccountEmail: null,
        lastAuthState: 'unknown',
        lastAuthCheckedAt: null,
        pendingAccountChange: null,
        createdAt: new Date().toISOString(),
        deletedAt: null
      }
      try {
        this.validateAccount(account)
      } catch (error) {
        undo()
        throw error
      }
      this.data.accounts.push(account)
      made.push(account)
    }
    this.persist(undo)
    // Empty and bare: `claude` (or `codex`) writes the login and the history here; Dozer writes nothing else (decisions 62, 63).
    for (const account of made) mkdirSync(account.configDir, { recursive: true })
    return made.map((a) => this.getAccount(a.id)!)
  }

  updateAccount(id: AccountId, changes: AccountChanges): Account {
    const index = this.data.accounts.findIndex((a) => a.id === id && a.deletedAt === null)
    if (index < 0) throw new ProfileError('This account no longer exists.')
    const previous = this.data.accounts[index]!
    const next: Account = { ...previous }
    if (changes.label !== undefined) next.label = changes.label.trim()
    if (changes.lastAccountEmail !== undefined) next.lastAccountEmail = changes.lastAccountEmail
    if (changes.lastAuthState !== undefined) next.lastAuthState = changes.lastAuthState
    if (changes.lastAuthCheckedAt !== undefined) next.lastAuthCheckedAt = changes.lastAuthCheckedAt
    if (changes.pendingAccountChange !== undefined) next.pendingAccountChange = changes.pendingAccountChange
    if (changes.nestWithoutAsking !== undefined) next.nestWithoutAsking = changes.nestWithoutAsking
    if (changes.lastLocalCheck !== undefined) next.lastLocalCheck = changes.lastLocalCheck
    if (changes.local !== undefined) {
      if (providerOf(previous) !== 'local' || !previous.local) throw new ProfileError('Only a local model account has an address and a token.')
      if ('model' in changes.local) throw new ProfileError('The model of a local account cannot change; add a new account.')
      const { baseUrl, token, contextWindow } = changes.local
      next.local = {
        ...previous.local,
        ...(baseUrl !== undefined ? { baseUrl: tryNormalize(baseUrl) } : {}),
        ...(token !== undefined ? { token } : {}),
        ...(contextWindow !== undefined ? { contextWindow } : {})
      }
    }
    this.validateAccount(next)
    this.data.accounts[index] = next
    this.persist(() => (this.data.accounts[index] = previous))
    return this.getAccount(id)!
  }

  /** Marks the account deleted. The caller (deleteAccount) moves the folder to the Trash; live profiles must be detached first. */
  markAccountDeleted(id: AccountId): void {
    const index = this.data.accounts.findIndex((a) => a.id === id && a.deletedAt === null)
    if (index < 0) return
    const attached = this.list().filter((p) => p.accountId === id)
    if (attached.length > 0) {
      throw new ProfileError(`${attached.map((p) => `"${p.name}"`).join(', ')} still ${attached.length === 1 ? 'uses' : 'use'} this account. Attach ${attached.length === 1 ? 'it' : 'them'} to another account or delete ${attached.length === 1 ? 'it' : 'them'} first.`)
    }
    const previous = this.data.accounts[index]!
    this.data.accounts[index] = { ...previous, deletedAt: new Date().toISOString() }
    this.persist(() => (this.data.accounts[index] = previous))
  }

  // ---- profiles ----

  list(): Profile[] {
    return this.data.profiles.filter((p) => p.deletedAt === null).map((p) => this.hydrate(p))
  }

  get(id: ProfileId): Profile | undefined {
    return this.list().find((p) => p.id === id)
  }

  create(input: NewProfile): Profile {
    const id = randomUUID()
    // Slice 186b (B6.1, B6.2, P3, P8, P9): a profile on a local model account starts lean: no shared items, no servers, no browser, no Dozer tools.
    const onLocal = this.providerOfAccountId(input.accountId ?? null) === 'local'
    const profile: StoredProfile = {
      id,
      name: input.name.trim(),
      color: input.color,
      icon: input.icon,
      accountId: input.accountId ?? null,
      // Decision 9: everything is shared from ~/.claude by default; items are turned off per profile.
      sharedItems: [...(input.sharedItems ?? (onLocal ? [] : SHARED_ITEMS))],
      mcpServerNames: normalizeServerNames(input.mcpServerNames ?? []),
      defaultModel: input.defaultModel ?? null,
      defaultPermissionMode: input.defaultPermissionMode ?? 'default',
      telemetryEnabled: input.telemetryEnabled ?? true,
      chromeEnabled: input.chromeEnabled ?? false, // slice 63, P1
      browserMode: input.browserMode ?? (onLocal ? 'no' : 'standard'), // slice 155, P1; slice 186b (P3)
      ...(onLocal ? { dozerTools: input.dozerTools ?? false } : input.dozerTools === false ? { dozerTools: false } : {}), // slice 186b (B6.1, P8): absent = on
      ...(onLocal && input.autoWithoutAsking === true ? { autoWithoutAsking: true } : {}), // slice 201: Local model accounts only, only when on
      createdAt: new Date().toISOString(),
      deletedAt: null
    }
    this.setCodexDefaults(profile, input)
    this.setCopilotDefaults(profile, input)
    this.validateProfile(profile)
    this.data.profiles.push(profile)
    this.persist(() => this.data.profiles.pop())
    return this.get(id)!
  }

  update(id: ProfileId, changes: ProfileChanges): Profile {
    const index = this.data.profiles.findIndex((p) => p.id === id && p.deletedAt === null)
    if (index < 0) throw new ProfileError('This profile no longer exists.')
    const previous = this.data.profiles[index]!
    const next: StoredProfile = { ...previous, sharedItems: [...previous.sharedItems], mcpServerNames: [...previous.mcpServerNames] }
    if (changes.name !== undefined) next.name = changes.name.trim()
    if (changes.color !== undefined) next.color = changes.color
    if (changes.icon !== undefined) next.icon = changes.icon
    if (changes.accountId !== undefined) next.accountId = changes.accountId
    if (changes.sharedItems !== undefined) next.sharedItems = [...changes.sharedItems]
    if (changes.mcpServerNames !== undefined) next.mcpServerNames = normalizeServerNames(changes.mcpServerNames)
    if (changes.defaultModel !== undefined) next.defaultModel = changes.defaultModel
    if (changes.defaultPermissionMode !== undefined) next.defaultPermissionMode = changes.defaultPermissionMode
    if (changes.defaultCodexMode !== undefined) next.defaultCodexMode = changes.defaultCodexMode
    if (changes.defaultCopilotMode !== undefined) next.defaultCopilotMode = changes.defaultCopilotMode
    if (changes.defaultEffort !== undefined) next.defaultEffort = changes.defaultEffort
    if (changes.telemetryEnabled !== undefined) next.telemetryEnabled = changes.telemetryEnabled
    if (changes.chromeEnabled !== undefined) next.chromeEnabled = changes.chromeEnabled
    if (changes.browserMode !== undefined) next.browserMode = changes.browserMode
    if (changes.dozerTools !== undefined) next.dozerTools = changes.dozerTools // slice 186b (B6.1)
    if (changes.autoWithoutAsking !== undefined) next.autoWithoutAsking = changes.autoWithoutAsking // slice 201
    if (changes.cleanupOfferedAt !== undefined) next.cleanupOfferedAt = changes.cleanupOfferedAt
    // `shareFromId` is accepted and ignored: items come from ~/.claude only (decision 62/63).
    this.applyProviderMove(previous, next, changes)
    if (this.providerOfAccountId(next.accountId) !== 'local' || next.autoWithoutAsking !== true) delete next.autoWithoutAsking // slice 201: only on, only on a Local model account
    this.validateProfile(next)
    this.data.profiles[index] = next
    this.persist(() => (this.data.profiles[index] = previous))
    return this.get(id)!
  }

  markDeleted(id: ProfileId): void {
    const index = this.data.profiles.findIndex((p) => p.id === id && p.deletedAt === null)
    if (index < 0) return
    const previous = this.data.profiles[index]!
    this.data.profiles[index] = { ...previous, deletedAt: new Date().toISOString() }
    this.persist(() => (this.data.profiles[index] = previous))
  }

  /** Writes the whole document: temp file first, then rename over the real one. */
  save(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp`
    // Slice 186a (P-A2): 0600, since profiles.json now holds the token of a local model account in plain text (the spec's "0600 as today" was not true: it was 0644).
    const write = this.options.writeTemp ?? ((path: string, data: string) => writeFileSync(path, data, { mode: 0o600 }))
    write(temp, JSON.stringify(this.data, null, 2) + '\n')
    // A stale temp file keeps its old mode (the `mode` of writeFileSync only applies to a new file): make it 0600 before it replaces profiles.json.
    if (process.platform !== 'win32' && existsSync(temp)) chmodSync(temp, 0o600)
    renameWithRetry(temp, this.file)
  }

  private persist(rollback: () => unknown): void {
    try {
      this.save()
    } catch (error) {
      rollback()
      throw error
    }
  }

  /** The `Profile` the rest of the app sees: config dir and auth fields come from the attached account (compatibility for older callers). */
  private hydrate(p: StoredProfile): Profile {
    const account = p.accountId ? this.data.accounts.find((a) => a.id === p.accountId && a.deletedAt === null) : undefined
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      icon: p.icon,
      configDir: account?.configDir ?? '',
      isDefault: false,
      shareFromId: null,
      sharedItems: [...p.sharedItems],
      defaultModel: p.defaultModel,
      defaultPermissionMode: p.defaultPermissionMode,
      ...(this.providerOfAccountId(p.accountId) === 'codex' ? { defaultCodexMode: p.defaultCodexMode ?? 'workspace', defaultEffort: p.defaultEffort ?? null } : {}), // slice 68b (B13)
      ...(this.providerOfAccountId(p.accountId) === 'copilot' ? { defaultCopilotMode: p.defaultCopilotMode ?? 'ask', defaultEffort: p.defaultEffort ?? null } : {}), // slice 74b (B11.4)
      telemetryEnabled: p.telemetryEnabled,
      chromeEnabled: p.chromeEnabled ?? false,
      browserMode: browserModeOf(p), // slice 155
      ...(p.dozerTools !== undefined ? { dozerTools: p.dozerTools } : {}), // slice 186b (B6.1)
      ...(p.autoWithoutAsking === true ? { autoWithoutAsking: true } : {}), // slice 201
      lastAccountEmail: account?.lastAccountEmail ?? null,
      lastAuthState: account?.lastAuthState ?? 'unknown',
      lastAuthCheckedAt: account?.lastAuthCheckedAt ?? null,
      pendingAccountChange: account?.pendingAccountChange ?? null,
      cleanupOfferedAt: p.cleanupOfferedAt ?? null,
      sessionsAllowed: true,
      accountId: p.accountId,
      mcpServerNames: [...p.mcpServerNames],
      createdAt: p.createdAt,
      deletedAt: p.deletedAt
    }
  }

  private load(): V2Document {
    if (!existsSync(this.file)) return { version: 2, accounts: [], profiles: [] }
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      throw new ProfileError(`The profiles file ${this.file} cannot be read. It was left as it is; fix or move it and restart.`)
    }
    const doc = parsed as { version?: unknown; profiles?: unknown; accounts?: unknown } | null
    if (doc && doc.version === 2 && Array.isArray(doc.profiles) && Array.isArray(doc.accounts)) {
      const profiles = doc.profiles as StoredProfile[]
      // Slice 155 (P6): the legacy switch becomes a mode in memory; the file is left as it is until the next save, which writes browserMode only.
      for (const p of profiles) {
        p.browserMode = browserModeOf(p)
        delete p.browserEnabled
        // Slice 190e (P3): the switch of the Claunes tools was stored as `claunesTools`; it is `dozerTools` now. In memory only, like the line above.
        const oldSwitch = (p as unknown as Record<string, unknown>)['claunesTools']
        if (oldSwitch !== undefined) {
          if (p.dozerTools === undefined && typeof oldSwitch === 'boolean') p.dozerTools = oldSwitch
          delete (p as unknown as Record<string, unknown>)['claunesTools']
        }
      }
      // Slice 190e (P3): a stored grant of the browser tools names the old server (`mcp__claunes-browser__x`); it is read as `mcp__dozer-browser__x`.
      for (const a of doc.accounts as Account[]) {
        if (a.alwaysAllowedTools !== undefined) a.alwaysAllowedTools = [...new Set(a.alwaysAllowedTools.map(currentToolName))]
      }
      return { version: 2, accounts: doc.accounts as Account[], profiles }
    }
    if (doc && doc.version === 1 && Array.isArray(doc.profiles)) return this.migrate(doc as V1Document)
    throw new ProfileError(`The profiles file ${this.file} has an unknown format. It was left as it is.`)
  }

  /**
   * Decision 66. The symlinks the old model made inside the config dirs are removed first (symlinks only, through the
   * same rule the old delete used), then version 2 is saved. A crash in between leaves the v1 file, which migrates again.
   */
  private migrate(v1: V1Document): V2Document {
    const { doc, unlinkIn } = migrateV1(v1)
    for (const configDir of unlinkIn) {
      for (const result of applyLinks(planLinks(configDir, null, [], inspectPath))) {
        if (result.outcome === 'skipped') log('warn', 'profiles', `migration: could not unlink ${result.action.item}`, { reason: result.reason })
      }
    }
    this.data = doc
    this.save()
    log('info', 'profiles', 'profiles.json migrated to version 2', { accounts: doc.accounts.length, profiles: doc.profiles.length })
    return doc
  }

  private providerOfAccountId(accountId: AccountId | null): AccountProvider {
    return providerOf(this.data.accounts.find((a) => a.id === accountId && a.deletedAt === null))
  }

  /**
   * Decision 646, slice 68b (B13): Codex has no Claude mode, so a profile on a Codex account always stores `default` there. Its own defaults
   * (model, effort, Codex mode) are the values given; a Claude account has no Codex defaults.
   */
  private setCodexDefaults(profile: StoredProfile, values: { defaultCodexMode?: StoredProfile['defaultCodexMode']; defaultEffort?: string | null }): void {
    if (this.providerOfAccountId(profile.accountId) !== 'codex') {
      delete profile.defaultCodexMode
      delete profile.defaultEffort
      return
    }
    profile.defaultPermissionMode = 'default'
    profile.defaultCodexMode = values.defaultCodexMode ?? 'workspace'
    profile.defaultEffort = values.defaultEffort ?? null
  }

  /**
   * Slice 74b (B11.4, P9): a profile on a Copilot account stores its model, effort and Copilot mode (the values given; mode `ask` and no effort
   * when none is); the Claude mode is always `default`. A Claude or Codex account has no Copilot mode.
   */
  private setCopilotDefaults(profile: StoredProfile, values: { defaultCopilotMode?: StoredProfile['defaultCopilotMode']; defaultEffort?: string | null }): void {
    if (this.providerOfAccountId(profile.accountId) !== 'copilot') {
      delete profile.defaultCopilotMode
      return
    }
    profile.defaultPermissionMode = 'default'
    profile.defaultCopilotMode = values.defaultCopilotMode ?? 'ask'
    profile.defaultEffort = values.defaultEffort ?? null
  }

  /**
   * B13.2: a Claude model means nothing to Codex, so a profile that MOVES to a Codex account starts again (no model, no effort, mode
   * `workspace`). A profile that stays on a Codex account keeps what it has and what the update names. Leaving Codex clears effort and
   * Codex mode and stores the model and the Claude mode the same update names (decision 646, unchanged).
   */
  private applyProviderMove(previous: StoredProfile, next: StoredProfile, changes: ProfileChanges): void {
    const was = this.providerOfAccountId(previous.accountId)
    const now = this.providerOfAccountId(next.accountId)
    // Slice 186b (B6.1): leaving a local account deletes the switch (absent = on).
    if (was === 'local' && now !== 'local') delete next.dozerTools
    // Decision 646, slice 74b (B11.4, P14): a profile that MOVES to a Copilot account starts again (no model, no effort, mode `ask`); one that
    // stays keeps what it has and what the update names. A Codex mode means nothing there.
    if (now === 'copilot') {
      delete next.defaultCodexMode
      if (was !== 'copilot') {
        next.defaultModel = null
        next.defaultEffort = null
        next.defaultCopilotMode = 'ask'
      }
      this.setCopilotDefaults(next, next)
      return
    }
    if (now === 'codex') {
      delete next.defaultCopilotMode
      if (was !== 'codex') {
        next.defaultModel = null
        next.defaultEffort = null
        next.defaultCodexMode = 'workspace'
      }
      this.setCodexDefaults(next, next)
      return
    }
    delete next.defaultCodexMode
    delete next.defaultEffort
    delete next.defaultCopilotMode
    if (was === 'codex' || was === 'copilot') {
      next.defaultModel = changes.defaultModel ?? null
      next.defaultPermissionMode = changes.defaultPermissionMode ?? 'default'
    }
    // Slice 186b (B6.1, B6.2, decision 646): a profile that MOVES to a local account loses its model (the account runs one) and gets Dozer tools off; shared items, servers and the browser stay as they are.
    if (now === 'local' && was !== 'local') {
      next.defaultModel = null
      next.dozerTools = false
    }
  }

  /** Slice 111 (B10): adds a connector tool to the account's always allowed list (idempotent, sorted A-Z by raw name). */
  addAlwaysAllowedTool(id: AccountId, toolName: string): Account {
    const account = this.data.accounts.find((a) => a.id === id && a.deletedAt === null)
    if (!account) throw new ProfileError('This account no longer exists.')
    const current = account.alwaysAllowedTools ?? []
    if (current.includes(toolName)) return this.getAccount(id)!
    return this.setAlwaysAllowedTools(id, [...current, toolName].sort((a, b) => a.localeCompare(b)))
  }

  /** Slice 111 (B10): removes a tool from the list; an absent name is a no-op. An empty list is stored as the field removed. */
  removeAlwaysAllowedTool(id: AccountId, toolName: string): Account {
    const account = this.data.accounts.find((a) => a.id === id && a.deletedAt === null)
    if (!account) throw new ProfileError('This account no longer exists.')
    const current = account.alwaysAllowedTools ?? []
    if (!current.includes(toolName)) return this.getAccount(id)!
    return this.setAlwaysAllowedTools(id, current.filter((t) => t !== toolName))
  }

  /** Slice 262a (B1.2): the accounts whose sessions may start and message on account `id` without a card. An empty list is stored as the field removed. */
  setAllowedFrom(id: AccountId, fromId: AccountId, on: boolean): Account {
    const live = (accountId: AccountId): boolean => this.data.accounts.some((a) => a.id === accountId && a.deletedAt === null)
    const index = this.data.accounts.findIndex((a) => a.id === id && a.deletedAt === null)
    if (index < 0) throw new ProfileError('This account no longer exists.')
    if (fromId === id) throw new ProfileError('An account cannot allow itself.')
    if (on && !live(fromId)) throw new ProfileError('This account no longer exists.')
    const previous = this.data.accounts[index]!
    const kept = (previous.allowedFromAccounts ?? []).filter(live) // P15.4: ids of gone accounts are dropped at the next save
    const list = on ? (kept.includes(fromId) ? kept : [...kept, fromId]) : kept.filter((a) => a !== fromId)
    const next: Account = { ...previous }
    if (list.length > 0) next.allowedFromAccounts = list
    else delete next.allowedFromAccounts
    this.validateAccount(next)
    this.data.accounts[index] = next
    this.persist(() => (this.data.accounts[index] = previous))
    return this.getAccount(id)!
  }

  private setAlwaysAllowedTools(id: AccountId, tools: string[]): Account {
    const index = this.data.accounts.findIndex((a) => a.id === id && a.deletedAt === null)
    const previous = this.data.accounts[index]!
    const next: Account = { ...previous }
    if (tools.length > 0) next.alwaysAllowedTools = tools
    else delete next.alwaysAllowedTools
    this.validateAccount(next)
    this.data.accounts[index] = next
    this.persist(() => (this.data.accounts[index] = previous))
    return this.getAccount(id)!
  }

  private validateAccount(account: Account): void {
    if (account.provider !== undefined && !(ACCOUNT_PROVIDERS as readonly string[]).includes(account.provider)) throw new ProfileError('Unknown account type.')
    if (account.provider === 'local') {
      if (!account.local) throw new ProfileError('A local model account needs an address and a model.')
      validateLocalEndpoint(account.local)
    } else if (account.local !== undefined) {
      throw new ProfileError('Only a local model account has an address and a token.')
    }
    const label = account.label
    if (label.length < 1 || label.length > NAME_MAX) throw new ProfileError(`An account label needs 1 to ${NAME_MAX} characters.`)
    const tools = account.alwaysAllowedTools ?? []
    if (tools.length > 500) throw new ProfileError('An account can always allow at most 500 tools.')
    if (tools.some((tool) => !isGrantableTool(tool))) throw new ProfileError('Only connector tools (mcp__...) can be always allowed.')
    const others = this.data.accounts.filter((a) => a.deletedAt === null && a.id !== account.id)
    if (others.some((a) => a.label.toLowerCase() === label.toLowerCase())) throw new ProfileError(`An account called "${label}" already exists.`)
  }

  private validateProfile(profile: StoredProfile): void {
    const name = profile.name
    if (name.length < 1 || name.length > NAME_MAX) throw new ProfileError(`A profile name needs 1 to ${NAME_MAX} characters.`)
    const others = this.data.profiles.filter((p) => p.deletedAt === null && p.id !== profile.id)
    if (others.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new ProfileError(`A profile called "${name}" already exists.`)
    if (!COLOR.test(profile.color)) throw new ProfileError('The color must look like #336699.')
    if ([...segmenter.segment(profile.icon)].length !== 1) throw new ProfileError('The icon must be one emoji or one letter.')
    if (!(PERMISSION_MODES as readonly string[]).includes(profile.defaultPermissionMode)) throw new ProfileError('Unknown permission mode.')
    if (profile.defaultCodexMode !== undefined && !(CODEX_MODES as readonly string[]).includes(profile.defaultCodexMode)) throw new ProfileError('Unknown Codex mode.')
    if (profile.defaultCopilotMode !== undefined && !(COPILOT_MODES as readonly string[]).includes(profile.defaultCopilotMode)) throw new ProfileError('Unknown Copilot mode.')
    for (const item of profile.sharedItems) {
      if (!(SHARED_ITEMS as readonly string[]).includes(item as SharedItem)) throw new ProfileError(`"${String(item)}" cannot be shared.`)
    }
    if (profile.accountId !== null && !this.data.accounts.some((a) => a.id === profile.accountId && a.deletedAt === null)) {
      throw new ProfileError('The account of this profile does not exist.')
    }
  }
}

/** Trimmed, unique, non-empty strings of a bounded length; anything else is a validation error (the renderer is untrusted). */
function normalizeServerNames(names: unknown): string[] {
  if (!Array.isArray(names)) throw new ProfileError('MCP servers must be a list of names.')
  const out: string[] = []
  for (const raw of names) {
    if (typeof raw !== 'string') throw new ProfileError('An MCP server name must be text.')
    const name = raw.trim()
    if (name.length < 1 || name.length > MCP_NAME_MAX) throw new ProfileError(`An MCP server name needs 1 to ${MCP_NAME_MAX} characters.`)
    if (!out.includes(name)) out.push(name)
  }
  return out
}
