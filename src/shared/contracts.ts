/**
 * Types shared by main, preload and renderer. Slices EXTEND these (add fields, add union members,
 * add channels); they never rename or remove what is here, because other slices depend on it.
 */

import type { CustomTheme } from './customThemes'
import type { NestedFrom } from './nestedSessions'
import type { SeasonalPackId } from './seasonal'
import type { ThemeId } from './themes'

export type ProfileId = string
export type SessionId = string
export type IsoDate = string

// Decisions 9 and 63: items of `~/.claude` a profile takes into its sessions (injected per session, nothing is linked). Login data is never shared.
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

/** Slice 66 (decisions 626, 645): the kind of login an account holds. An account with no `provider` is a Claude account. */
export const ACCOUNT_PROVIDERS = ['claude', 'codex', 'copilot', 'local'] as const
export type AccountProvider = (typeof ACCOUNT_PROVIDERS)[number]

/** Slice 186a (B5): what the last status check of a local model account found. */
export type LocalCheck = 'reachable' | 'unreachable' | 'model_missing'

/** Slice 186a (B2): the Anthropic-compatible server behind a local model account, and its one model. */
export interface LocalEndpoint {
  /** Normalized: http(s)://host[:port], no trailing slash. */
  baseUrl: string
  model: string
  /** Plain text in profiles.json (slice 186, P6). Default 'ollama'. Never logged. */
  token: string
  /** Tokens; 4096-2000000, default 65536. Used only when LOCAL_COMPACT_ENV is set. */
  contextWindow: number
}

export interface Account {
  id: AccountId
  /** User's label, e.g. the account name. Never hardcoded in the app (decision 61). */
  label: string
  /** CLAUDE_CONFIG_DIR of every session of this account: login, transcripts, .claude.json. Dozer never links anything into it. */
  configDir: string
  lastAccountEmail: string | null
  lastAuthState: AuthState
  lastAuthCheckedAt: IsoDate | null
  pendingAccountChange?: PendingAccountChange | null
  /** Slice 66: absent means 'claude'. Fixed when the account is created. For 'codex', `configDir` is the account's CODEX_HOME. For 'copilot', `configDir` is the account's COPILOT_HOME. */
  provider?: AccountProvider
  /** Slice 100 (B2): start nested sessions of this account's sessions without a card. Absent = off. Stored in profiles.json only. */
  nestWithoutAsking?: boolean
  /** Slice 262a: accounts whose sessions may start sessions on this account and message its sessions without a card. Absent: none. Stored in profiles.json only. */
  allowedFromAccounts?: AccountId[]
  /** Slice 111 (B10): mcp__ tool names allowed without a card on every session and chat of this account. Absent = none. */
  alwaysAllowedTools?: string[]
  /** Slice 186a: present exactly when `provider === 'local'`. */
  local?: LocalEndpoint
  /** Slice 186a: the last result of the status check of a local account. */
  lastLocalCheck?: LocalCheck | null
  createdAt: IsoDate
  deletedAt: IsoDate | null
}

export type NewAccount = Pick<Account, 'label'> & { provider?: AccountProvider; local?: LocalEndpoint }

/** Slice 186a (B3): one model an Ollama server lists, and whether it can use tools (Claude Code cannot use one that cannot). */
export interface LocalModel {
  name: string
  tools: boolean
}
export type LocalModelsResult =
  | { ok: true; host: string; models: LocalModel[] }
  | { ok: false; reason: 'bad_address' | 'forbidden_host' | 'unreachable' | 'not_ollama'; message: string }

/** Decision 63: a user-scope MCP server a profile can select, read from `~/.claude.json` or `~/.claude/.claude.json`. Values never leave main. */
export interface McpServerOption {
  name: string
  source: string
  transport: 'stdio' | 'http' | 'sse' | 'other'
  hasSecrets: boolean
}

/** Slice 154: the result of copying the login commands of one MCP server. The block itself never leaves main. */
export type LoginCommandsResult = { ok: true; secrets: boolean } | { ok: false; error: string }

/** Slice 19b (decision 113): an MCP server added to an account. Validated in main (`mcp/accountServers.ts`); values never come back to the renderer. */
export interface AccountMcpServerInput {
  name: string
  transport: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  url?: string
  env?: Record<string, string>
  headers?: Record<string, string>
}

/** Slice 19c: a marketplace plugin `claude` installed in an account's config dir (read from `installed_plugins.json` and `settings.json`, no CLI call). */
export interface AccountPlugin {
  /** `<name>@<marketplace>` */
  id: string
  name: string
  marketplace: string
  version: string | null
  enabled: boolean
}

/** Slice 19c: one entry of `claude plugin list --available --json`. */
export interface AvailablePlugin {
  id: string
  name: string
  marketplace: string
  description: string | null
  installed: boolean
}

/** Slice 19c: `confirm-command` means the marketplace declares a command that installs the plugin; nothing ran, the user must see `command` first. */
export type PluginInstallResult = { kind: 'installed'; plugin: AccountPlugin } | { kind: 'confirm-command'; command: string; sha256: string }

/** Slice 19c (decision 115): one `userConfig` option of a plugin. `value` is the saved value of a non-sensitive option; a sensitive one never carries a value. */
export interface PluginOptionField {
  key: string
  title: string
  description: string
  required: boolean
  sensitive: boolean
  value: string | null
}

/** Slice 68 (decisions 675-695): how a Codex session may act. A Codex chat has none (it is read-only, B3.1). */
export const CODEX_MODES = ['workspace', 'readOnly', 'plan'] as const
export type CodexMode = (typeof CODEX_MODES)[number]

/** Slice 74a (B6.1): how a Copilot session may act. A Copilot chat has none (it is read-only by the handler rules). */
export const COPILOT_MODES = ['ask', 'acceptEdits', 'plan', 'autopilot'] as const
export type CopilotMode = (typeof COPILOT_MODES)[number]

/** Slice 155 (P1): the built-in browser of a profile: off, the standard page, or the page shown dark. */
export type BrowserMode = 'no' | 'standard' | 'dark'
export const BROWSER_MODES: readonly BrowserMode[] = ['no', 'standard', 'dark']

export interface Profile {
  id: ProfileId
  name: string
  /** CSS color, e.g. "#d97757". */
  color: string
  /** One emoji or one letter. */
  icon: string
  /** The attached account's config dir (compatibility only, set on read; decision 62). */
  configDir: string
  /** Constant false since slice 14a (decision 65: `~/.claude` is no profile). Kept for old payloads; nothing reads it. */
  isDefault: boolean
  /** Constant null since slice 14a (decision 63: items come from `~/.claude`). Kept for old payloads; nothing reads it. */
  shareFromId: ProfileId | null
  sharedItems: SharedItem[]
  /** Decision 13: per-profile defaults, passed per session. null = Claude Code's own default. */
  defaultModel: string | null
  defaultPermissionMode: PermissionMode
  /** Slice 68 (add-only): Codex profiles only. The mode a new session starts in; absent = `workspace`. */
  defaultCodexMode?: CodexMode
  /** Slice 68 (add-only): Codex profiles only. The reasoning effort a new session starts with; null/absent = the model's default. */
  defaultEffort?: string | null
  /** Slice 74a (add-only): Copilot profiles only. The mode a new session starts in; absent = `ask`. */
  defaultCopilotMode?: CopilotMode
  /** Decision 39: false passes a session-level override that silences telemetry export. */
  telemetryEnabled: boolean
  lastAccountEmail: string | null
  lastAuthState: AuthState
  lastAuthCheckedAt: IsoDate | null
  /** Slice 05 (add-only, optional so older profiles.json files and literals stay valid): null/absent = nothing to confirm. */
  pendingAccountChange?: PendingAccountChange | null
  /** Slice 11 (add-only, optional): when the one-time `cleanupPeriodDays` offer (decision 31) was answered for this profile. */
  cleanupOfferedAt?: IsoDate | null
  /** Decision 65: always true since slice 14a (there is no profile for `~/.claude`). Kept for old payloads; nothing reads it. */
  sessionsAllowed?: boolean
  /** Decision 62: the account whose login every session of this profile uses. null only for a profile not yet attached. */
  accountId?: AccountId | null
  /** Decision 63: user-scope MCP servers (by name, see McpServerOption) passed to each session of this profile. */
  mcpServerNames?: string[]
  /** Slice 63 (P1, P2): sessions of this profile start with --chrome (the Claude in Chrome extension's browser tools). Absent = off. */
  chromeEnabled?: boolean
  /** Slice 155 (P1): the built-in browser of this profile. Hydrated, so always set; a stored file without it is read through browserModeOf (B2.4). */
  browserMode?: BrowserMode
  /** Slice 186 (P8): false leaves the Dozer guide and the session link tools out of this profile's sessions. Absent = on. Set to false for a profile on a local model account. */
  dozerTools?: boolean
  /** Slice 201: sessions of this Local model profile in Auto run what Auto cannot check without a card. Absent = off. */
  autoWithoutAsking?: boolean
  createdAt: IsoDate
  deletedAt: IsoDate | null
}

export type NewProfile = Pick<Profile, 'name' | 'color' | 'icon'> &
  Partial<Pick<Profile, 'shareFromId' | 'sharedItems' | 'defaultModel' | 'defaultPermissionMode' | 'telemetryEnabled' | 'accountId' | 'mcpServerNames' | 'chromeEnabled' | 'browserMode' | 'dozerTools' | 'autoWithoutAsking' | 'defaultCodexMode' | 'defaultEffort' | 'defaultCopilotMode'>>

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
  /** `accounts.login` only: true when the login was cancelled (`cancelLogin`, or the app quitting). Then `state` is the last known one, never `error`. */
  cancelled?: boolean
  /** Slice 186a (B5): the finer result of the check of a local model account; `state` is `logged_in` for reachable, else `error`. */
  local?: LocalCheck
}

export type SessionStatus = 'working' | 'waiting' | 'idle' | 'error' | 'interrupted' | 'done'
export type WaitingKind = 'permission' | 'question'
export type SessionOrigin = 'dozer' | 'external' | 'import'
export type TitleSource = 'first_message' | 'generated' | 'manual'

/** Decision 90: the subscription refused requests (`rate_limit_event`, status 'rejected'). */
export interface UsageLimit {
  /** When Dozer saw the rejection. */
  at: IsoDate
  /** `rate_limit_info.resetsAt` (unix seconds) as ISO; null when the event had none. */
  resetsAt: IsoDate | null
  rateLimitType: string | null
  overageDisabledReason: string | null
}

/** Slice 210: an operator, a personal assistant with a name, a profile, instructions and a folder of its own. */
export type OperatorId = string
export interface Operator {
  id: OperatorId
  name: string
  /** One grapheme, or null for the profile's icon. */
  icon: string | null
  /** `#rrggbb`, or null for the profile's colour. */
  color: string | null
  profileId: ProfileId
  /** Real path of the operator's folder. */
  homePath: string
  homeKind: 'dozer' | 'existing'
  /** Slice 211: always true for homeKind 'dozer'; absent reads as `homeKind === 'dozer'`. */
  keepMemory?: boolean
  instructions: string
  showFiles: boolean
  /** Slice 212 (B1.1): the spaces the operator may start sessions and schedules in; absent reads as []. */
  spaces?: OperatorSpace[]
  createdAt: IsoDate
  removedAt: IsoDate | null
}
/** Slice 212 (B1.1): one space on an operator's list. */
export interface OperatorSpace {
  /** Slice 258g (B10.1): the name of the other computer the space is on; absent: this computer. */
  computer?: string
  path: string
  alwaysAllow: boolean
  addedAt: IsoDate
}
export interface NewOperator {
  name: string
  profileId: ProfileId
  icon?: string | null
  color?: string | null
  instructions?: string
  existingFolder?: string
}
export interface OperatorChanges {
  name?: string
  profileId?: ProfileId
  icon?: string | null
  color?: string | null
  instructions?: string
  showFiles?: boolean
  keepMemory?: boolean
}
export type OperatorResult = { ok: true; operator: Operator } | { ok: false; error: string }

/** Slice 211: the memory of an operator, as the Memory tab shows it. */
export interface MemoryNote { file: string; title: string; chars: number; changedAt: IsoDate; loaded: boolean; links: string[] }
export interface RemovedNote { file: string; title: string; removedAt: IsoDate }
export interface InboxItem { name: string; size: number; addedAt: IsoDate }
export interface OperatorMemory { notes: MemoryNote[]; removed: RemovedNote[]; notesChars: number; cap: number; log: string[]; inbox: InboxItem[]; filed: InboxItem[]; filedCount: number }
export type MemoryResult<T = object> = ({ ok: true } & T) | { ok: false; error: string } | { ok: false; reason: 'changed' }

export interface SessionSummary {
  id: SessionId
  profileId: ProfileId
  /** Decision 62: the account the session ran under (its transcript lives in that account's config dir). */
  accountId?: AccountId | null
  projectPath: string
  /** Slice 134 (P5): set only by a host on what it sends to another Mac: the normalised origin of the session's repo; absent locally. */
  originKey?: string | null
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
  /**
   * Decision 76 (add-only): `false` while a session was created empty and no SDK process has ever run for it, so no
   * transcript exists yet and the first message must start it fresh (`sessionId`), never `resume`. Absent means it ran.
   */
  started?: boolean
  /** Decision 90 (add-only): set while the session is out of usage; cleared by a send, a successful turn, Done or a handover. */
  usageLimit?: UsageLimit | null
  /** Decision 90 (add-only): the session this one continues on another account (its first launch forks that transcript). */
  continuedFromId?: SessionId | null
  /** Slice 62 (add-only): the session that started this one as a nested session; absent for every other session. */
  parentSessionId?: SessionId | null
  /** Slice 68 (add-only): Codex sessions only: the thread id Codex made. The session id is never this. */
  codexThreadId?: string | null
  /** Slice 68 (add-only): Codex sessions only; absent for a chat and for Claude. */
  codexMode?: CodexMode | null
  /** Slice 68 (add-only): Codex sessions and chats only; null = the model's default. */
  effort?: string | null
  /** Slice 74a (add-only): Copilot sessions only: the id Copilot made. The session id is never this. */
  copilotSessionId?: string | null
  /** Slice 74a (add-only): Copilot sessions only; absent for a chat and for Claude and Codex. */
  copilotMode?: CopilotMode | null
  /** Slice 88a (add-only): a scheduled run only: the schedule that started it. Absent for every other session. */
  scheduleId?: string | null
  /** Slice 88a (add-only): a scheduled run only: `report_run` found news (true), nothing new (false) or has not reported (absent or null). */
  runNews?: boolean | null
  /** Slice 88a (add-only): a scheduled run only: the one-line summary `report_run` gave. */
  runSummary?: string | null
  /** Slice 90 (add-only): set when the session's space was moved to the Trash; such a session is in no list, search or index. Read only; an upsert never writes it. */
  trashedAt?: IsoDate
  /** Slice 97 (P2, P10): input plus output tokens of the session, cache excluded; null or absent when never reported. */
  tokens?: number | null
  /** Slice 98: tasks of this session in state 'running' (every type). In memory only; absent = 0. Claude sessions only. */
  runningTasks?: number
  /** Slice 128b (add-only): the agent that runs the session, set on every summary the session manager lists or emits for a Codex or Copilot account; absent means Claude. Not stored. A window that shows a session of another Mac has no account for it and reads this. */
  provider?: 'claude' | 'codex' | 'copilot' | 'local'
  /** Slice 152c (add-only): present and true only for a Dozer Assistant chat (a chat that answers about Dozer). Stored. */
  assistant?: boolean
  /** Slice 152c (add-only): present only for a session a Dozer Assistant chat started (set by slice 152d). Stored. */
  startedByAssistantId?: SessionId
  /** Slice 175 (add-only): present only for a linked session: the session that started it in another space. Stored. */
  linkedFromSessionId?: SessionId
}

// ---- Agent Brain (slice 97) ----------------------------------------------------------------------------------------

/** Slice 97 (B3): a grant between two open sessions: the reader may read the target. */
export interface BrainLink {
  readerId: SessionId
  targetId: SessionId
}
/** Slice 97 (B3): the oldest request a live session waits on; `text` is the tool and its input, or the question without its prefix. */
export interface BrainPending {
  requestId: string
  kind: 'permission' | 'question'
  text: string
}
/** Slice 97 (B3): what the brain screen asks of main besides the summaries. */
export interface BrainSnapshot {
  links: BrainLink[]
  pending: Record<SessionId, BrainPending>
  lastOutput: Record<SessionId, string>
}
/** Slice 97 (B2): one `read_session` (read) or the two ends of a `wait_for_session`. Memory only. */
export interface BrainSpark {
  readerId: SessionId
  targetId: SessionId
  kind: 'read' | 'wait-start' | 'wait-end'
  at: IsoDate
}

// ---- remove and trash hidden spaces (slice 90) ---------------------------------------------------------------------

/** Slice 90 (B5): what a hidden row may do. `removeBlock` and `trashBlock` are the tooltip text of a disabled button, or null. */
export interface SpaceDeleteState {
  /** Sessions of the folder and of any folder inside it (scheduled runs included). */
  sessions: number
  folderExists: boolean
  removeBlock: string | null
  trashBlock: string | null
}

/** Slice 90 (B6): the git facts shown in the Trash confirm. `none`: not a repo. */
export type SpaceGitCheck = { kind: 'none' } | { kind: 'ok'; changes: number; unpushed: number } | { kind: 'failed' }

// ---- scheduled prompts (slice 88) ----------------------------------------------------------------------------------

export type ScheduleId = string
/** Run modes: `plan` and `bypassPermissions` are never offered (P21). */
export type ScheduleRunMode = 'default' | 'acceptEdits' | 'auto' | 'dontAsk'
export type ScheduleRunKind = 'scheduled' | 'catch_up' | 'manual'
export type ScheduleRunOutcome = 'started' | 'skipped_busy' | 'failed'

/** Slice 209: the newest run row of a schedule, as stored (the session's news is joined in the renderer). */
export interface ScheduleLastRun {
  slotAt: IsoDate
  kind: ScheduleRunKind
  outcome: ScheduleRunOutcome
  reason: string | null
  sessionId: SessionId | null
}

export interface ScheduleView {
  id: ScheduleId
  name: string
  prompt: string
  cron: string
  /** `describeCron(cron)`. */
  timing: string
  permissionMode: ScheduleRunMode
  model: string | null
  /** Slice 213a (B2.1): the run mode of a Codex or Copilot schedule (`workspace`, `readOnly`; `ask`, `acceptEdits`, `autopilot`); null for any other. */
  providerMode?: string | null
  /** Slice 212 (B5.1): the operator that made the schedule; null or absent for any other. */
  operatorId?: OperatorId | null
  profileId: ProfileId
  projectPath: string
  sourceSessionId: SessionId | null
  paused: boolean
  deleted: boolean
  nextRunAt: IsoDate | null
  attention: string | null
  createdAt: IsoDate
  updatedAt: IsoDate
  /** Slice 209: null when the schedule never had a run row. */
  lastRun?: ScheduleLastRun | null
}

export interface ScheduleRunRow {
  id: string
  slotAt: IsoDate
  kind: ScheduleRunKind
  outcome: ScheduleRunOutcome
  reason: string | null
  sessionId: SessionId | null
  news: boolean | null
  summary: string | null
  sessionDone: boolean
}

export interface ScheduleDetail {
  schedule: ScheduleView
  runs: ScheduleRunRow[]
}

export interface SchedulePatch {
  name?: string
  prompt?: string
  cron?: string
  permissionMode?: ScheduleRunMode
  model?: string | null
  /** Slice 213a (B2.5): only for a schedule whose profile is Codex or Copilot. */
  providerMode?: string
}

/** Decision 90: a profile on another logged-in account that can take a session over. */
export interface HandoverTarget {
  profileId: ProfileId
  accountId: AccountId
}

export interface HandoverPreview {
  targets: HandoverTarget[]
  source: 'account' | 'archive' | null
  transcriptBytes: number | null
  blockedReason: string | null
  /** Slice 45c (B21): for a chat, the logged-in accounts it can continue on (`targets` is empty then). Absent for a session. */
  accountTargets?: AccountId[]
}

/** Slice 12 (add-only): one selectable model. `value` is what `setModel` and `Options.model` take. */
export interface ModelChoice {
  value: string
  displayName: string
  description: string
  /** The full model id an alias row stands for (`opus` → `claude-opus-5-5`), from the SDK. Absent in the fallback list. */
  resolvedModel?: string
  /** Slice 68 (add-only): Codex models only: the reasoning efforts this model offers. */
  efforts?: { value: string; description: string }[]
  /** Slice 68 (add-only): Codex models only: the effort the model uses when none is chosen. */
  defaultEffort?: string
  /** Slice 74a (add-only): Copilot models only: one word for what the model costs (Copilot's own category, else derived from its price). */
  costWord?: 'low' | 'medium' | 'high' | 'very high' | 'varies'
  /** Slice 207: a Claude alias row (`opus`, `sonnet`, ...) that Claude Code resolves to the newest version of its family. */
  follows?: boolean
}

/**
 * Slice 12 (add-only): the models a picker offers. `source` is `sdk` once a session of the profile has asked
 * `Query.supportedModels()`, `fallback` for the static list before that (then `note` says so).
 */
export interface ModelList {
  models: ModelChoice[]
  source: 'sdk' | 'fallback'
  note: string | null
  /** Slice 207: a Claude list, whose rows are follow rows or fixed versions. */
  families?: boolean
}

/** Slice 122e (B5.1): one folder the folder picker of a host lists. */
export interface RemoteFolder { path: string; name: string; isRepo: boolean }
/** Slice 135 (P2, P4): the folder on another Mac remembered for a local space. */
export interface SpaceLink { spacePath: string; hostId: string; remotePath: string; updatedAt: IsoDate }
export interface RemoteFolderList { path: string; parent: string | null; folders: RemoteFolder[]; more: boolean }
/** Slice 122e (B5.2): files picked on this Mac for a host: the bytes go with the call, never a path. `tooLarge` holds the names over 5 MiB. */
export interface PickedValueFiles { files: Array<{ name: string; size: number; dataUrl: string }>; tooLarge: string[] }

/**
 * Decision 79 (add-only): what a chat attachment is. `image` and `pdf` travel as content blocks, `text` as a text block
 * with the file name, `other` (and anything over a limit) as its absolute path in the message.
 */
export type AttachmentKind = 'image' | 'pdf' | 'text' | 'other'

/** What `sessions.pickFiles()` returns for each file the user picked. The path is the grant: only picked paths can be sent. */
export interface PickedFile {
  path: string
  name: string
  size: number
  kind: AttachmentKind
}

/**
 * An attachment of `sessions.send` / `NewSessionRequest`. A picked file travels as its `path` (main reads it and decides,
 * the `kind` is only a hint); a dropped file travels as a `dataUrl` (5 MB, the sandboxed renderer has no path).
 * The old form, a bare data URL string, is still accepted.
 */
export interface FileAttachment {
  name: string
  kind: AttachmentKind
  path?: string
  dataUrl?: string
}
export type SendAttachment = string | FileAttachment

/** How one attached file reached Claude, as shown in the chat (decision 79). Never holds file content. */
export interface AttachmentNote {
  name: string
  kind: AttachmentKind
  size: number
  /** `inline`: a content block. `path`: its absolute path in the message text. */
  delivery: 'inline' | 'path'
}

export interface NewSessionRequest {
  profileId: ProfileId
  projectPath: string
  /** Decision 76: optional. Without it the session is created empty and the first `sessions.send` starts it. A resume needs it. */
  firstMessage?: string
  attachments?: SendAttachment[]
  model?: string
  permissionMode?: PermissionMode
  /** Resume an existing Claude Code session id under the same profile. */
  resumeSessionId?: SessionId
  /** Slice 14b (add-only): with `resumeSessionId`, the account that owns the transcript (an archive hit's account). The session's own stored account wins. */
  accountId?: AccountId
  /** Slice 68 (add-only): a Codex profile's session: its mode (else the profile's, else `workspace`). */
  codexMode?: CodexMode
  /** Slice 68 (add-only): a Codex profile's session: its reasoning effort (else the profile's, else the model's default). */
  effort?: string | null
  /** Slice 74a (add-only): a Copilot profile's session: its mode (else the profile's, else `ask`). */
  copilotMode?: CopilotMode
}

/** Slice 45 (add-only): a plain chat on an account. No profile, no folder; the chat folder is main's own (`sessions.chatFolder`). */
export interface NewChatRequest {
  accountId: AccountId
  /** Optional, as for a session (decision 76): without it the chat is created empty and the first `sessions.send` starts it. A resume needs it. */
  firstMessage?: string
  attachments?: SendAttachment[]
  model?: string
  /** Reopen an archived chat: only a session that ran in the chat folder is accepted. */
  resumeSessionId?: SessionId
  /** Slice 68 (add-only): a Codex chat: its reasoning effort. */
  effort?: string | null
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
  /** Slice 100 (B4): the start card offers "Allow for this session". */
  offersSession?: boolean
  /** Slice 100 (B3): no card was shown; this start was allowed by the session grant, the account switch or the other account's list (slice 262a). */
  autoAllowed?: 'session' | 'account' | 'space' | 'otherAccount'
  /** Slice 212 (B4.1): the card of an operator's start offers "Always allow for this space"; the space's name. */
  alwaysSpace?: string
  /** Slice 111 (B4): the card offers "Always allow on <alwaysOn>"; the account label. Claude, mcp__ tools only. */
  alwaysOn?: string
  /** Slice 201: the card offers "Allow everything for this session". Local model accounts in Auto only. */
  offersEverything?: boolean
}

export type PermissionAnswer =
  | { kind: 'allow_once' }
  /** Decision 21: applies the SDK's suggested rules with destination "session" only. */
  | { kind: 'allow_session' }
  /** Slice 111: lasting grant of this mcp__ tool on the session's account (stored in profiles.json, never in a config dir). */
  | { kind: 'allow_always' }
  /** Slice 201: every action Auto cannot check, for this session; kept by Dozer in memory. */
  | { kind: 'allow_everything' }
  /** Slice 212 (B4.1): Allow, and always for the space of an operator's start card. */
  | { kind: 'allow_space' }
  /** `skipped` (slice 59): declined because the user sent a message instead of answering a question. */
  | { kind: 'deny'; note?: string; skipped?: true }
  /** For AskUserQuestion: the tool input with the answers filled in. */
  | { kind: 'answer'; updatedInput: Record<string, unknown> }
  /** Slice 68 (add-only): Codex cards only: answers `cancel`, the turn ends. */
  | { kind: 'stop' }

/** Content shown in the chat, normalized from SDK messages. Extend with new `type`s; keep existing ones. */
export type ChatEvent =
  /** `attachments`: old data URLs. `files` (decision 79, add-only): names and delivery of picked or dropped files; absent when there are none. */
  | { type: 'user_message'; id: string; text: string; attachments: string[]; files?: AttachmentNote[]; at: IsoDate; /** Slice 62 (add-only): set on a nested message (the parent's prompt in a child, the done notice in a parent). */ from?: NestedFrom }
  /** `parentToolUseId` (slice 06, add-only): set on events from a subagent; render them inside that tool card, collapsed. */
  | { type: 'text_delta'; messageId: string; blockIndex: number; text: string; parentToolUseId?: string | null }
  | { type: 'thinking_delta'; messageId: string; blockIndex: number; text: string; parentToolUseId?: string | null }
  | { type: 'assistant_message'; messageId: string; blocks: ContentBlock[]; model: string; at: IsoDate; parentToolUseId?: string | null }
  | { type: 'tool_result'; toolUseId: string; content: string; isError: boolean; at: IsoDate; parentToolUseId?: string | null }
  | { type: 'permission_request'; request: PermissionRequest }
  | { type: 'permission_resolved'; requestId: string; answer: PermissionAnswer }
  | { type: 'status'; status: SessionStatus; waitingKind: WaitingKind | null; at: IsoDate }
  | { type: 'turn_result'; success: boolean; numTurns: number; costUsd: number; durationMs: number; errors: string[]; at: IsoDate; /** Slice 97 (add-only): Claude's cumulative `modelUsage` input + output; absent when the result carried none. */ tokens?: number }
  | { type: 'session_init'; claudeSessionId: SessionId; model: string; tools: string[]; claudeCodeVersion: string }
  | { type: 'notice'; level: 'info' | 'warning' | 'error'; text: string; at: IsoDate }
  /** Slice 68 follow-up (decision 702, add-only): Codex only. A piece of the output of a command that still runs; the `tool_result` of the same `toolUseId` replaces them all. */
  | { type: 'tool_output_delta'; toolUseId: string; text: string; /** True: `text` is the whole output kept so far (its tail); it replaces the earlier events of this tool. */ replace?: boolean; at: IsoDate }
  /** Slice 75 (decision 790, add-only): Codex only. A picture Codex made: its id, size and prompt. The bytes come on request (`sessions.picture`), never in the log. */
  | { type: 'codex_picture'; itemId: string; bytes: number; width: number | null; height: number | null; prompt: string | null; at: IsoDate }
  /** Slice 85 (add-only): Copilot only. A picture Copilot made: its id (SHA-256 hex of the bytes), size and prompt. The bytes come on request (`sessions.picture`), never in the log. */
  | { type: 'copilot_picture'; pictureId: string; bytes: number; width: number | null; height: number | null; prompt: string | null; at: IsoDate }
  /** Slice 17c (P8): the CLI compacted the context (`system/compact_boundary`). Live only: a restored log does not carry it. */
  | { type: 'compacted'; preTokens: number; postTokens: number | null; at: IsoDate }
  /** Slice 150 (add-only): Claude only. The SDK's predicted next user message, after a turn. Live only: memory, never a transcript, never the archive. */
  | { type: 'prompt_suggestion'; id: string; text: string; at: IsoDate }

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }

/**
 * Decision 77 (add-only): a space is a project folder. Built from the distinct project paths of ALL sessions in the
 * database (Dozer sessions, archive imports, sessions from outside) plus the projects table.
 */
/** Slice 57: what a space's git has to show in its tab strip. */
export interface SpaceChanges {
  /** Entries of `git status --porcelain=v2 --untracked-files=all` (tracked, conflicted, untracked); ignored files never. */
  changed: number
  /** Commits on HEAD that no remote-tracking branch contains; 0 without any `refs/remotes` ref or on an unborn branch. */
  ahead: number
  state: 'merging' | 'rebasing' | null
}

/** Slice 57b: the status letter of a changed file: modified, added, deleted, renamed, unmerged (conflict), untracked. */
export type DiffStatus = 'M' | 'A' | 'D' | 'R' | 'U' | '?'
export interface DiffFile {
  path: string
  oldPath?: string
  status: DiffStatus
  binary: boolean
  /** Patch line count when over the cap; the patch is then omitted. */
  tooLarge: number | null
  /** The file's patch from its first `@@` line; '' when binary or tooLarge. */
  patch: string
}
export interface DiffCommit {
  hash: string
  short: string
  author: string
  /** Author date, ISO 8601. */
  date: string
  subject: string
  files: DiffFile[]
}
export type SpaceDiff = { error: string } | { uncommitted: DiffFile[]; notPushed: DiffCommit[]; ahead: number; olderNotShown: number; truncated: boolean }

export interface Space {
  /** Absolute folder path; the identity of the space. */
  path: string
  /** Folder basename. */
  name: string
  /** Newest start or end of any session in the space (the stored last use when there are none); `''` when unknown. */
  lastActivityAt: IsoDate
  /** The profile to preselect for "+": the one last used to start a session here, else the newest Dozer session's; null when unknown or that profile is deleted. */
  lastProfileId: ProfileId | null
  /** Decision 88: the profile pinned as this folder's default (beats `lastProfileId` in the New session dialog); null when none or that profile is deleted. */
  defaultProfileId: ProfileId | null
  /** Live Dozer sessions (not done), newest activity first. */
  active: SessionSummary[]
  /** Decision 78: done Dozer sessions and history (imported or external, `origin !== 'dozer'`), newest first, at most 50. */
  done: SessionSummary[]
  /** How many done and history sessions the space has in total; more than `done.length` when the list was cut at 50. */
  historyCount: number
  /** Decision 78: hidden by the user; listed under "Hidden spaces". */
  hidden: boolean
  /** Claude worktree folders (`<path>/.claude/worktrees/<name>`) whose sessions are in this space's Done group; `buildSpaces` always sets it. Optional for fixtures. */
  worktreePaths?: string[]
  /** Slice 56: the folder's current git branch from `.git/HEAD` (`<7 hex> (detached)` when detached); null when not a repo or unreadable. Set by `list()`; optional for fixtures. */
  branch?: string | null
  /** Slice 102: marked as a favorite and not hidden; listed in the Favorites group. `buildSpaces` always sets it. Optional for fixtures. */
  favorite?: boolean
  /** Slice 134 (P7): the normalised `origin` URL of the folder's repo (`host/path`, lowercase), null when none. Set by `list()`. Never the raw URL. */
  originKey?: string | null
}

export interface ArchiveSearchQuery {
  text: string
  /**
   * Add-only: with empty `text`, the query lists sessions (newest first) instead of searching, when `projectPath` or
   * `sessionIds` narrows it; hits then have an empty snippet. With neither, empty text returns nothing.
   */
  sessionIds?: SessionId[]
  profileIds?: ProfileId[]
  /** Slice 14a (add-only): archive filter by account. */
  accountIds?: AccountId[]
  projectPath?: string
  /** Add-only: more folders, used only together with `projectPath` (a space's "Show all in Archive"). At most 500. */
  alsoProjectPaths?: string[]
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
  /** Decision 30: "mixed" for transcripts imported from before Dozer, where the account is unknown. */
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

/** Decision 104: app-wide settings, not per profile or account. Stored in `<DOZER_HOME>/app-settings.json`. */
export interface AppSettings {
  /** Usage band above the composer and its usage requests. Default true. */
  usageMeter: boolean
  /** Slice 37 (decision 207): the theme of the whole app. Default `system`; an unknown stored value reads as `system`. */
  theme: ThemeId
  /** Slice 37c (B15): the moving effects of The Matrix, Terminal from the 80's and Terminal from tomorrow. Default true. */
  themeAnimations: boolean
  /** Slice 46: keep the Mac from idle sleep while a session or subagent works. Default true. */
  keepAwake: boolean
  /** Slice 50: look for a newer release every 6 h and stage it. Default true. */
  autoUpdate: boolean
  /** Slice 57: the diff window's layout. Default 'unified'. */
  diffLayout: 'unified' | 'split'
  /** Slice 58: the user's own themes, oldest first, at most 20. Default []. */
  customThemes: CustomTheme[]
  /** Slice 58: the id of the selected custom theme, or null when a built-in theme is selected. Default null. When set, `theme` holds its base. */
  customTheme: string | null
  /** Slice 97 (P20): Agent Brain in 3D. Default false. */
  brain3d: boolean
  /** Slice 169: the tab the Agents screen opens on. Default 'accounts'. */
  brainLens: BrainLens
  /** Slice 169/170: the Timeline span in hours. Default 8. */
  timelineSpan: 2 | 8 | 24
  /** Slice 122 (B2.1, decision 1422): this Mac lets other Macs attach through ssh. Off by default; macOS only. */
  remoteHost: boolean
  /** Slice 258a (P15): sessions on a connected computer can reach the sessions of this one. Default true. */
  remoteLinks: boolean
  /** Slice 150: ask Claude sessions for a likely next message and show it in the composer. Default true. */
  promptSuggestions: boolean
  /** Slice 165 (P19): holiday decorations. Default true. */
  seasonalDecorations: boolean
  /** Slice 165 (P16): the packs switched off. Default []. */
  seasonalPacksOff: SeasonalPackId[]
  /** Slice 212 (B7.1): open sessions an operator may have started, 1 to 20. Default 5. */
  operatorMaxOpen: number
  /** Slice 212 (B7.1): schedules per operator, 1 to 50. Default 20. */
  operatorMaxSchedules: number
}

/** Slice 152c (add-only): the account the Assistant runs on (null: none set, or it is gone) and the open Assistant chat (null: none). */
export interface AssistantStatus {
  accountId: AccountId | null
  openId: SessionId | null
}

/** Slice 152c (add-only): `accountId` is stored first; `firstMessage` (1 to 20,000 characters) is sent to the chat. */
export interface OpenAssistantRequest {
  accountId?: AccountId
  firstMessage?: string
}

/** Slice 152c (add-only): `sent` is true when `firstMessage` went to the chat. */
export interface OpenAssistantResult {
  summary: SessionSummary
  sent: boolean
}

/** Slice 152b (B7): the version this app runs, the one it ran before, and whether the "what is new" banner shows. */
export interface HelpStatus {
  current: string
  previous: string | null
  banner: boolean
}

/** Slice 50 (decisions 406-421): what the updater knows. `unsupported` is every copy that may not update: on the Mac all but the packaged one in /Applications; on Windows the refusals of slice 130 (reason, detail). */
export type UpdateStatus =
  | { kind: 'unsupported'; reason?: 'unpackaged' | 'test' | 'arch' | 'build' | 'location' | 'foreign'; detail?: string }
  | { kind: 'off'; current: string }
  | { kind: 'idle'; current: string; checkedAt: IsoDate | null }
  | { kind: 'checking'; current: string }
  | { kind: 'downloading'; current: string; version: string }
  | { kind: 'ready'; current: string; version: string }
  | { kind: 'unverified'; current: string; version: string; check: string }
  | { kind: 'failed'; current: string; reason: string; checkedAt: IsoDate }
  | { kind: 'no-gh'; current: string }
  /** Slice 193 (P6): the helper's last install failed; the old version still runs. Shown at the next start. */
  | { kind: 'install-failed'; current: string; version: string; step: string }

/** Slice 169 (P18): a session state as the history records it; `limit` = out of usage (usageLimit set, not Done). */
export type SessionStateKind = SessionStatus | 'limit'
export interface SessionStateChange {
  sessionId: SessionId
  state: SessionStateKind
  at: IsoDate
}
/** Slice 169 (P4): one set of usage figures as the meter published it. */
export interface UsageSample {
  at: IsoDate
  windows: UsageWindow[]
}
/** Slice 169: the tabs of the Agents screen. */
export type BrainLens = 'accounts' | 'spaces' | 'timeline' | 'needs' | 'quota' | 'map'

/** Decision 104: one plan window of an account, as the band shows it. */
export interface UsageWindow {
  /** `five_hour`, `seven_day` or `model:<display_name>`. */
  key: string
  /** `5h`, `7d`, or the server's label (e.g. `Fable`). */
  label: string
  /** 0-100 as the SDK reports it; not clamped. */
  percent: number
  resetsAt: IsoDate | null
}

/** Decision 104: the figures of one account, shared by its sessions. */
export interface AccountUsage {
  accountId: AccountId
  windows: UsageWindow[]
  fetchedAt: IsoDate
  /** Sessions of this account whose process runs now; only they show the band. */
  sessionIds: SessionId[]
}

/** Slice 49: what the account and profile screens show for an account. */
export type AccountUsageStatus =
  | { kind: 'off' }
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'failed' }
  | { kind: 'figures'; usage: AccountUsage; refreshing: boolean; lastRefreshFailed: boolean }

/**
 * The preload surface. Every method is `invoke` over one IPC channel named "<group>:<method>",
 * e.g. "profiles:list". Events from main arrive on "event:<name>" and are subscribed through `on`.
 * Slices add methods to their own group; main validates every argument before use.
 */
export interface DozerApi {
  diagnostics: {
    get(): Promise<import('./diagnostics').Diagnostics>
  }
  profiles: {
    list(): Promise<Profile[]>
    create(profile: NewProfile): Promise<Profile>
    update(id: ProfileId, changes: Partial<NewProfile>): Promise<Profile>
    /** Decision 19: refuses while sessions run; moves the config dir to the Trash. */
    delete(id: ProfileId): Promise<void>
  }
  /** Decision 62. Slice 14a implements it. */
  accounts: {
    list(): Promise<Account[]>
    create(account: NewAccount): Promise<Account>
    update(id: AccountId, changes: Partial<NewAccount>): Promise<Account>
    /** Slice 100 (B2): turns the account switch "Start nested sessions without asking" on or off; returns the account. */
    setNestWithoutAsking(id: AccountId, on: boolean): Promise<Account>
    /** Slice 262a: ticks or unticks `fromId` on the list of accounts that may start and message on account `id` without a card. */
    setAllowedFrom(id: AccountId, fromId: AccountId, on: boolean): Promise<Account>
    /** Slice 111 (B11): takes a connector tool off the account's always allowed list. Adding happens only through a card answer. */
    removeAlwaysAllowedTool(id: AccountId, toolName: string): Promise<Account>
    /** Refuses while a session of the account runs or a profile is attached; moves the config dir to the Trash. */
    delete(id: AccountId): Promise<void>
    status(id: AccountId): Promise<AccountStatus>
    /** Starts `claude auth login --claudeai` in the account's config dir; output arrives as `account:auth-output`. */
    login(id: AccountId): Promise<AccountStatus>
    /** Kills the running login of the account (SIGTERM, SIGKILL after 3 s); the pending `login` resolves with `cancelled: true`. Does nothing when no login runs. */
    cancelLogin(id: AccountId): Promise<void>
    /** Writes a code the browser showed to the stdin of the running login. At most 512 characters, no control characters; throws when no login runs. */
    submitLoginCode(id: AccountId, code: string): Promise<void>
    /** Copilot only: cancels a running browser login of this account and starts the device-code login; the code arrives as account:auth-output. */
    loginWithCode(id: AccountId): Promise<AccountStatus>
    logout(id: AccountId): Promise<void>
    acknowledgeAccountChange(id: AccountId): Promise<void>
    /** Decision 63: the MCP servers a profile can select. */
    mcpServers(): Promise<McpServerOption[]>
    /** Slice 186a (B3): asks the server at `baseUrl` (GET /api/tags, POST /api/show per model) which models it has and which can use tools. Never throws for a server problem: the result says why. */
    localModels(input: { baseUrl: string; token: string }): Promise<LocalModelsResult>
    /** Slice 186a (B3): one local model account per name (1 to 20), each checked against a fresh server answer; all or none. */
    createLocal(input: { baseUrl: string; token: string; contextWindow: number; models: string[] }): Promise<Account[]>
    /** Slice 186a (B3): changes the address, the token or the context window (never the model), checks the server once and returns the account. */
    updateLocal(id: AccountId, changes: { baseUrl?: string; token?: string; contextWindow?: number }): Promise<Account>
    /** Slice 186a (B9.2): whether a context window variable of `claude` is proven, so the field is shown. */
    localCompact(): Promise<boolean>
  }
  /**
   * Slice 19b (decision 113): what is added to an ACCOUNT, for every profile on it, in new sessions. MCP servers are kept in Dozer' own file
   * (`accounts/<id>/mcp-servers.json`), facts only come back (`source: 'this account'`). No login method: Authenticate is a follow-up.
   * Slice 19c: marketplace plugins, installed by `claude plugin ...` under the account's config dir (one command at a time per account, only on a user
   * action). `plugins` and `marketplaces` read local files and make no CLI call. A failure rejects with the CLI's own error text.
   */
  extensions: {
    mcpServers(accountId: AccountId): Promise<McpServerOption[]>
    /** Validates first; refuses a name the account has and a corrupt file; returns the account's servers. */
    addMcpServer(accountId: AccountId, server: AccountMcpServerInput): Promise<McpServerOption[]>
    removeMcpServer(accountId: AccountId, name: string): Promise<McpServerOption[]>
    plugins(accountId: AccountId): Promise<AccountPlugin[]>
    marketplaces(accountId: AccountId): Promise<string[]>
    /** A path, `owner/repo` or a git or https address; refused when it holds a user name, a password or a query string. Returns the known marketplaces. */
    addMarketplace(accountId: AccountId, source: string): Promise<string[]>
    availablePlugins(accountId: AccountId): Promise<AvailablePlugin[]>
    /** `acceptCommandSha256` only after the user confirmed the command shown by a `confirm-command` result. */
    installPlugin(accountId: AccountId, id: string, acceptCommandSha256?: string): Promise<PluginInstallResult>
    uninstallPlugin(accountId: AccountId, id: string): Promise<AccountPlugin[]>
    /** The `userConfig` schema of an installed plugin (decision 115). */
    pluginOptions(accountId: AccountId, id: string): Promise<PluginOptionField[]>
    /** Saves non-sensitive options through stdin; returns the schema again. */
    configurePlugin(accountId: AccountId, id: string, values: Record<string, string>): Promise<PluginOptionField[]>
    /** Slice 154: as `panel.copyLoginCommands`, for a server added to the account. */
    copyLoginCommands(accountId: AccountId, name: string): Promise<LoginCommandsResult>
  }
  sessions: {
    list(): Promise<SessionSummary[]>
    /** Slice 127a (decisions 1491, 1498): the open Dozer sessions (not done), needs-me first, then working, then the rest by newest activity; at most `MAX_OPEN_ROWS`, `more` counts the cut ones. */
    listOpen(): Promise<{ sessions: SessionSummary[]; more: number }>
    start(request: NewSessionRequest): Promise<SessionSummary>
    /** Slice 45: starts a plain chat on an account (no profile, no folder, no file tools). */
    startChat(request: NewChatRequest): Promise<SessionSummary>
    /** Slice 45: the real path of the folder every chat runs in; a session is a chat exactly when its `projectPath` is this. */
    chatFolder(): Promise<string>
    /** Slice 45: the models of an account for a chat's picker (the profile-less form of `models`). */
    chatModels(accountId: AccountId): Promise<ModelList>
    send(id: SessionId, text: string, attachments?: SendAttachment[]): Promise<void>
    answer(id: SessionId, requestId: string, answer: PermissionAnswer): Promise<void>
    stop(id: SessionId): Promise<void>
    markDone(id: SessionId): Promise<void>
    markRead(id: SessionId): Promise<void>
    rename(id: SessionId, title: string): Promise<void>
    setModel(id: SessionId, model: string | null): Promise<void>
    setPermissionMode(id: SessionId, mode: PermissionMode): Promise<void>
    /** Slice 68 (add-only): the reasoning effort of a Codex session or chat; null = the model's default. Takes effect with the next turn. */
    setEffort(id: SessionId, effort: string | null): Promise<void>
    /** Slice 68 (add-only): the mode of a Codex session (not of a chat). Takes effect with the next turn. */
    setCodexMode(id: SessionId, mode: CodexMode): Promise<void>
    /** Slice 75 (decisions 790-798, add-only): a picture of a Codex session as a data URL, or the error `This picture is no longer available.` */
    picture(id: SessionId, itemId: string): Promise<{ dataUrl: string; bytes: number; width: number | null; height: number | null }>
    /** Slice 75: shows the picture's file in the Finder. */
    revealPicture(id: SessionId, itemId: string): Promise<void>
    /** Slice 75: asks where to save a copy of the picture and copies it there; `saved` is false when the dialog was cancelled. */
    savePicture(id: SessionId, itemId: string): Promise<{ saved: boolean; path: string | null }>
    /** Slice 75 (P4): grants the picture's file and returns it as an attachment for the next message. */
    attachPicture(id: SessionId, itemId: string): Promise<PickedFile>
    /** Slice 74a (add-only): the mode of a Copilot session (not of a chat). Takes effect with the next message. */
    setCopilotMode(id: SessionId, mode: CopilotMode): Promise<void>
    /** Slice 12: the models to offer for a profile (null: no profile chosen yet). The SDK's list once a session ran, else a static fallback. */
    models(profileId: ProfileId | null): Promise<ModelList>
    /** Slice 42: what `/` can run in this session. `opening` is true only when the menu just opened; only then may a list-only process start. */
    commands(id: SessionId, opening: boolean): Promise<CommandList>
    /** Full event log of a live session, for a renderer that (re)opens it. */
    events(id: SessionId): Promise<ChatEvent[]>
    /** Slice 08, decision 23: the session the user is looking at (null: none, or the window is in the background). It gets no notifications. */
    setViewed(id: SessionId | null): Promise<void>
    /**
     * Slice 21 (decision 99): the sessions on screen right now, both panes of a split (at most 8). None of them gets a
     * notification (decision 23). `setViewed(id)` is kept and equals `setVisible(id === null ? [] : [id])`. An empty list means
     * "nothing is viewed" (window in the background, no workspace open).
     */
    setVisible(ids: SessionId[]): Promise<void>
    /** Slice 08, decision 22: the quit dialog was confirmed; interrupts every working session, marks it resumable, then quits. */
    confirmQuit(): Promise<void>
    /** Slice 08: the quit dialog was dismissed; the next quit asks again. */
    cancelQuit(): Promise<void>
    /** Slice 08: project folders of recent sessions, newest first (projectsRepo.recent), for the new-session dialog. */
    recentProjects(): Promise<string[]>
    /** Slice 08: native folder picker (dialog.showOpenDialog in main); null when cancelled. */
    pickFolder(): Promise<string | null>
    /** Decision 79 (add-only): native multi-file picker (dialog.showOpenDialog in main). Cancelled: an empty list. The paths it returns may be sent as attachments. */
    pickFiles(): Promise<PickedFile[]>
    /** Slice 122e (B5.1): the sub-folders of a folder of the machine this runs on (`null`: its home). While a window shows a host this lists the host's disk. */
    listFolders(path: string | null): Promise<RemoteFolderList>
    /** Slice 122e (B5.2): like `pickFiles`, but every file travels as a data URL (at most 5 MiB) and no path is granted; for a window that shows a host. */
    pickFilesByValue(): Promise<PickedValueFiles>
    /** Decisions 77, 78, 102, 103: every project folder with its active sessions, Done and history group, remembered profile; open spaces first, then newest activity. Hidden spaces are included, flagged. A space is a repo root or a folder Dozer started in (decision draft, slice 30). */
    spaces(): Promise<Space[]>
    /** Decision 78: moves a space to "Hidden spaces". Nothing is deleted; starting a session there shows it again. */
    hideSpace(path: string): Promise<void>
    unhideSpace(path: string): Promise<void>
    /** Slice 90 (B5): per hidden space (keyed by path) what Remove and Trash may do. */
    spaceDeleteStates(): Promise<Record<string, SpaceDeleteState>>
    /** Slice 90 (B6): uncommitted changes and commits not on any remote of the folder; never throws. */
    spaceGitCheck(path: string): Promise<SpaceGitCheck>
    /** Slice 90 (B7): takes a hidden space out of Dozer. Nothing on disk changes. Rejects with the reason when it may not. */
    removeSpace(path: string): Promise<void>
    /** Slice 90 (B8): moves the folder and the archive copies of its sessions to the macOS Trash and hides those sessions everywhere. */
    trashSpace(path: string): Promise<{ failedHistoryFiles: number }>
    /** Slice 90 (B9): when the session was moved to the Trash, or null. */
    trashedAt(sessionId: SessionId): Promise<IsoDate | null>
    /** Decision 88: pins `profileId` as the default profile of the space at `path`; null clears the pin. Unknown or deleted profile: rejected. */
    setSpaceDefaultProfile(path: string, profileId: ProfileId | null): Promise<void>
    /** Slice 102: adds (true) or removes (false) a space from the favorites. A hidden space is refused: `Unhide the space first`. */
    setSpaceFavorite(path: string, favorite: boolean): Promise<void>
    /** Decision 90: what a handover of `id` would copy and where it could go. Writes nothing. */
    handoverPreview(id: SessionId): Promise<HandoverPreview>
    /** Decision 90: copies the transcript to the profile's account, marks `id` Done and returns the new, not yet started session. */
    continueOnAccount(id: SessionId, profileId: ProfileId): Promise<SessionSummary>
    /** Slice 45c (B22): like `continueOnAccount` for a chat, which has no profile: copies the transcript to the account and returns the new chat. */
    continueChatOnAccount(id: SessionId, accountId: AccountId): Promise<SessionSummary>
    /** Slice 152c: the Assistant's account and its open chat. */
    assistantStatus(): Promise<AssistantStatus>
    /** Slice 152c: stores the account of the Assistant (a Claude account only). */
    setAssistantAccount(accountId: AccountId): Promise<AssistantStatus>
    /** Slice 152c: selects the open Assistant chat, or starts one; sends `firstMessage` to an idle one. */
    openAssistant(request: OpenAssistantRequest): Promise<OpenAssistantResult>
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
  /** Decision 104. */
  settings: {
    get(): Promise<AppSettings>
    /** Validates (`Unknown setting: <key>`, `usageMeter must be true or false`), saves, applies at once, emits `settings:changed`. */
    update(changes: Partial<AppSettings>): Promise<AppSettings>
    /** Slice 119b: the Windows taskbar overlay (a `data:image/png;base64,` URL of at most 65,536 characters, or null to clear). Does nothing off Windows. */
    setTaskbarBadge(png: string | null, description: string): Promise<void>
  }
  /** Decision 104. */
  usage: {
    /** The account's current figures; null when the meter is off, nothing is known, or no process of the account runs. Never calls the SDK. */
    get(accountId: AccountId): Promise<AccountUsage | null>
    /** Slice 49: the account's status for the account and profile screens. Never calls the SDK. */
    status(accountId: AccountId): Promise<AccountUsageStatus>
    /** Slice 169: the figures of the account's current window, oldest first; memory only, since app start. */
    samples(accountId: AccountId): Promise<UsageSample[]>
    /** Slice 49: `open` skips figures younger than 60 s; `refresh` always asks (60 s limit, trailing call). Resolves at once. */
    fetch(accountId: AccountId, reason: 'open' | 'refresh'): Promise<void>
  }
  /** Slice 50: the update from the signed GitHub release, found and staged with the user's own `gh`. */
  updates: {
    status(): Promise<UpdateStatus>
    /** Resolves when the check (and any download) ends; never rejects, the outcome is in the status. Runs also when the switch is off. */
    check(): Promise<void>
    /** Rejects `No update is ready.` unless the status is `ready`. Quits the app; the update installs and the app reopens. */
    restart(): Promise<void>
  }
  /** Decisions 93-96: one interactive shell per live Dozer session, in its folder, on its account. */
  terminal: {
    attach(sessionId: SessionId): Promise<TerminalSnapshot>
    run(sessionId: SessionId, text: string): Promise<TerminalRunResult>
    /** Slice 96: types the fixed command claude into the session's shell, with Run's checks but without Run's capture (no composer draft). Claude sessions only. */
    signIn(sessionId: SessionId): Promise<TerminalRunResult>
    input(sessionId: SessionId, data: string): Promise<void>
    resize(sessionId: SessionId, cols: number, rows: number): Promise<void>
    restart(sessionId: SessionId): Promise<TerminalSnapshot>
  }
  /** Slice 17b (decisions 133-137, 152-154): the project's files for the right panel. Main validates every path against the project and the session's chat paths. */
  files: {
    list(sessionId: SessionId, dir: string): Promise<FileListing>
    read(sessionId: SessionId, path: string): Promise<FilePreview>
    /** Decision 135: refuses a file that runs when opened. */
    open(sessionId: SessionId, path: string): Promise<void>
    reveal(sessionId: SessionId, path: string): Promise<void>
    /** Slice 47: opens the session's own project folder in VS Code. Main takes no path from the renderer. */
    openInVsCode(sessionId: SessionId): Promise<void>
    /** Slice 89: reveals a listed space's folder in Finder (selected in its parent). Rejects `Not a space: ...` for any other path. */
    revealSpace(path: string): Promise<void>
    /** Slice 89: opens a listed space's folder in VS Code (decisions 360-364). Rejects `Not a space: ...` for any other path. */
    openSpaceInVsCode(path: string): Promise<void>
    /** Watches that one file for the session (replacing the session's previous watcher); `null` stops it. */
    watch(sessionId: SessionId, path: string | null): Promise<void>
    /** Slice 153: writes the text of a project file in place; project files only. Rejects with a text for the user; resolves `{ ok: false }` for a changed or missing file. */
    write(sessionId: SessionId, path: string, text: string, base: FileWriteBase): Promise<FileWriteResult>
  }
  /** Slice 57: read-only git of a space (hardened git, decision 496 and following). The path must be a listed space. */
  git: {
    changes(path: string): Promise<SpaceChanges | null>
    /** 57b: every uncommitted change and up to 50 unpushed commits, as patches. */
    diff(path: string): Promise<SpaceDiff>
    /** 57b: opens (or focuses) the Changes window of the space. */
    openDiffWindow(path: string): Promise<void>
    /** 57b: opens a file of the last diff in VS Code; rejects `Not a changed file` for any other. */
    openFile(path: string, file: string): Promise<void>
  }
  /** Slice 17b: the Environment section. Slice 17c: context, connectors and tasks. Main resolves the session and validates every argument. */
  panel: {
    environment(id: SessionId): Promise<SessionEnvironment>
    /** The last known context usage; `null` before a process ever answered. Never `detail: 'full'`. */
    context(id: SessionId): Promise<ContextUsageView | null>
    /** The MCP servers of the session; without a process, the configured ones as `not_started`. The `config` of a server never leaves main. */
    connectors(id: SessionId): Promise<ConnectorView[]>
    reconnect(id: SessionId, name: string): Promise<void>
    tasks(id: SessionId): Promise<TaskView[]>
    stopTask(id: SessionId, taskId: string): Promise<void>
    /** Slice 154: main writes the server's login commands to the clipboard; the config never reaches the renderer. */
    copyLoginCommands(id: SessionId, name: string): Promise<LoginCommandsResult>
  }
  /** Slice 88b: scheduled prompts (decisions 993-1027). Main validates every argument; the renderer is untrusted. */
  schedules: {
    list(): Promise<ScheduleView[]>
    get(id: ScheduleId): Promise<ScheduleDetail>
    update(id: ScheduleId, patch: SchedulePatch): Promise<{ ok: true; schedule: ScheduleView } | { ok: false; error: string }>
    setPaused(id: ScheduleId, paused: boolean): Promise<ScheduleView>
    runNow(id: ScheduleId): Promise<{ ok: true; sessionId: SessionId } | { ok: false; reason: string }>
    remove(id: ScheduleId): Promise<void>
    /** Clears the schedule's attention (the user opened its screen). */
    markSeen(id: ScheduleId): Promise<void>
    /** B6.7: a closed scheduled run goes back to idle. */
    reopenRun(sessionId: SessionId): Promise<void>
  }
  /** Slice 210: operators. Main validates every argument. */
  operators: {
    /** Every operator, removed ones included. */
    list(): Promise<Operator[]>
    create(input: NewOperator): Promise<OperatorResult>
    update(id: OperatorId, changes: OperatorChanges): Promise<OperatorResult>
    remove(id: OperatorId): Promise<OperatorResult>
    restore(id: OperatorId): Promise<OperatorResult>
    startConversation(id: OperatorId, request?: { firstMessage?: string }): Promise<SessionSummary>
    /** Slice 212 (B1.2): the spaces of an operator. */
    addSpace(id: OperatorId, path: string, computer?: string): Promise<OperatorResult>
    removeSpace(id: OperatorId, path: string, computer?: string): Promise<OperatorResult>
    setAlwaysAllow(id: OperatorId, path: string, on: boolean, computer?: string): Promise<OperatorResult>
    /** Slice 211 (B4): the memory of an operator; each answers `This operator keeps no memory.` without `keepMemory`. */
    memory(id: OperatorId): Promise<MemoryResult<{ memory: OperatorMemory }>>
    noteRead(id: OperatorId, file: string): Promise<MemoryResult<{ title: string; text: string; version: string }>>
    noteSave(id: OperatorId, input: { file?: string; title: string; text: string; base?: { version: string; overwrite?: boolean }; createOnly?: boolean }): Promise<MemoryResult<{ file: string; version: string }>>
    noteRemove(id: OperatorId, file: string): Promise<MemoryResult>
    noteRestore(id: OperatorId, removedFile: string): Promise<MemoryResult<{ file: string }>>
    inboxAddText(id: OperatorId, text: string): Promise<MemoryResult<{ name: string }>>
    inboxAddFile(id: OperatorId, file: { name: string; data: Uint8Array }): Promise<MemoryResult<{ name: string }>>
    inboxRead(id: OperatorId, name: string, done: boolean): Promise<MemoryResult<{ kind: 'text'; text: string } | { kind: 'other'; size: number }>>
  }
  /** Slice 97: Agent Brain. */
  brain: {
    /** Slice 97: grants between open sessions, pending requests and last output of live sessions. */
    snapshot(): Promise<BrainSnapshot>
    /** Slice 169: state changes since `since` plus the state each session had at `since`; at most 24 h kept. */
    history(since: IsoDate): Promise<SessionStateChange[]>
  }
  /** Slice 112: the built-in browser (decisions 1270-1291). Main validates every argument; the renderer is untrusted. */
  browser: {
    state(sessionId: SessionId): Promise<BrowserState>
    /** An address that `openableUrl` refuses rejects with `Only http and https addresses can be opened.` Makes the page when there is none. */
    navigate(sessionId: SessionId, url: string): Promise<void>
    back(sessionId: SessionId): Promise<void>
    forward(sessionId: SessionId): Promise<void>
    reload(sessionId: SessionId): Promise<void>
    setBounds(sessionId: SessionId, host: 'panel' | 'window', rect: BrowserBounds | null): Promise<BrowserBoundsResult>
    answerDownload(sessionId: SessionId, downloadId: string, answer: 'save' | 'refuse'): Promise<void>
    /** Slice 112c (B8.1): the page of the session in a window of its own (made first when there is none). */
    popOut(sessionId: SessionId): Promise<void>
    /** Slice 112c (B8.4): the page back to the panel; its window closes. */
    bringBack(sessionId: SessionId): Promise<void>
    /** Slice 146: hides the passkey hint bar of this session's page until its next load of a passkey page. */
    dismissPasskeyHint(sessionId: SessionId): Promise<void>
    /** Slice 254: a new empty tab, shown at once. Rejects with `This session has 8 tabs, the most it can have. Close one first.` at 8. */
    newTab(sessionId: SessionId): Promise<void>
    /** Slice 254: the tab the user sees. Claude's tab does not change. */
    selectTab(sessionId: SessionId, tabId: number): Promise<void>
    closeTab(sessionId: SessionId, tabId: number): Promise<void>
    dismissTabLimitHint(sessionId: SessionId): Promise<void>
  }
  /** Slice 122: remote hosts. */
  remote: {
    /** B2.10: whether this Mac serves other Macs, and who is attached. */
    serving(): Promise<import('./remote').RemoteServing>
    /** 122d, B3.4: the client side: what this window shows. */
    status(): Promise<import('./remote').RemoteStatus>
    /** 122d, B3.1: the hosts of the Remote hosts card. */
    hosts(): Promise<import('./remote').RemoteHostEntry[]>
    addHost(name: string, target: string): Promise<import('./remote').RemoteHostEntry[]>
    removeHost(id: string): Promise<import('./remote').RemoteHostEntry[]>
    /** 122d, B3.5: attach this window to a host; resolves with the outcome (`attached` or `failed`). */
    attach(id: string): Promise<import('./remote').RemoteStatus>
    /** 122d, B3.6: back to this Mac. */
    detach(): Promise<import('./remote').RemoteStatus>
    /** Slice 127b (decisions 1493-1496): the open sessions per host, taken over the background connections; while attached, This Mac first. */
    open(): Promise<import('./remote').RemoteOpenGroup[]>
    /** Slice 127b: a try at once on the background connection of this host. */
    retryWatch(hostId: string): Promise<void>
    /** Slice 128a (decisions 1502, 1508): the session open inline now (null: none); its calls and events follow it to its Mac (hostId null: this Mac while the window shows a host). */
    setInline(target: { hostId: string | null; sessionId: SessionId } | null): Promise<void>
    /** Slice 135 (P5): holds a full connection to this host for the start dialog; resolves when it is live, rejects with the reason. */
    dialogOpen(hostId: string): Promise<void>
    /** Slice 135: ends the dialog's hold; the full connection goes back to the inline session's Mac (or none). */
    dialogEnd(): Promise<void>
    hostSpaces(hostId: string): Promise<Space[]>
    hostProfiles(hostId: string): Promise<{ profiles: Profile[]; accounts: Account[] }>
    hostFolders(hostId: string, path: string | null): Promise<RemoteFolderList>
    /** Slice 135: `sessions:start` on that Mac; on success the folder is remembered for `spacePath`. */
    startOnHost(hostId: string, input: { spacePath: string; profileId: ProfileId; projectPath: string }): Promise<SessionSummary>
    spaceLinks(): Promise<SpaceLink[]>
    /** Slice 215: the operators of the other Macs, over the background connections. Empty while the window shows a host. */
    operators(): Promise<import('./remote').RemoteOperatorGroup[]>
    /** Slice 215: `operators:startConversation` on that Mac. */
    startOperatorConversation(hostId: string, operatorId: OperatorId, request?: { firstMessage?: string }): Promise<SessionSummary>
    /** Slice 258g (B10.7): the computers the link calls reach, connected or not. */
    linkComputers(): Promise<import('./remoteLinks').LinkComputer[]>
    /** Slice 258g (B10.7): the spaces of a connected computer. */
    linkSpaces(computer: string): Promise<Array<{ name: string; path: string }>>
  }
  /** Slice 152b: what the banner after an update needs; it asks once at mount. */
  help: {
    status(): Promise<HelpStatus>
    /** The banner of the current version is not shown again. */
    dismissBanner(): Promise<void>
  }
  /** Slice 190e (P9): the one notice after the data moved to ~/.dozer. `show` while `moved.json` says `noticeDismissed: false`. */
  app: {
    moveNotice(): Promise<{ show: boolean }>
    dismissMoveNotice(): Promise<void>
  }
  on<E extends keyof DozerEvents>(event: E, handler: (payload: DozerEvents[E]) => void): () => void
}

export interface DozerEvents {
  'session:event': { sessionId: SessionId; event: ChatEvent }
  'session:summary': SessionSummary
  /** Decision 62. */
  'account:auth': { accountId: AccountId; status: AccountStatus }
  'account:auth-output': { accountId: AccountId; text: string }
  'archive:progress': ArchiveProgress
  /** Decision 22: main asks the renderer to show the quit dialog with the working sessions. */
  'app:quit-requested': { workingSessions: SessionSummary[] }
  /** Slice 08: a notification was clicked; the renderer selects that session. */
  'app:select-session': { sessionId: SessionId }
  /** Decision 104. */
  'settings:changed': AppSettings
  /** Slice 119b: on Windows, the number of waiting sessions changed (or a window loaded); the renderer draws the taskbar badge. */
  'overview:waiting-count': { count: number }
  /** Decision 104: new figures for an account, or null when they went away. */
  'usage:changed': { accountId: AccountId; usage: AccountUsage | null }
  /** Slice 49: the status of an account changed. */
  'usage:status': { accountId: AccountId; status: AccountUsageStatus }
  /** Slice 50: the update status changed. */
  'updates:status': UpdateStatus
  /** Decisions 93-96: output of a session's shell, coalesced for 8 ms; `seq` of the last chunk. Never persisted (P9). */
  'terminal:data': { sessionId: SessionId; generation: number; seq: number; data: string }
  'terminal:exit': { sessionId: SessionId; generation: number; exitCode: number | null; signal: number | null }
  /** Slice 94: a Run click's command ended (or 2 minutes passed, or the shell went away): its captured output. Memory only (decision 100 P9). */
  'terminal:runOutput': TerminalRunOutput
  /** Slice 17b (decision 152): the previewed file of this session changed or went away. */
  'files:changed': { sessionId: SessionId; path: string; deleted: boolean }
  /** Slice 17c: the tasks of a session, at most every 500 ms per session. */
  'session:tasks': { sessionId: SessionId; tasks: TaskView[] }
  /** Slice 42: the commands of this profile and folder changed (a list run ended or failed, or the CLI pushed a new list). Ask `sessions.commands(id, false)`. */
  'sessions:commands-changed': { profileId: ProfileId; projectPath: string }
  /** Slice 88b: a schedule or one of its runs changed; the payload is the whole list. */
  'schedules:changed': ScheduleView[]
  /** Slice 210: an operator was made, changed, removed or restored; the payload is the whole list, removed ones included. */
  'operators:changed': Operator[]
  /** Slice 211: the notes, log or inbox of an operator changed (by the user or by the operator's tools). */
  'operators:memory-changed': { operatorId: OperatorId }
  /** Slice 215: the operators of the other Macs changed (a list, a state). The payload is the whole list of groups. */
  'remote:operators': import('./remote').RemoteOperatorGroup[]
  /** Slice 258g (B10.7): the list of `remote.linkComputers()`, when it changes. */
  'remote:link-computers': import('./remoteLinks').LinkComputer[]
  /** Slice 97 (B2): a session read or waits on another. Memory only. */
  'brain:spark': BrainSpark
  /** Slice 97 (B3.2): a grant, a pending request or a last output changed; at most one per second. Ask `brain.snapshot()` again. */
  'brain:changed': Record<string, never>
  /** Slice 169: a session changed state (never coalesced); the history keeps it for 24 h. */
  'brain:state': SessionStateChange
  /** Slice 112 (B2.6): the state of a session's page changed; at most one per 100 ms per session. */
  'browser:state': { sessionId: SessionId; state: BrowserState }
  /** Slice 112 (B5.5): a browser tool ran or a download waits; `reveal` asks the panel to open on the Browser tab. */
  'browser:activity': { sessionId: SessionId; reveal: boolean }
  /** Slice 122 (B2.10): this Mac's host socket started, stopped, failed or gained or lost a client. */
  'remote:serving': import('./remote').RemoteServing
  /** Slice 122d (B3.4): the client's state changed. Always this Mac's own event. */
  'remote:status': import('./remote').RemoteStatus
  /** Slice 127b (decision 1496): the groups of `remote.open()` changed. Always this Mac's own event. */
  'remote:open': import('./remote').RemoteOpenGroup[]
  /** Slice 127b (decision 1494): a notice about a watched session was clicked; the window switches to that Mac (null: this Mac) and opens the session. */
  'remote:open-session': { hostId: string | null; sessionId: SessionId }
  /** Slice 128a (decision 1510): the state of the session open inline changed. Always this Mac's own event. */
  'remote:inline': { state: 'open' | 'reconnecting' | 'failed'; hostId: string | null; name: string; error: string | null }
  /** Slice 128b (rule 12): a summary of the session open inline, from either side. Never a `session:summary`, so it stays out of every list of the window. */
  'remote:inline-summary': SessionSummary
}

/** Slice 112 (B6): a download that waits for the user's answer. */
export interface PendingDownload {
  id: string
  name: string
  site: string
  bytes: number | null
}
export type BrowserPlacement = 'parked' | 'panel' | 'window'
/** Slice 254: one tab of a session's browser. */
export interface BrowserTabInfo {
  id: number
  title: string
  /** '' for about:blank. */
  url: string
  loading: boolean
  /** The tab the user sees. */
  shown: boolean
  /** The tab Claude's tools work in. */
  claude: boolean
}
export interface BrowserState {
  exists: boolean
  /** '' when there is no page or it shows about:blank. */
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  placement: BrowserPlacement
  downloads: PendingDownload[]
  /** Slice 146: the page is Entra's passkey page and the user has not dismissed the hint. */
  passkeyHint?: boolean
  /** Slice 254: the tabs of the session, in opening order; [] when it has none. */
  tabs?: BrowserTabInfo[]
  /** Slice 254: a page asked for a ninth tab and the user has not dismissed the bar. */
  tabLimitHint?: boolean
}
export type BrowserBounds = { x: number; y: number; width: number; height: number }
export type BrowserBoundsResult = 'shown' | 'hidden' | 'too-narrow' | 'elsewhere' | 'no-page'

/** Slice 42: one row of the slash command menu (decisions 268-290). `description` is the SDK's text, `(project)` suffix included. */
export interface CommandRow {
  name: string
  description: string
  argumentHint: string
  builtin: boolean
  aliases: string[]
  /** Slice 73 (add-only): a Codex skill's group ('Your skills' | 'Project skills' | 'Codex skills'); the menu groups by it when set. */
  group?: string
}
export type CommandListState = 'ready' | 'loading' | 'failed'
export interface CommandList {
  state: CommandListState
  commands: CommandRow[]
  /** Slice 68 (add-only): a line to show instead of the list (a Codex session has no `/` menu yet). */
  note?: string
}

/** Slice 17b. `path` is absolute. */
export interface FileEntry {
  name: string
  path: string
  kind: 'file' | 'dir' | 'link'
  size: number | null
  /** Decision 136: a location the panel never shows. */
  locked: boolean
}
export interface FileListing {
  /** At most 5,000, folders first, then by name. */
  entries: FileEntry[]
  truncated: boolean
  /** All entries in the folder (more than `entries.length` when `truncated`). Add-only, slice 17b P-1. */
  total: number
}
interface PreviewBase {
  /** The resolved absolute path (not the real path of a link). */
  path: string
  size: number | null
  outsideProject: boolean
  /** Decision 135: false for a file that would run when opened. */
  openable: boolean
  openRefusedReason: string | null
}
/** Slice 153: whether the Files tab can edit a text file, decided by main from the open descriptor and the bytes. */
export type FileEditInfo =
  | { editable: true; /** `${size}:${mtimeMs}` of the file as read */ version: string; eol: 'lf' | 'crlf'; bom: boolean }
  | { editable: false; reason: string }
export interface FileWriteBase {
  /** `edit.version` of the read this text started from. */
  version: string
  eol: 'lf' | 'crlf'
  bom: boolean
  /** True: write even when the file changed since `version` (the Overwrite button). */
  overwrite: boolean
}
export type FileWriteResult = { ok: true; version: string } | { ok: false; reason: 'changed' | 'missing' }
export type FilePreview =
  | (PreviewBase & { kind: 'text'; text: string; truncated: boolean; language: string | null; edit?: FileEditInfo })
  | (PreviewBase & { kind: 'image'; dataUrl: string })
  | (PreviewBase & { kind: 'none'; reason: 'binary' | 'too_large' | 'missing' | 'folder' })
export interface SessionEnvironment {
  projectPath: string
  branch: string | null
  /** Slice 91: os.homedir(), for the `~` labels of the Files tab. */
  home?: string
}

export interface TerminalSnapshot {
  sessionId: SessionId
  /** 1 for the first shell of the session in this app run, +1 per restart. */
  generation: number
  state: 'running' | 'exited'
  /** Seq of the last chunk included in `buffer` (0: none yet). */
  seq: number
  /** The newest output, at most 524,288 chars. */
  buffer: string
  /** Basename of the shell: 'zsh' or 'bash'. */
  shell: 'zsh' | 'bash' | 'pwsh' | 'powershell'
  exitCode: number | null
  /** Round 1 of 24b (add-only): the signal that ended an exited shell, so a re-attach can say "ended by signal N"; null otherwise. */
  exitSignal?: number | null
  /** The foreground process name while a command runs; null when the shell is idle or exited. */
  busyProcess: string | null
}
export type TerminalRunResult = { ok: true } | { ok: false; reason: 'busy'; process: string } | { ok: false; reason: 'starting' }

/** Slice 94: one Run click's captured output. Memory only; never logged or persisted (decision 100 P9). */
export interface TerminalRunOutput {
  sessionId: SessionId
  /** The run text as written to the shell. */
  command: string
  end: 'ended' | 'running' | 'shellEnded'
  /** Only for `ended`. */
  exitCode: number | null
  /** Escape codes stripped, at most 20,000 chars, starting at a line start when cut. */
  output: string
  /** Chars cut from the front of the stripped text (a lower bound when `cutKnown` is false). */
  cutChars: number
  /** False when the raw buffer (200,000 chars) overflowed. */
  cutKnown: boolean
}

/** Slice 17c (P7): memory only, never persisted. */
export interface ContextUsageView {
  percentage: number
  totalTokens: number
  /** The raw window (`rawMaxTokens`). */
  maxTokens: number
  /** Tokens left before the CLI compacts on its own; `null` when auto-compact is off or the CLI gave no threshold. */
  untilAutoCompact: number | null
  /** Match on `id`, classify on `kind`, never on `name`. Zero-token rows are dropped. */
  categories: { id: string | null; name: string; tokens: number; kind: 'used' | 'free' | 'buffer' | 'deferred' }[]
  mcpTools: { serverName: string; count: number; tokens: number }[]
  memoryFiles: { path: string; type: string; tokens: number }[]
  at: IsoDate
  /** False for a snapshot kept from before (no process, or the call failed). */
  live: boolean
  /** Slice 81: the AI credits a Copilot session used so far (`session.usage_checkpoint.totalNanoAiu`); absent for Claude and Codex. */
  aiCreditsUsed?: number
}
/** Slice 17c. The server's `config` (env values, headers) is not carried. */
export interface ConnectorView {
  name: string
  state: 'connected' | 'failed' | 'needs-auth' | 'pending' | 'disabled' | 'not_started'
  /** `'this account'` for a server added to the session's account (decision 113), else the SDK's `source`. */
  source: string | null
  tools: string[]
  error: string | null
}
/** Slice 17c. */
export interface TaskView {
  id: string
  description: string
  state: 'running' | 'completed' | 'failed' | 'stopped' | 'ended_with_session'
  startedAt: IsoDate
  endedAt: IsoDate | null
  /** `parent_task_id` as sent; may name a task that is not in the list (rule T1). */
  parentTaskId: string | null
  /** `tool_use_id`; the join to the tool card (T7). */
  toolUseId: string | null
  subagentType: string | null
  lastToolName: string | null
  summary: string | null
  usage: { totalTokens: number; toolUses: number; durationMs: number } | null
}
