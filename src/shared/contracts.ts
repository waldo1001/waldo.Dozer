/**
 * Types shared by main, preload and renderer. Slices EXTEND these (add fields, add union members,
 * add channels); they never rename or remove what is here, because other slices depend on it.
 */

export type ProfileId = string
export type SessionId = string
export type IsoDate = string

// Decision 11: items a profile can link from its share-from profile. Login data is never linked.
export const SHARED_ITEMS = ['skills', 'agents', 'commands', 'CLAUDE.md', 'plugins', 'settings.json'] as const
export type SharedItem = (typeof SHARED_ITEMS)[number]

// Verified against SDK 0.3.318 (docs/SDK-FACTS.md, "Permission modes").
export const PERMISSION_MODES = ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions'] as const
export type PermissionMode = (typeof PERMISSION_MODES)[number]

export type AuthState = 'unknown' | 'checking' | 'logged_in' | 'needs_login' | 'error'

/**
 * Decision 40, slice 05 (add-only): the account behind a profile changed (for example `clauth switch` repointed
 * ~/.claude). Kept on the profile until the user acknowledges it, because `AccountStatus.accountChanged` alone is true
 * only on the first check that sees the change.
 */
export interface PendingAccountChange {
  from: string
  to: string
  since: IsoDate
}

/** Decision 62: one Claude login (one subscription) in its own config dir. */
export type AccountId = string

export interface Account {
  id: AccountId
  /** User's label, e.g. the account name. Never hardcoded in the app (decision 61). */
  label: string
  /** CLAUDE_CONFIG_DIR of every session of this account: login, transcripts, .claude.json. Claunes never links anything into it. */
  configDir: string
  lastAccountEmail: string | null
  lastAuthState: AuthState
  lastAuthCheckedAt: IsoDate | null
  pendingAccountChange?: PendingAccountChange | null
  createdAt: IsoDate
  deletedAt: IsoDate | null
}

export type NewAccount = Pick<Account, 'label'>

/** Decision 63: a user-scope MCP server a profile can select, read from `~/.claude.json` or `~/.claude/.claude.json`. Values never leave main. */
export interface McpServerOption {
  name: string
  source: string
  transport: 'stdio' | 'http' | 'sse' | 'other'
  hasSecrets: boolean
}

export interface Profile {
  id: ProfileId
  name: string
  /** CSS color, e.g. "#d97757". */
  color: string
  /** One emoji or one letter. */
  icon: string
  /** Absolute path passed as CLAUDE_CONFIG_DIR. Decision 41: the `~/.claude` profile uses that folder itself. */
  configDir: string
  /** Decision 10: the ~/.claude profile. Cannot be deleted. */
  isDefault: boolean
  /** Decision 11: profile whose items this one links to, or null. Chains are not allowed. */
  shareFromId: ProfileId | null
  sharedItems: SharedItem[]
  /** Decision 13: per-profile defaults, passed per session. null = Claude Code's own default. */
  defaultModel: string | null
  defaultPermissionMode: PermissionMode
  /** Decision 39: false passes a session-level override that silences telemetry export. */
  telemetryEnabled: boolean
  lastAccountEmail: string | null
  lastAuthState: AuthState
  lastAuthCheckedAt: IsoDate | null
  /** Slice 05 (add-only, optional so older profiles.json files and literals stay valid): null/absent = nothing to confirm. */
  pendingAccountChange?: PendingAccountChange | null
  /** Slice 11 (add-only, optional): when the one-time `cleanupPeriodDays` offer (decision 31) was answered for this profile. */
  cleanupOfferedAt?: IsoDate | null
  /**
   * Decision 60 (add-only, optional on disk, absent = true): false marks a SOURCE-ONLY profile, the Terminal profile on
   * `~/.claude`. Claunes never starts, resumes or sends to a session on it and never runs `claude auth` for it. Use
   * `isSourceOnly()` from `shared/sourceOnly`. Set by the profile store only; the renderer cannot change it.
   */
  sessionsAllowed?: boolean
  /** Decision 62: the account whose login every session of this profile uses. null only for a profile not yet attached. */
  accountId?: AccountId | null
  /** Decision 63: user-scope MCP servers (by name, see McpServerOption) passed to each session of this profile. */
  mcpServerNames?: string[]
  createdAt: IsoDate
  deletedAt: IsoDate | null
}

export type NewProfile = Pick<Profile, 'name' | 'color' | 'icon'> &
  Partial<Pick<Profile, 'shareFromId' | 'sharedItems' | 'defaultModel' | 'defaultPermissionMode' | 'telemetryEnabled' | 'accountId' | 'mcpServerNames'>>

export interface AccountStatus {
  state: AuthState
  /** From `claude auth status --json`; present when logged in. */
  email: string | null
  organization: string | null
  subscriptionType: string | null
  checkedAt: IsoDate
  /** Decision 40: true when the email differs from the one stored on the profile. Sticky since slice 05: stays true until `auth.acknowledgeAccountChange`. */
  accountChanged: boolean
  /** Health-check warnings, e.g. an apiKeyHelper in shared settings (docs/SDK-FACTS.md, "Auth precedence"). */
  warnings: string[]
}

export type SessionStatus = 'working' | 'waiting' | 'idle' | 'error' | 'interrupted' | 'done'
export type WaitingKind = 'permission' | 'question'
export type SessionOrigin = 'claunes' | 'external' | 'import'
export type TitleSource = 'first_message' | 'generated' | 'manual'

export interface SessionSummary {
  id: SessionId
  profileId: ProfileId
  /** Decision 62: the account the session ran under (its transcript lives in that account's config dir). */
  accountId?: AccountId | null
  projectPath: string
  title: string
  titleSource: TitleSource
  origin: SessionOrigin
  status: SessionStatus
  waitingKind: WaitingKind | null
  /** Decision 20: a finished turn the user has not opened yet. */
  unread: boolean
  /** Set when the session entered `waiting` or finished unread; null otherwise. Needs me sorts on it, oldest first. */
  needsMeSince: IsoDate | null
  model: string | null
  permissionMode: PermissionMode
  startedAt: IsoDate
  endedAt: IsoDate | null
  turns: number
}

/** Slice 12 (add-only): one selectable model. `value` is what `setModel` and `Options.model` take. */
export interface ModelChoice {
  value: string
  displayName: string
  description: string
}

/**
 * Slice 12 (add-only): the models a picker offers. `source` is `sdk` once a session of the profile has asked
 * `Query.supportedModels()`, `fallback` for the static list before that (then `note` says so).
 */
export interface ModelList {
  models: ModelChoice[]
  source: 'sdk' | 'fallback'
  note: string | null
}

export interface NewSessionRequest {
  profileId: ProfileId
  projectPath: string
  firstMessage: string
  attachments?: string[]
  model?: string
  permissionMode?: PermissionMode
  /** Resume an existing Claude Code session id under the same profile. */
  resumeSessionId?: SessionId
  /** Slice 14b (add-only): with `resumeSessionId`, the account that owns the transcript (an archive hit's account). The session's own stored account wins. */
  accountId?: AccountId
}

/** A tool call that needs the user: a permission or, when toolName is "AskUserQuestion", a question. */
export interface PermissionRequest {
  id: string
  sessionId: SessionId
  toolName: string
  input: Record<string, unknown>
  /** True when the SDK offered "always allow" rules for this call. */
  hasSuggestions: boolean
  blockedPath: string | null
  decisionReason: string | null
  createdAt: IsoDate
}

export type PermissionAnswer =
  | { kind: 'allow_once' }
  /** Decision 21: applies the SDK's suggested rules with destination "session" only. */
  | { kind: 'allow_session' }
  | { kind: 'deny'; note?: string }
  /** For AskUserQuestion: the tool input with the answers filled in. */
  | { kind: 'answer'; updatedInput: Record<string, unknown> }

/** Content shown in the chat, normalized from SDK messages. Extend with new `type`s; keep existing ones. */
export type ChatEvent =
  | { type: 'user_message'; id: string; text: string; attachments: string[]; at: IsoDate }
  /** `parentToolUseId` (slice 06, add-only): set on events from a subagent; render them inside that tool card, collapsed. */
  | { type: 'text_delta'; messageId: string; blockIndex: number; text: string; parentToolUseId?: string | null }
  | { type: 'thinking_delta'; messageId: string; blockIndex: number; text: string; parentToolUseId?: string | null }
  | { type: 'assistant_message'; messageId: string; blocks: ContentBlock[]; model: string; at: IsoDate; parentToolUseId?: string | null }
  | { type: 'tool_result'; toolUseId: string; content: string; isError: boolean; at: IsoDate; parentToolUseId?: string | null }
  | { type: 'permission_request'; request: PermissionRequest }
  | { type: 'permission_resolved'; requestId: string; answer: PermissionAnswer }
  | { type: 'status'; status: SessionStatus; waitingKind: WaitingKind | null; at: IsoDate }
  | { type: 'turn_result'; success: boolean; numTurns: number; costUsd: number; durationMs: number; errors: string[]; at: IsoDate }
  | { type: 'session_init'; claudeSessionId: SessionId; model: string; tools: string[]; claudeCodeVersion: string }
  | { type: 'notice'; level: 'info' | 'warning' | 'error'; text: string; at: IsoDate }

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }

export interface ArchiveSearchQuery {
  text: string
  profileIds?: ProfileId[]
  /** Slice 14a (add-only): archive filter by account. */
  accountIds?: AccountId[]
  projectPath?: string
  from?: IsoDate
  to?: IsoDate
  limit?: number
  offset?: number
}

export interface ArchiveHit {
  sessionId: SessionId
  profileId: ProfileId | null
  /** Slice 14a (add-only): the account whose config dir holds the transcript (an account id, or `claude-home` for `~/.claude`). */
  accountId?: AccountId | null
  projectPath: string
  title: string
  startedAt: IsoDate
  endedAt: IsoDate | null
  turns: number
  /** FTS snippet with the match marked by `[[` and `]]`. */
  snippet: string
  /** Decision 30: "mixed" for transcripts imported from before Claunes, where the account is unknown. */
  attribution: 'exact' | 'mixed'
  resumable: boolean
}

/** Slice 11, decision 31: a proposal to raise `cleanupPeriodDays` in the settings.json of a source profile. Nothing is written until Apply. */
export interface CleanupOffer {
  profileId: ProfileId
  profileName: string
  configDir: string
  /** The current value, or null when the key is absent (Claude Code then uses its default of 30 days). */
  currentDays: number | null
  proposedDays: number
}

/** Progress of the archive copy and index (`archive.status()` and the `archive:progress` event). */
export interface ArchiveProgress {
  importedFiles: number
  pendingFiles: number
  /** Slice 11 (add-only): the background import, files done of files found. Absent in older payloads. */
  copy?: { done: number; total: number }
  /** Slice 11 (add-only): transcripts waiting to be indexed or being indexed. */
  indexing?: number
}

export interface McpServerDrift {
  name: string
  /** Profile ids that have this server. */
  presentIn: ProfileId[]
  /** Profile ids that lack it. */
  missingIn: ProfileId[]
  /** Decision 14: true when env or headers hold values that look like secrets. The UI warns before copying. */
  hasSecrets: boolean
}

/** One place servers are read from: a live profile or the plain terminal's ~/.claude.json (id "terminal"). */
export interface McpSourceInfo {
  id: string
  label: string
  kind: 'profile' | 'terminal'
}

/** Outcome of copying one server into one profile. `message` never contains env values or headers. */
export interface McpSyncResult {
  profileId: ProfileId
  ok: boolean
  message: string
}

/**
 * The preload surface. Every method is `invoke` over one IPC channel named "<group>:<method>",
 * e.g. "profiles:list". Events from main arrive on "event:<name>" and are subscribed through `on`.
 * Slices add methods to their own group; main validates every argument before use.
 */
export interface ClaunesApi {
  diagnostics: {
    get(): Promise<import('./diagnostics').Diagnostics>
  }
  profiles: {
    list(): Promise<Profile[]>
    create(profile: NewProfile): Promise<Profile>
    update(id: ProfileId, changes: Partial<NewProfile>): Promise<Profile>
    /** Decision 19: refuses while sessions run; moves the config dir to the Trash. */
    delete(id: ProfileId): Promise<void>
    /** Runs the first-run adoption of ~/.claude (decision 10) when no default profile exists. */
    ensureDefault(): Promise<Profile>
  }
  /** Decision 62. Slice 14a implements it. */
  accounts: {
    list(): Promise<Account[]>
    create(account: NewAccount): Promise<Account>
    update(id: AccountId, changes: Partial<NewAccount>): Promise<Account>
    /** Refuses while a session of the account runs or a profile is attached; moves the config dir to the Trash. */
    delete(id: AccountId): Promise<void>
    status(id: AccountId): Promise<AccountStatus>
    /** Starts `claude auth login --claudeai` in the account's config dir; output arrives as `account:auth-output`. */
    login(id: AccountId): Promise<AccountStatus>
    logout(id: AccountId): Promise<void>
    acknowledgeAccountChange(id: AccountId): Promise<void>
    /** Decision 63: the MCP servers a profile can select. */
    mcpServers(): Promise<McpServerOption[]>
  }
  /**
   * REMOVED in slice 14a (decision 62): no main handler, not in `API_GROUPS`, so `api.auth` does not exist at runtime.
   * The declaration stays only so the renderer still type-checks until slice 14c switches it to `accounts`; 14c deletes it.
   * @deprecated use `accounts`.
   */
  auth: {
    status(id: ProfileId): Promise<AccountStatus>
    /** Starts `claude auth login` for the profile; resolves when the CLI exits. */
    login(id: ProfileId): Promise<AccountStatus>
    logout(id: ProfileId): Promise<void>
    /** Slice 05 (add-only): the user has seen the account-change warning; clears `Profile.pendingAccountChange`. */
    acknowledgeAccountChange(id: ProfileId): Promise<void>
  }
  /**
   * REMOVED in slice 14a (decision 63: no sync, no drift): no main handler, not in `API_GROUPS`. Declaration kept only
   * until slice 14c removes the old MCP section of the renderer, which deletes this and the three types above it.
   * @deprecated use `accounts.mcpServers()`.
   */
  mcp: {
    drift(): Promise<McpServerDrift[]>
    /** Copies one server from a source profile to target profiles through `claude mcp add-json`. */
    sync(name: string, fromProfileId: ProfileId, toProfileIds: ProfileId[]): Promise<void>
    /** Same as `sync` but resolves with one result per target instead of throwing when a target fails. */
    syncDetailed(name: string, fromProfileId: ProfileId, toProfileIds: ProfileId[]): Promise<McpSyncResult[]>
    /** The ids used in `McpServerDrift.presentIn`/`missingIn`, with labels. The terminal id is "terminal". */
    sources(): Promise<McpSourceInfo[]>
  }
  sessions: {
    list(): Promise<SessionSummary[]>
    start(request: NewSessionRequest): Promise<SessionSummary>
    send(id: SessionId, text: string, attachments?: string[]): Promise<void>
    answer(id: SessionId, requestId: string, answer: PermissionAnswer): Promise<void>
    stop(id: SessionId): Promise<void>
    markDone(id: SessionId): Promise<void>
    markRead(id: SessionId): Promise<void>
    rename(id: SessionId, title: string): Promise<void>
    setModel(id: SessionId, model: string | null): Promise<void>
    setPermissionMode(id: SessionId, mode: PermissionMode): Promise<void>
    /** Slice 12: the models to offer for a profile (null: no profile chosen yet). The SDK's list once a session ran, else a static fallback. */
    models(profileId: ProfileId | null): Promise<ModelList>
    /** Full event log of a live session, for a renderer that (re)opens it. */
    events(id: SessionId): Promise<ChatEvent[]>
    /** Slice 08, decision 23: the session the user is looking at (null: none, or the window is in the background). It gets no notifications. */
    setViewed(id: SessionId | null): Promise<void>
    /** Slice 08, decision 22: the quit dialog was confirmed; interrupts every working session, marks it resumable, then quits. */
    confirmQuit(): Promise<void>
    /** Slice 08: the quit dialog was dismissed; the next quit asks again. */
    cancelQuit(): Promise<void>
    /** Slice 08: project folders of recent sessions, newest first (projectsRepo.recent), for the new-session dialog. */
    recentProjects(): Promise<string[]>
    /** Slice 08: native folder picker (dialog.showOpenDialog in main); null when cancelled. */
    pickFolder(): Promise<string | null>
  }
  archive: {
    search(query: ArchiveSearchQuery): Promise<ArchiveHit[]>
    /** Events reconstructed from the archived transcript, rendered read-only with the chat renderer. */
    replay(sessionId: SessionId): Promise<ChatEvent[]>
    exportMarkdown(sessionId: SessionId): Promise<string>
    status(): Promise<ArchiveProgress & { archiveBytes: number; indexBytes: number }>
    /** Slice 11: opens a save dialog and writes the Markdown export (`saved` is false when cancelled). The text is not redacted. */
    saveExport(sessionId: SessionId): Promise<{ saved: boolean; path: string | null }>
    /** Slice 11, decision 31: offers that are still open. Read-only. */
    cleanupOffers(): Promise<CleanupOffer[]>
    /** Slice 11: the user clicked Apply. Writes `cleanupPeriodDays` into the source profile's settings.json (through a link if it is one). */
    applyCleanup(profileId: ProfileId): Promise<void>
    /** Slice 11: the user declined; the offer is not shown again for this profile. Writes nothing to the config dir. */
    dismissCleanup(profileId: ProfileId): Promise<void>
  }
  on<E extends keyof ClaunesEvents>(event: E, handler: (payload: ClaunesEvents[E]) => void): () => void
}

export interface ClaunesEvents {
  'session:event': { sessionId: SessionId; event: ChatEvent }
  'session:summary': SessionSummary
  /** Decision 62. */
  'account:auth': { accountId: AccountId; status: AccountStatus }
  'account:auth-output': { accountId: AccountId; text: string }
  /** REMOVED in slice 14a: main never sends it. Declaration kept until 14c. @deprecated use `account:auth`. */
  'profile:auth': { profileId: ProfileId; status: AccountStatus }
  /** REMOVED in slice 14a: main never sends it. Declaration kept until 14c. @deprecated use `account:auth-output`. */
  'profile:auth-output': { profileId: ProfileId; text: string }
  'archive:progress': ArchiveProgress
  /** Decision 22: main asks the renderer to show the quit dialog with the working sessions. */
  'app:quit-requested': { workingSessions: SessionSummary[] }
  /** Slice 08: a notification was clicked; the renderer selects that session. */
  'app:select-session': { sessionId: SessionId }
}
