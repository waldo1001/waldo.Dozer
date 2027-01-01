import { randomUUID } from 'node:crypto'
import { lstatSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import type { McpSdkServerConfigWithInstance, Options } from '@anthropic-ai/claude-agent-sdk'
import {
  PERMISSION_MODES,
  type Account,
  type AccountId,
  type AttachmentNote,
  type ChatEvent,
  type DozerEvents,
  type CodexMode,
  type CopilotMode,
  type CommandList,
  type CommandRow,
  type ConnectorView,
  type ContextUsageView,
  type HandoverPreview,
  type ModelList,
  type NewChatRequest,
  type NewSessionRequest,
  type Operator,
  type OperatorId,
  type OperatorSpace,
  type PermissionAnswer,
  type PickedFile,
  type PermissionMode,
  type PermissionRequest,
  type Profile,
  type ProfileId,
  type SendAttachment,
  type SessionId,
  type SessionSummary,
  type TaskView,
  type UsageWindow,
  type WaitingKind
} from '../../shared/contracts'
import { isChatPath } from '../../shared/chat'
import { operatorAppend, operatorOfPath } from '../../shared/operators'
import { MEMORY_SERVER, MEMORY_TOOLS } from '../../shared/operatorMemory'
import type { OperatorMemoryPort } from '../operators/memory/port'
import type { OperatorProvidersPort } from '../operators/providers/port'
import type { OperatorReachPort } from '../operators/reach/port'
import { OPERATOR_SERVER, OPERATOR_TOOLS, pathKey, sameSpace, spaceNameOf, spacesOf } from '../../shared/operatorReach'
import { isCodexAccount, isCopilotAccount, isLocalAccount, providerOf, withProvider } from '../../shared/provider'
import { LIST_MAX, MESSAGE_CARDLESS_MAX, MESSAGE_MAX, NESTED_MAX_OPEN, NESTED_TITLE_MAX, nestedHeader, parseNestedHeader, type NestedDirection, type NestedFrom } from '../../shared/nestedSessions'
import { parseSessionRef, sessionRefOf, sessionLinkOf } from '../../shared/sessionLinks'
import { canTransition, transition, type SessionEvent } from '../../shared/sessionState'
import { refusedCommand, toCommandRows } from '../../shared/slashCommands'
import { formatBytes, usageLimitFrom, usageNoticeText } from '../../shared/usageLimit'
import type { HandoverCopyResult } from '../handover/copy'
import { HANDOVER_REPLAY_LIMITS, copilotHandoverText, wrapHandover, type CopilotHandoverMeta, type CopilotHandoverText } from '../handover/copilot'
import type { HandoverSource } from '../handover/source'
import { chatHandoverTargets, handoverAllowed, handoverTargets } from '../handover/targets'
import type { CodexConnection } from '../codex/connection'
import type { CopilotAccountClient } from '../copilot/connection'
import { historyEvents, type HistoryLoad, type HistorySubject } from './history'
import { createBrainChangeNotifier, type BrainChangeNotifier } from '../brain/changed'
import { TokenCounter } from '../brain/tokens'
import { log } from '../platform/log'
import { paths } from '../platform/paths'
import { SDK_DELIVERY } from '../setups/argv'
import { sessionSetupOptions } from '../setups/options'
import { defaultRunFiles, type RunFiles } from '../setups/runFiles'
import { buildUserMessage, inspectPath, type BuiltMessage } from './attachments'
import { grantPath } from './pickFiles'
import type { CodexHost } from './codex/host'
import { buildCopilotSendWithNotes, type CopilotSend } from './copilot/attachments'
import { copilotRunMode } from './copilot/chat'
import type { CopilotHost } from './copilot/host'
import { copilotModelsFallback, createCopilotModels, type CopilotModels } from './copilot/models'
import { createCopilotRunner, type CopilotRunner } from './copilot/runner'
import { copilotSetup, type CopilotSetup } from './copilot/setup'
import { SKILLS_AFTER_FIRST_MESSAGE_COPILOT } from './copilot/skills'
import { buildCodexInputWithNotes } from './codex/attachments'
import { codexModelsFallback, createCodexModels, type CodexModels } from './codex/models'
import { connectorViews } from './codex/panel'
import { createCodexRunner, SKILLS_AFTER_FIRST_MESSAGE, type CodexRunner } from './codex/runner'
import { inspectPicture, NO_PICTURE, readPicture, type PictureInfo } from './codex/pictures'
import { copilotPictureDir, PICTURE_ID } from './copilot/pictures'
import { archivePictureCandidates, codexReplay } from '../archive/codexReplay'
import { SESSION_DIR } from '../archive/copy/copilotLayout'
import { copilotEventsSource, copilotReplay, copilotSessionFile, type CopilotEventsSource } from '../archive/copilotReplay'
import type { ReplayOptions } from '../archive/replay'
import { codexSetup, type CodexSetup } from './codex/setup'
import type { UserInput } from './codex/translate'
import { CHAT_SYSTEM_PROMPT, CHAT_TITLE, CHAT_TOOLS, chatFolder } from './chat'
import { realOrGiven } from './realPath'
import { LoginCommandsError, loginCommandBlock, type LoginBlock } from '../mcp/loginCommands'
import type { SignInNote } from './mcpSignInNote'
import { CHROME_SKIPPED_TEXT, chromeLaunch, chromeNote, chromeNotConnected, chromeNotConnectedText, withChrome, type ChromeNote } from './chrome'
import { createCommandCatalog } from './commandCatalog'
import { runCommandList } from './commandList'
import { PromptQueue } from './input'
import { fallbackModelList, modelListFromSdk } from '../../shared/models'
import { PermissionBroker } from './permissions'
import { SessionToolGrants, isGrantableTool } from './toolGrants'
import { BROWSER_SERVER, browserToolName } from '../../shared/browser'
import { registeredBrowserTools, type BrowserPort } from '../browser/server'
import type { HelpPort } from '../help/server'
import { HELP_SERVER, HELP_TOOLS } from '../../shared/help'
import { ASSISTANT_ACTION_TOOLS, ASSISTANT_MAX_OPEN, ASSISTANT_SERVER, ASSISTANT_TITLE } from '../../shared/assistant'
import { listProfilesText, listSpacesText, resolveProfile, resolveTarget, type TargetDeps } from '../assistant/targets'
import { ASSISTANT_TOOLS, assistantSystemPrompt } from './assistant'
import { chainOf } from '../sessionLinks/instance'
import { DONE_TOOL, LINK_SERVER, LINK_TOOLS, MESSAGE_TOOLS, NEST_TOOL, SEND_TOOL, SPACE_TOOLS } from '../sessionLinks/server'
import { CardlessBrake, activityOf, renderMessageNotSent, renderMessageNotice, renderNotDelivered, renderSessionList, splitMessageNotice, type ListRow } from '../sessionLinks/messages'
import { redact } from '../archive/index/redact'
import { REMOTE_STARTERS_MAX, REMOTE_TITLE_MAX, REMOTE_WORKING_MAX, type LinkComputer, type LinkReply, type RemoteLinksPort } from '../../shared/remoteLinks'
import type { RemoteNoticeStore } from '../sessionLinks/remoteNotices'
import { formatSlot } from '../schedules/format'
import { runHeader } from '../schedules/runHeader'
import type { ScheduleRecord } from '../schedules/store'
import { scheduleToolNames, type ScheduleFlags, type ScheduleHandlers } from '../schedules/tools'
import { CODEX_RUN_MODES, COPILOT_RUN_MODES } from '../schedules/providerTools'
import { outcomeOf, renderNotSent, renderNotice, renderRunNotSent, splitNotice } from '../nested/notice'
import { waitingOn, type LinkSubject } from '../sessionLinks/view'
import type { LinkService, RemoteReadTarget } from '../sessionLinks/service'
import { codexModeWords, type CodexLinks } from './codex/linkTools'
import { copilotModeWords } from './copilot/linkTools'
import { toConnectorView, toContextUsageView, ACCOUNT_SOURCE } from './panelInfo'
import { TaskTracker } from './tasks'
import type { SessionRepository } from './repository'
import type { SdkClient, SdkQueryHandle } from './sdkClient'
import { isAuthFailureMessage, isAuthFailureText } from './authError'
import { createTranslateContext, permissionModeOf, translate, type TranslateContext } from './translate'

/** Handed to `onTurnFinished` after a session's first successful turn (slice 08 generates the title from it). */
export interface TurnFinishedInfo {
  summary: SessionSummary
  firstMessage: string
  firstReply: string
}

/** Decision 63: where a session's setup comes from. Real implementation: `src/main/setups` (see singleton.ts). */
export interface SetupSource {
  /** `~/.claude`, the setup source (decision 65). Read-only. */
  sourceDir: string
  /** Creates or repairs the profile's setup folder and returns its path (`ensureSetupDir`). */
  prepare(profile: Profile): string
  /** Parsed JSON, `undefined` when the file is missing, a throw when it is not valid JSON. */
  readJson(path: string): unknown
  exists?(path: string): boolean
}

/** Decision 90 (slice 22): what continuing a session on another account needs. Real implementation: `singleton.ts`. */
export interface HandoverDeps {
  listProfiles(): Profile[]
  listAccounts(): Account[]
  /** The transcript files of `summary` in its account (`sourceAccount`, undefined when deleted) or the archive; undefined when neither has it. */
  locate(summary: SessionSummary, sourceAccount: Account | undefined): Promise<HandoverSource | undefined>
  /** Adds the files to the target account's config dir: new files only (decision 90). */
  copy(source: HandoverSource, target: Account): Promise<HandoverCopyResult>
}

export type UsageRefreshReason = 'start' | 'rate_limit' | 'turn_end' | 'reset' | 'enabled' | 'coalesced'

/** Slice 27: what the usage meter needs from the manager. Real implementation: `src/main/usage/meter.ts`. */
export interface UsageHooks {
  runStarted(sessionId: SessionId, accountId: AccountId, run: Pick<SdkQueryHandle, 'usage'>): void
  runEnded(sessionId: SessionId): void
  refresh(accountId: AccountId, reason: UsageRefreshReason): void
  /** Slice 76a (B1.4): figures a running Codex session reported; no call. */
  ingest?(accountId: AccountId, windows: UsageWindow[]): void
}

/** Slice 45c (B22): where a handover goes: a profile (a session) or an account (a chat has no profile). */
type HandoverTarget = { kind: 'profile'; id: ProfileId } | { kind: 'account'; id: AccountId }

/** Slice 48 (decisions 366-389): what the manager needs from session links. Real implementation: `src/main/sessionLinks/instance.ts`. */
export interface SessionLinksPort {
  /** The links in text the user typed: a grant for each session that may be read; `isNew` when the grant did not exist yet. */
  recordLinks(reader: SessionSummary, text: string): Array<{ target: SessionSummary; isNew: boolean }>
  /** A handover of the reader: the continuation keeps its access. */
  copyGrants(fromId: string, toId: string): void
  /** A new in-process MCP server for one launch of `readerId`. */
  serverFor(readerId: string, opts?: { nest: boolean; message?: boolean; readAsk?: boolean; chrome?: ChromeNote; schedule?: ScheduleFlags; signIn?: SignInNote }): McpSdkServerConfigWithInstance
  /** Slice 88b (B4.2): true when the schedule tools are wired, so a launch may offer them. */
  schedule?: boolean
  /** Slice 213a (B3.3): the schedule tools' logic for a Codex or Copilot session's tool calls; absent (or undefined) where it is not wired. */
  readonly scheduleHandlers?: ScheduleHandlers | undefined
  /** Slice 62 (B9, P9): the parent may read the nested session it started. */
  grantChild(parentId: string, childId: string): void
  /** Slice 121 (B5.10): the sender may read the receiver after an allowed send. True when the grant is new. */
  grantRead(readerId: string, targetId: string): boolean
  /** Slice 258c (decision 2822): whether the stored grants hold this pair, for this exact id. A successful send leaves such a row. */
  hasGrant?(readerId: string, targetId: string): boolean
  /** Slice 78a (B2): the service behind the tools, for a Codex session's `item/tool/call`. Absent where it is not wired. */
  service?: Pick<LinkService, 'read' | 'wait' | 'start' | 'send' | 'list' | 'listSpaces' | 'listProfiles' | 'markDone'>
}

/** How long a handover waits for the source's `claude` process to end before it gives up. */
export const HANDOVER_STOP_TIMEOUT_MS = 5000

export interface SessionManagerDeps {
  sdk: SdkClient
  /** Slice 258: the other computers this one reaches, and the notices that wait for them. Absent: no other computer. */
  remoteLinks?: RemoteLinksPort
  remoteNotices?: RemoteNoticeStore
  /** Slice 258c (decision 2822): the switch `remoteLinks` of this computer. Absent: on. */
  remoteLinksOn?: () => boolean
  /** Slice 150: the app-wide switch, read at every launch and for every arriving suggestion. Absent: off. */
  promptSuggestions?: () => boolean
  /** Slice 111 (B7): stores a lasting grant on the account; throws on a store error. Absent in tests that do not need it: allow_always then throws `Always allow is not available.` */
  addAlwaysAllowedTool?(accountId: AccountId, toolName: string): void
  getProfile(id: ProfileId): Profile
  /** Decision 62: the account (login and config dir) of a profile or session. `undefined` for an unknown or deleted account. */
  getAccount(id: AccountId): Account | undefined
  /** User-scope MCP server configs by name, read at session start and handed to the run as an owner-only file (decisions 63, 80). */
  readMcpServerConfigs(names: string[]): Record<string, unknown>
  /**
   * Slice 19b (decision 113): the MCP servers added to an account, for every session on it. Throws when the file is corrupt: the session then
   * starts without them and says so. Absent in tests that have none.
   */
  readAccountMcpServers?(accountId: AccountId): Record<string, unknown>
  setup: SetupSource
  /** Decision 80: where the settings and MCP configs of a run are written, off the command line. Default: `<DOZER_HOME>/run`. */
  runFiles?: RunFiles
  repository: SessionRepository
  emit<E extends keyof DozerEvents>(event: E, payload: DozerEvents[E]): void
  loginShellPath?: () => Promise<string | undefined>
  /** bundledClaudePath() */
  claudePath: string
  now?: () => Date
  /** Slice 08: called after the first successful turn of a session, for title generation. Must not throw; errors are logged. */
  onTurnFinished?: (info: TurnFinishedInfo) => void
  /** Slice 08: a turn showed an authentication failure (decision 18). Called at most once per turn. */
  onAuthFailure?: (profileId: ProfileId, sessionId: SessionId) => void
  /** Decision 90: without it `handoverPreview` and `continueOnAccount` say they are not available. */
  handover?: HandoverDeps
  /** Slice 27 (decision 104): the usage meter. Without it nothing is measured. */
  usage?: UsageHooks
  /** Slice 29: the earlier conversation of a stored session. Without it, a stored session opens with today's notice only. */
  loadHistory?: (subject: HistorySubject, account: Account | undefined) => Promise<HistoryLoad>
  /** Slice 45 (B2): the real path of the chat folder. Default: `chatFolder()`, i.e. `<DOZER_HOME>/chat-cwd`. Tests inject a temp folder. */
  chatFolder?: () => string
  /** Slice 48: read-only links between sessions. Without it a launch is unchanged. */
  sessionLinks?: SessionLinksPort
  /** Slice 63 (P5): true only for the packaged copy in /Applications that is not a test copy; only then does a real session get `--chrome`. */
  chromeAllowed?: boolean
  /** Slice 68 (B1.4): one `codex app-server` per Codex session. Without it a Codex session says `Codex is not available.` */
  connectCodex?: (account: Account) => CodexConnection
  /** Slice 74a (B1.3): one runtime client per Copilot session. Without it a Copilot session says `Copilot is not available.` */
  openCopilot?: (account: Account) => CopilotAccountClient
  /** Slice 68: the app version, sent to Codex as `clientInfo.version`. */
  appVersion?: string
  /** Slice 77b: the archive folder a Codex replay reads when Codex cannot answer. Default: `<DOZER_HOME>/archive`. */
  archiveRoot?: () => string
  /** Slice 88b (B6.6, P35): a handover re-points the schedules whose source session it continues. */
  schedules?: { repointSource(fromId: string, toId: string): void }
  /** Slice 97 (B3.2): a pending request, a resolved one or a new assistant text changed what the brain shows; the caller coalesces. */
  brainChanged?: () => void
  /** Slice 169a (A1.4): every published summary of a session goes here; the history keeps the state changes. Without it nothing is recorded. */
  stateHistory?: { observe(summary: SessionSummary): void }
  /** Slice 112 (B5.1): the built-in browser. Without it a launch is unchanged. */
  browser?: BrowserPort
  /** Slice 152b (B9): the `dozer-help` server for project sessions. Without it a launch is unchanged. */
  help?: HelpPort
  /** Slice 152d (D1): the `dozer-assistant` server of an Assistant chat, and the spaces and profiles it may name. Without it the Assistant has no action tools. */
  assistant?: AssistantPort
  /**
   * Slice 210 (B3.3): the operator whose folder a session runs in, if any. Its name and instructions go into the system prompt of every
   * session in that folder that is not a chat: a conversation, a nested session and a scheduled run. Without it a launch is unchanged.
   */
  operatorOf?: (projectPath: string) => Pick<Operator, 'name' | 'instructions'> | undefined
  /**
   * Slice 211 (B5.1): the memory of the operator whose folder a session runs in, when it keeps memory: a `dozer-memory` server per launch, the memory
   * text appended after the operator's own, and the one tool of Claude Code (`Read`) let through inside the memory folder. Not for a chat.
   */
  operatorMemory?: OperatorMemoryPort
  /**
   * Slice 212 (B2.1): the reach of the operator whose folder a session runs in: a `dozer-operator` server per launch, the reach text appended after
   * the memory, the schedule tools of `dozer-links` and the linked start switched off, and the limits of `startFromOperator`. Not for a chat.
   */
  operatorReach?: OperatorReachPort
  /**
   * Slice 214a (B2, B4): the operator on a Codex or Copilot profile: its text joins the developer instructions or the system message, its memory and
   * reach tools ride beside the link tools, the memory folder is readable on Copilot, and a reopened Codex conversation says its tools are off. Not for a chat.
   */
  operatorProviders?: OperatorProvidersPort
}

/** Slice 152d: what the manager needs from the Assistant's actions. Real implementation: `src/main/assistant/instance.ts`. */
export interface AssistantPort {
  /** A new in-process server for one launch of the Assistant chat `sessionId`. */
  serverFor(sessionId: SessionId): McpSdkServerConfigWithInstance
  /** The spaces, profiles and accounts `start_session` resolves its target from. */
  targets(): TargetDeps
}

/** Slice 211 (B5.2, B6.2): the tool names of the memory server, and the setting that switches Claude Code's own memory off for those sessions (probe A1 OFF, docs/SDK-FACTS.md). */
const MEMORY_TOOL_NAMES: readonly string[] = MEMORY_TOOLS.map((name) => `mcp__${MEMORY_SERVER}__${name}`)
const MEMORY_SETTINGS = { autoMemoryEnabled: false }

/** The two cards the Assistant's actions raise from the manager (D3.6, D8). */
const START_SESSION_TOOL = 'mcp__dozer-assistant__start_session'
const READ_SESSION_TOOL = 'mcp__dozer-links__read_session'
/** Slice 212 (B3.6): the card of an operator's start in a space. */
const OPERATOR_START_TOOL = 'mcp__dozer-operator__start_in_space'

/** Slice 152d (D3): how a session the Assistant started is made (`startFromAssistant` only): the title the Assistant gave and who started it. */
export interface AssistantStart {
  title: string
  startedByAssistantId: SessionId
}

/** Slice 175 (B3.8): how a linked session is made (`startLinked` only): the title the starter gave and who started it. */
export interface LinkedStart {
  title: string
  linkedFromSessionId: SessionId
  /** Slice 258e (B8.6): the header of the first message when the starter is on another computer; else it is built from the starter here. */
  from?: NestedFrom
}

/** Slice 121 (B7): a message that waits for its receiver. `remote` (slice 258b): the computer its sender is on; absent for this one. */
interface PendingMessage {
  senderId: SessionId
  text: string
  remote?: string
}

/** A title as it goes into the header line of a message that crosses computers: masked, and on one line (U+2028 and U+2029 too). */
const headerTitle = (title: string): string => redact(title).replace(/[\s\u2028\u2029]+/g, ' ')

/** Slice 258b (B4.1): the answer to `links:peek`. */
export interface RemotePeek {
  id: SessionId
  title: string
  accountLabel: string
  provider: 'Claude' | 'Codex' | 'Copilot'
  projectPath: string
}

/** Slice 258c (B6.7): the ids of the last notices taken from each computer. */
const TAKEN_NOTICES_MAX = 500

const collapsed = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, ' ')

/** Slice 258c: an answer of another computer to a link call, read field by field. */
const replyOf = (value: unknown): LinkReply => {
  const reply = (typeof value === 'object' && value !== null ? value : {}) as { text?: unknown; isError?: unknown }
  return typeof reply.text === 'string' ? { text: reply.text, isError: reply.isError === true } : { text: 'The answer could not be read.', isError: true }
}

/** Slice 258c: what the card shows of another computer is bounded: no bidi controls, and cut by code points, so no character is split. */
const BIDI_CONTROLS = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g
const cardText = (text: string): string => text.replace(BIDI_CONTROLS, '')
const cut = (text: string, max: number): string => Array.from(text).slice(0, max).join('')
const PEEK_LABEL_MAX = 200
const PEEK_PATH_MAX = 1000

/** Slice 258e: an id as a session link holds it; anything else never becomes a header, a grant or a starter. */
const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const isSessionId = (value: unknown): value is string => typeof value === 'string' && SESSION_ID.test(value)
/** Slice 258e: a folder or profile name of another computer is sent back as it came, so the card can only show it when it is shown as it is. */
const UNSHOWABLE = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]|\p{Cs}/u
const showable = (value: unknown, max: number): value is string => typeof value === 'string' && value !== '' && !UNSHOWABLE.test(value) && Array.from(value).length <= max
/** An account label as the other computer shows it and as this one compares it. */
const shownLabel = (label: string): string => cut(collapsed(cardText(label)), PEEK_LABEL_MAX)
const REMOTE_ERROR_MAX = 500
const REMOTE_STARTED_TEXT_MAX = 2000
const NOT_READABLE = 'The answer could not be read.'
const START_STOPPED = 'The session was not started: it was stopped.'
const MAYBE_STARTED = 'It may still have started there: call list_sessions before you try again.'
const SEND_STOPPED = 'The message was not sent: the session was stopped.'
const STOPPED_PEEK = Symbol('stopped')
/** Slice 258e: how long a start on this computer waits for another one to say what it counts; a sleeping computer must not hold it up. */
export const LOCAL_COUNT_WAIT_MS = 2_000
/** `work`, or `otherwise` as soon as `signal` aborts or `ms` has passed; a late result of `work` is dropped. */
const orGiveUp = <T, U>(work: Promise<T>, otherwise: U, signal?: AbortSignal, ms?: number): Promise<T | U> =>
  new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const done = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', giveUp)
    }
    const giveUp = (): void => {
      done()
      resolve(otherwise)
    }
    work.then(
      (value) => {
        done()
        resolve(value)
      },
      (error: unknown) => {
        done()
        reject(error)
      }
    )
    if (signal?.aborted) return giveUp()
    signal?.addEventListener('abort', giveUp, { once: true })
    if (ms !== undefined) timer = setTimeout(giveUp, ms)
  })
/** Slice 258f: a list that asks other computers ends on a Stop, without waiting for their answer. */
const stoppable = (work: Promise<LinkReply>, signal?: AbortSignal): Promise<LinkReply> => orGiveUp<LinkReply, LinkReply>(work, { text: 'List cancelled.', isError: true }, signal)
const noComputer = (name: string): string => `No computer called "${name}" is connected. Call list_sessions to see the connected computers.`
const REMOTE_FULL = `This computer already runs ${REMOTE_WORKING_MAX} sessions started from other computers. Try again when one of them has finished.`
/** What a space of another computer would start with, as that computer answered `links:target`. */
export type RemoteTarget = { path: string; profile: string; accountLabel: string }
const noLongerAllowed = (space: string): string => `The space ${space} no longer starts without asking. Try again.`
/** Slice 258g: a cap a start is counted against. `key` holds the starts on their way, `starterIds` are what the other computers count. */
interface Cap {
  key: string
  max: number
  text: string
  localOpen(): number
  starterIds(): SessionId[]
}
/** One start on another computer (`startThere`): of a linked session, of an operator or of the Assistant. */
interface ThereStart {
  name: string
  space: string
  profile?: string
  /** The folder the caller was allowed; another one in the answer starts nothing. */
  expectPath?: string
  starterId: SessionId
  starterTitle: string
  title: string
  prompt: string
  /** Absent: no cap (a scheduled run). */
  cap?: Cap
  mode(): 'auto' | 'default'
  /** Shows the card, or the line in its place: a refusal, or null to go on. */
  card(target: RemoteTarget, mode: 'auto' | 'default'): Promise<LinkReply | null>
  /** Run after the card and its waits, just before `links:start`. */
  recheck?(): LinkReply | null
  signal?: AbortSignal
}
/** What the other computers count for one starter; `late` when one of them was given up on. */
interface Elsewhere {
  count: number
  late: boolean
}
/** Slice 258e: the failures of `links:start` after which nobody here knows whether the session was started. */
const OUTCOME_UNKNOWN = /(did not answer\.|^The connection to .* was lost\.|^Not connected to .*\.|^The answer is too large\.)$/
const LINKED_CAP_TEXT = `This session already has ${NESTED_MAX_OPEN} open nested or linked sessions. Ask the user to mark one Done first.`
const NOT_STARTED_BY_YOU = 'This session did not start that session. It can mark done only the nested and linked sessions it started.'

/** Slice 258e (B8.3): the answer to `links:target`, read field by field, or the refusal it is. */
const targetOf = (value: unknown): { path: string; profile: string; accountLabel: string } | LinkReply => {
  const answer = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  if (answer['ok'] === false && typeof answer['error'] === 'string') return { text: cut(collapsed(cardText(answer['error'])), REMOTE_ERROR_MAX), isError: true }
  if (typeof answer['text'] === 'string' && answer['isError'] === true) return replyOf(answer)
  const path = (answer['space'] as { path?: unknown } | null | undefined)?.path
  const { profile, accountLabel } = answer
  if (answer['ok'] !== true || !showable(path, PEEK_PATH_MAX) || !showable(profile, PEEK_LABEL_MAX) || typeof accountLabel !== 'string') return { text: NOT_READABLE, isError: true }
  return { path, profile, accountLabel: shownLabel(accountLabel) }
}

/** Slice 258c: the answer to `links:peek`, or the refusal it is. */
const peekOf = (value: unknown): RemotePeek | LinkReply => {
  const peek = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const { id, title, accountLabel, provider, projectPath } = peek
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || typeof title !== 'string' || typeof accountLabel !== 'string' || typeof projectPath !== 'string') return { ...replyOf(value), isError: true }
  return {
    id,
    title: cut(headerTitle(cardText(title)), REMOTE_TITLE_MAX),
    accountLabel: cut(collapsed(cardText(accountLabel)), PEEK_LABEL_MAX),
    provider: provider === 'Codex' || provider === 'Copilot' ? provider : 'Claude',
    projectPath: cut(collapsed(cardText(projectPath)), PEEK_PATH_MAX)
  }
}

interface LiveSession {
  summary: SessionSummary
  /** In-memory event log, replayed to a renderer that (re)opens the session. */
  events: ChatEvent[]
  /** The current SDK run; null while no process exists (before start, after done or quit, after the stream ended). */
  run: SdkQueryHandle | null
  queue: PromptQueue
  abort: AbortController
  translateContext: TranslateContext
  /** Error results still to come from turns we interrupted; they must not end a later turn. */
  staleResults: number
  launching: Promise<void> | undefined
  /** An auth failure was already reported for the current turn. */
  authReported: boolean
  /** Decision 90: the out-of-usage notice was already written for the current turn. */
  usageNoticed: boolean
  /**
   * Resolves when the `pump` of the latest run has returned: the message stream ended. After `close()` that means the process
   * was signalled (SDK 0.3.318: `Query.close()` runs `performCleanup`, the iterator ends before `waitForExit`), not that it exited.
   */
  pumpDone?: Promise<void>
  /** Decision 90: a handover of this session is running; `send` is refused until it ends. */
  handingOver: boolean
  /** Slice 28a: raised when a handover of this session completed; `send` refuses when it changed during its awaits. */
  handoverEpoch: number
  /** Slice 29: resolves when the history is in `events` (never rejects). Undefined when nothing is loaded. */
  history?: Promise<void>
  /** Slice 29: the events that came from the transcript, so the first-turn hook never takes one of them for the new message. */
  fromHistory?: Set<ChatEvent>
  /** Slice 17c: the tasks of this session (memory only, P7), fed from `handleMessage`. */
  tasks: TaskTracker
  /** Slice 17c: the open 500 ms window of `session:tasks`, and whether a change came in during it. */
  tasksWindow?: ReturnType<typeof setTimeout>
  tasksDirty: boolean
  /** Slice 17c: the last context usage a process answered (P7: memory only). */
  lastContext: ContextUsageView | null
  /** Slice 62 (B11, B12): the turn the parent started is still to be reported to the parent. */
  notifyParent: boolean
  /**
   * Slice 62 (B13, B15): the user pressed Stop and has not sent since. Stop leaves the session `idle` (state table, `interrupt`), so this is how
   * "stopped" is told from "finished": a stopped child's task `was stopped`, a stopped parent is not woken (decision 588).
   */
  stopped: boolean
  /** Slice 62 (B15, B18): done notices for a busy parent, sent one by one when its turn ends. Memory only. */
  pendingNotices: string[]
  /** Slice 121 (B7): messages from other sessions that wait because this session waits on the user or is handed over. Memory only (decision 1390). */
  pendingMessages: PendingMessage[]
  /** Slice 121 (B8): the senders told when the turn they started or joined ends. Memory only. */
  notifySenders: Set<SessionId>
  /** Slice 258b (B4.3): the senders on other computers to tell when this turn ends, as `<computer>\n<senderId>`. Memory only. */
  notifyRemote: Set<string>
  /** Slice 63 (B5): this launch passed `--chrome` and the first `result` still has to check that the bridge connected. */
  chromeCheck: boolean
  /** Slice 68 (B1.2): the Codex runner of a Codex session, made by its first message; `run` stays null for its whole life. */
  codex: CodexRunner | null
  /** Slice 68b (B8.1): a Codex session read from the database whose conversation is still to be read from Codex (`codexHistory`). */
  codexHistoryPending?: boolean
  /** Slice 73a (B5): `sessions:commands-changed` was sent once the Codex process listed its skills. */
  codexSkillsAnnounced?: boolean
  /** Slice 74a (B1.1): the Copilot runner of a Copilot session, made by its first message; `run` and `codex` stay null for its whole life. */
  copilot: CopilotRunner | null
  /** Slice 74b (B8.1): a Copilot session read from the database whose conversation is still to be read from Copilot. */
  copilotHistoryPending?: boolean
  /** Slice 82b (B4.6): `sessions:commands-changed` was sent once the first Copilot message went out (the menu can list the skills now). */
  copilotSkillsAnnounced?: boolean
  /** Slice 84a (review round 1): set while the first message of a Copilot continuation is built and handed to the runner with the earlier conversation; no other send carries it, and a send that meets it waits for it. */
  copilotCarry?: Promise<void>
  /** Slice 88b (B5c.2, P34): a scheduled run's first turn is running; `report_run` counts only while this is true. */
  reportOpen?: boolean
}

/** Slice 62: how a nested session is made (`startNested` only). */
interface NestedStart {
  title: string
  parentSessionId: SessionId
  model: string | null
  from: NestedFrom
}

/** Slice 88b: how a scheduled run is made (`startScheduledRun` only): the schedule and the fixed title (P16). */
interface ScheduledStart {
  scheduleId: string
  title: string
}

/** Slice 17c: `session:tasks` goes out at most this often per session. */
export const TASKS_EMIT_INTERVAL_MS = 500
/** Slice 17c: how long a panel call waits for the SDK before it falls back to what it knew. */
export const PANEL_CALL_TIMEOUT_MS = 10_000

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what} did not answer in ${ms / 1000} s`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

const TITLE_LENGTH = 80
/** Slice 59 (B1, P7): what Claude is told when a question is declined because the user wrote a message instead. */
export const SKIP_NOTE = 'The user chose not to answer this question and sent a message instead; read it next.'
const SKIP_ANSWER: PermissionAnswer = { kind: 'deny', note: SKIP_NOTE, skipped: true }
/** Slice 59 (B3): the refusal when a permission request waits (alone or behind a question). */
const PERMISSION_FIRST = 'Answer the permission request above first.'
/** Decision 76: the title of a session created without a first message, until its first message names it. */
const EMPTY_TITLE = 'New session'
const INTERRUPT_TIMEOUT_MS = 3000
/** Slice 68 (B9.3, B9.6): the texts of what a Codex session does not do (yet). */
/** The notice of a session whose profile was deleted (Claude path, and Codex by decision 789). */
const PROFILE_DELETED_NOTICE = 'The profile of this session was deleted. It resumes with the account only: no shared skills, agents, commands, memory or MCP servers.'
const CODEX_NO_HANDOVER = 'Codex sessions cannot continue on another account.'
const CODEX_NO_TARGET = 'A Codex account cannot take over a session.'
/** Slice 186e (B8.10): the refusal when M1 turned the direction of a Claude / local move off. */
const LOCAL_NO_DIRECTION = 'A session cannot move between a Claude account and a local model account.'
/** Slice 77b (B4.1, decision 816): a Codex conversation resumes only with the thread it already has. */
const CODEX_NO_THREAD = 'This Codex conversation has no thread to resume.'
/** Slice 74a (B1.4, B6.4, B9), slice 80b (B4): the texts of what a Copilot session does not do (yet), and of a resume it cannot do. */
const COPILOT_NO_SESSION = 'This Copilot conversation has no Copilot session to resume.' // slice 80b (B4.1): replaces the 74a refusal of every archive resume
const COPILOT_SESSION_GONE = 'Copilot no longer has this session, so it cannot be resumed. The archive copy stays readable.'
/** Slice 84a (B3.1, decisions 903, 913): a Copilot conversation continues on another Copilot account only, and only a Copilot conversation continues on a Copilot account. */
const COPILOT_ONLY_TARGET = 'A Copilot session can only continue on another Copilot account.'
const COPILOT_NO_TARGET = 'A Copilot account can only take over a Copilot session.'
const COPILOT_NO_HANDOVER_SESSION = 'This Copilot conversation has no Copilot session to continue.'
const COPILOT_USE_MODE = 'Use the Copilot mode for this session.'
const COPILOT_CHAT_READ_ONLY = 'A Copilot chat always runs read-only.'

/** Slice 186b (B7.1): the one model of a local model account; undefined for every other account. */
const localModelOf = (account: Account | undefined): string | undefined => (account && isLocalAccount(account) ? account.local?.model : undefined)

/** Slice 186b (B7.2): what the model picker of a local model account offers: its one model. Source `sdk`, so the picker shows no fallback note. */
const localModelList = (account: Account): ModelList => {
  const model = account.local?.model
  return { models: model ? [{ value: model, displayName: model, description: 'Local model' }] : [], source: 'sdk', note: null }
}

/**
 * Slice 186b (B6.3, P8): true when a session has no Dozer guide and no session link tools: a profile with `dozerTools: false`, a chat on a
 * local account, a resume whose profile is gone on a local account. The Assistant keeps both. `launch` and `recordLinks` ask the same rule.
 */
const dozerToolsOff = ({ chat, assistant, profile, account }: { chat: boolean; assistant: boolean; profile: Profile | undefined; account: Account | undefined }): boolean =>
  !assistant && (chat ? isLocalAccount(account) : profile ? profile.dozerTools === false : isLocalAccount(account))

const isBusy = (status: SessionSummary['status']): boolean => status === 'working' || status === 'waiting'

/** The text blocks of an assistant message's content joined by a newline (decision 2069: the text an `invalid_request` is judged by). */
function assistantTextOf(content: unknown): string {
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => (block as { type?: unknown; text?: unknown })?.type === 'text' && typeof (block as { text?: unknown }).text === 'string' ? (block as { text: string }).text : '')
    .filter((text) => text.length > 0)
    .join('\n')
}

/**
 * Slice 98 (B2.3): a frame that starts the SDK's own follow-up turn: top-level assistant output. A `system`, `user`, `result` frame or any
 * frame with a `parent_tool_use_id` (a subagent's own output) does not.
 */
function isFollowUpFrame(message: unknown): boolean {
  const m = message as { type?: unknown; parent_tool_use_id?: unknown } | null
  if (typeof m !== 'object' || m === null) return false
  if (m.type !== 'assistant' && m.type !== 'stream_event') return false
  return m.parent_tool_use_id === null || m.parent_tool_use_id === undefined
}

function assertOffered(mode: PermissionMode): void {
  if (!(PERMISSION_MODES as readonly string[]).includes(mode)) throw new Error(`Unknown permission mode ${mode}`)
  // docs/SDK-FACTS.md: Dozer never offers bypassPermissions.
  if (mode === 'bypassPermissions') throw new Error('The bypassPermissions mode is not offered by Dozer')
}

/** Slice 243 (B1): a linked or operator-started session takes Auto over from its starter, and no other mode. A Codex or Copilot starter stores `default` here. */
function startedMode(starter: Pick<SessionSummary, 'permissionMode'>): 'auto' | 'default' {
  return starter.permissionMode === 'auto' ? 'auto' : 'default'
}

/**
 * Decision 65: `~/.claude` is the setup source, never a session or login target. A config dir that is `~/.claude` (or inside
 * it) is refused whatever record points at it, so an old profile record or a bad account can never start a session there.
 */
export function assertNotSourceDir(configDir: string): void {
  const source = resolve(paths.defaultClaudeDir())
  const dir = resolve(configDir)
  if (dir === source || dir.startsWith(source + sep)) {
    throw new Error('Dozer does not run sessions on ~/.claude: it is the setup source for your profiles, not an account.')
  }
}

function firstMessageTitle(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, TITLE_LENGTH)
}

export class SessionManager {
  private readonly sessions = new Map<SessionId, LiveSession>()
  private readonly broker: PermissionBroker
  /** Slice 12: the SDK's model list per ACCOUNT (the models depend on the login, not on the setup), filled by the first live session. */
  private readonly modelCache = new Map<AccountId, ModelList>()

  /** Slice 42 (decision 278): what `/` can run, per profile and folder; memory only. */
  private readonly commandCatalog = createCommandCatalog(() => this.now().getTime())

  private get runFiles(): RunFiles {
    return (this.deps.runFiles ??= defaultRunFiles())
  }

  constructor(private readonly deps: SessionManagerDeps) {
    this.broker = new PermissionBroker({
      now: () => this.now(),
      onRequested: (request) => this.onPermissionRequested(request),
      onAborted: (request) => this.onPermissionAborted(request)
    })
  }

  // ---- queries ----

  /** Slice 101 (P1): stored rows; an open session's in-memory `runningTasks` (never stored, slice 98) goes on its row as a copy. */
  list(): SessionSummary[] {
    return this.deps.repository.list().map((stored) => {
      const row = this.tagged(stored)
      const runningTasks = this.sessions.get(row.id)?.summary.runningTasks
      return runningTasks === undefined ? row : { ...row, runningTasks }
    })
  }

  events(id: SessionId): ChatEvent[] {
    const live = this.sessions.get(id) ?? this.rehydrate(id)
    return [...(live?.events ?? [])]
  }

  /** Slice 29: like `events`, after the history of a stored session is in the log. Used by IPC `sessions.events`. */
  async loadEvents(id: SessionId): Promise<ChatEvent[]> {
    const live = this.sessions.get(id) ?? this.rehydrate(id)
    if (live) await this.codexHistory(live) // slice 68b (B8): a reopened Codex session reads its conversation from Codex
    if (live) await this.copilotHistory(live) // slice 74b (B8): a reopened Copilot session reads its conversation from Copilot
    await live?.history
    return [...(live?.events ?? [])]
  }

  isProfileBusy(profileId: ProfileId): boolean {
    return [...this.sessions.values()].some((s) => s.summary.profileId === profileId && isBusy(s.summary.status))
  }

  // ---- commands ----

  async start(request: NewSessionRequest): Promise<SessionSummary> {
    return this.startSession(request)
  }

  /** `start`, and the nested start of slice 62 (`nested` is given by `startNested` only). */
  private async startSession(request: NewSessionRequest, nested?: NestedStart, scheduled?: ScheduledStart, started?: AssistantStart | LinkedStart): Promise<SessionSummary> {
    // The chat folder is a real path, so the requested folder is resolved too: a symlink to it is the chat folder as well.
    // Slice 218 (B1.1): the real path is what the session stores and launches with too; a folder that does not exist keeps the path as given.
    const requested = realOrGiven(request.projectPath)
    if (isChatPath(requested, this.chatFolderPath())) throw new Error('This folder belongs to chats. Start a chat instead.')
    const profile = this.deps.getProfile(request.profileId)
    // Decision 62/63: refuse early, before a summary exists, when there is no live account to run under. A resume runs
    // under the account that owns the transcript (the stored summary, else the request, else the profile's account).
    const stored = request.resumeSessionId === undefined ? undefined : this.deps.repository.get(request.resumeSessionId)
    const account = this.accountFor(stored?.accountId ?? request.accountId ?? profile.accountId ?? null, profile.name)
    // Slice 68 (B6.3): a Codex session has its own mode and effort; `permissionMode` is stored as 'default' and never read.
    const codex = isCodexAccount(account)
    // Slice 77b (B4.1): the new live session keeps the thread of the stored row (an external `codex-<thread id>` row included, under its own id, so nothing is split).
    const resumeThread = codex && request.resumeSessionId !== undefined ? stored?.codexThreadId : undefined
    if (codex && request.resumeSessionId !== undefined && !resumeThread) throw new Error(CODEX_NO_THREAD)
    // Slice 74a (B1.4, B6.3): a Copilot session has its own mode and effort too; `permissionMode` is stored as 'default' and never read.
    const copilot = isCopilotAccount(account)
    // Slice 80b (B4.1): the new live session keeps the Copilot session of the stored row (an external `copilot-<id>` row included, under its own id).
    const resumeCopilot = copilot && request.resumeSessionId !== undefined ? await this.copilotResumeId(account, stored) : undefined
    const permissionMode = codex || copilot ? 'default' : (request.permissionMode ?? profile.defaultPermissionMode ?? 'default')
    assertOffered(permissionMode)
    // Decision 76: no first message means an empty session. A resume has a transcript and needs something to say.
    const empty = request.firstMessage === undefined
    if (empty && request.resumeSessionId !== undefined) throw new Error('Resuming a session needs a message to send')
    const id = request.resumeSessionId ?? randomUUID()
    if (this.sessions.has(id)) throw new Error(`Session ${id} is already open`)
    // Slice 152d (D3) and slice 175 (B3.8): a session the Assistant started or a linked session: named by its starter, marked by its first message.
    const linkedStart = started !== undefined && 'linkedFromSessionId' in started ? started : undefined
    const assistantStart = started !== undefined && 'startedByAssistantId' in started ? started : undefined

    const live = this.newLive({
      id,
      profileId: profile.id,
      accountId: account.id,
      projectPath: requested,
      title: nested ? nested.title : scheduled ? scheduled.title : started ? started.title : empty ? EMPTY_TITLE : firstMessageTitle(request.firstMessage ?? ''),
      titleSource: nested || scheduled || started ? 'manual' : 'first_message', // P13: a nested session is named by its parent, the title generator is not used; slice 88b (P16): nor is a run's; slice 152d (D3.8): nor is one the Assistant started
      origin: 'dozer',
      status: 'idle',
      waitingKind: null,
      unread: false,
      needsMeSince: null,
      model: localModelOf(account) ?? (nested ? nested.model : (request.model ?? profile.defaultModel ?? null)), // slice 186b (B7.1): a local account runs its one model
      permissionMode,
      startedAt: this.now().toISOString(),
      endedAt: null,
      turns: 0,
      ...(empty ? { started: false } : {}),
      ...(nested ? { parentSessionId: nested.parentSessionId } : {}),
      ...(scheduled ? { scheduleId: scheduled.scheduleId, runNews: null, runSummary: null } : {}),
      ...(assistantStart ? { startedByAssistantId: assistantStart.startedByAssistantId } : {}),
      ...(linkedStart ? { linkedFromSessionId: linkedStart.linkedFromSessionId } : {}),
      ...(codex ? { codexMode: request.codexMode ?? profile.defaultCodexMode ?? 'workspace', effort: request.effort ?? profile.defaultEffort ?? null } : {}),
      ...(copilot ? { copilotMode: request.copilotMode ?? profile.defaultCopilotMode ?? 'ask', effort: request.effort ?? profile.defaultEffort ?? null } : {}),
      ...(resumeThread ? { codexThreadId: resumeThread } : {}),
      ...(resumeCopilot ? { copilotSessionId: resumeCopilot } : {})
    })
    if (scheduled) live.reportOpen = true // B6.1: report_run counts in this first turn
    // Slice 152d (D3.8): the first message of a session the Assistant started is a marked message (a peer's), so the link it carries gives the new session no read of the Assistant.
    const linkedFrom = linkedStart ? (this.sessions.get(linkedStart.linkedFromSessionId)?.summary ?? this.deps.repository.get(linkedStart.linkedFromSessionId)) : undefined
    const from: NestedFrom | undefined =
      nested?.from ??
      (assistantStart
        ? { direction: 'peer', sessionId: assistantStart.startedByAssistantId, title: ASSISTANT_TITLE }
        : linkedStart
          ? (linkedStart.from ?? { direction: 'peer', sessionId: linkedStart.linkedFromSessionId, title: linkedFrom?.title ?? '' })
          : undefined)
    return this.openLive(live, request, false, from)
  }

  /**
   * Slice 88b (B6.1, B6.2): one run of a schedule: a new session on the schedule's profile and folder, with the three-line header, the previous
   * run's link (which `recordLinks` turns into a read grant on its own, P2) and the fixed prompt. Nothing here touches a space (P3).
   */
  async startScheduledRun(schedule: ScheduleRecord, previousRunId: SessionId | null, slotAt: Date): Promise<SessionSummary> {
    const header = runHeader({ name: schedule.name, cron: schedule.cron, slotAt, previousRunId })
    // Slice 213a (B2.4): the provider mode of a Codex or Copilot schedule, only when it is a run mode of the provider (else the profile's default holds).
    const providerMode = this.scheduleProviderMode(schedule)
    return this.startSession(
      {
        profileId: schedule.profileId,
        projectPath: schedule.projectPath,
        permissionMode: schedule.permissionMode,
        ...providerMode,
        ...(schedule.model !== null ? { model: schedule.model } : {}),
        firstMessage: `${header}\n\n${schedule.prompt}`
      },
      undefined,
      { scheduleId: schedule.id, title: `${schedule.name} · ${formatSlot(slotAt)}` }
    )
  }

  /** Slice 213a (B2.4): `{ codexMode }` or `{ copilotMode }` for a schedule whose profile is on that provider and whose provider mode is one of its run modes. */
  private scheduleProviderMode(schedule: ScheduleRecord): { codexMode?: CodexMode; copilotMode?: CopilotMode } {
    const wanted = schedule.providerMode
    if (!wanted) return {}
    try {
      const profile = this.deps.getProfile(schedule.profileId)
      const account = this.accountFor(profile.accountId ?? null, profile.name)
      if (isCodexAccount(account) && (CODEX_RUN_MODES as readonly string[]).includes(wanted)) return { codexMode: wanted as CodexMode }
      if (isCopilotAccount(account) && (COPILOT_RUN_MODES as readonly string[]).includes(wanted)) return { copilotMode: wanted as CopilotMode }
    } catch {
      // the run itself reports a missing profile or account
    }
    return {}
  }

  /** Slice 88b (B4.4): a permission card raised by a schedule tool's own handler, as `startNested` does for its tool. */
  askCard(sessionId: SessionId, toolName: string, input: Record<string, unknown>, opts: { signal?: AbortSignal; decisionReason?: string }): Promise<{ behavior: string; message?: string }> {
    return this.broker.ask(sessionId, toolName, input, { signal: opts.signal ?? new AbortController().signal, ...(opts.decisionReason !== undefined ? { decisionReason: opts.decisionReason } : {}) })
  }

  /** Slice 88b (B5c.3): `report_run`. False when the run's scheduled turn is not open. The last call in the turn wins. */
  setRunReport(id: SessionId, news: boolean, summary: string | null): boolean {
    const live = this.sessions.get(id)
    if (!live || !live.summary.scheduleId || !live.reportOpen) return false
    live.summary.runNews = news
    live.summary.runSummary = summary
    this.publish(live)
    return true
  }

  /** Slice 88b (B6.7, P32): a closed run goes back to idle; the session id stays, so the next run's link stays valid. */
  async reopenRun(id: SessionId): Promise<void> {
    const live = this.sessions.get(id) ?? this.rehydrate(id)
    if (!live || !live.summary.scheduleId || live.summary.status !== 'done') throw new Error('Only a closed scheduled run can be reopened.')
    this.apply(live, 'reopen')
    live.summary.endedAt = null
    live.summary.unread = false
    this.publish(live)
  }

  /**
   * Slice 45, B3 (decisions 317-344): a plain chat on an account: no profile, no setup, the chat folder as its folder. Login state is not
   * checked here, as for a session; a failing turn reports it (B8).
   */
  async startChat(request: NewChatRequest, opts?: { assistant: true }): Promise<SessionSummary> {
    const folder = this.requireChatFolder() // fail closed: no chat is saved without its folder
    const stored = request.resumeSessionId === undefined ? undefined : this.deps.repository.get(request.resumeSessionId)
    if (stored && !isChatPath(stored.projectPath, folder)) throw new Error('That session is not a chat.')
    const account = this.accountForChat(stored?.accountId ?? request.accountId)
    // Slice 152c (C2): the Dozer Assistant is a chat with a marker; a resume of a stored Assistant row keeps it. It runs on a Claude account.
    const assistant = opts?.assistant === true || stored?.assistant === true
    if (assistant && (isCodexAccount(account) || isCopilotAccount(account))) throw new Error('The Assistant runs on a Claude account.')
    // Slice 77b (B4.2): a Codex chat resumes with the thread of its row, as a session does; the gap of slice 68 (a resume started a new thread) is closed.
    const resumeThread = isCodexAccount(account) && request.resumeSessionId !== undefined ? stored?.codexThreadId : undefined
    if (isCodexAccount(account) && request.resumeSessionId !== undefined && !resumeThread) throw new Error(CODEX_NO_THREAD)
    const resumeCopilot = isCopilotAccount(account) && request.resumeSessionId !== undefined ? await this.copilotResumeId(account, stored) : undefined // slice 80b (B4.3)
    const empty = request.firstMessage === undefined
    if (empty && request.resumeSessionId !== undefined) throw new Error('Resuming a session needs a message to send')
    const id = request.resumeSessionId ?? randomUUID()
    if (this.sessions.has(id)) throw new Error(`Session ${id} is already open`)
    const live = this.newLive({
      id,
      profileId: '', // the in-memory form of "no profile" (stored as NULL)
      accountId: account.id,
      projectPath: folder,
      title: assistant ? ASSISTANT_TITLE : empty ? CHAT_TITLE : firstMessageTitle(request.firstMessage ?? '') || CHAT_TITLE,
      titleSource: assistant ? 'manual' : 'first_message', // 152c: the Assistant's name is fixed, no title is generated
      origin: 'dozer',
      status: 'idle',
      waitingKind: null,
      unread: false,
      needsMeSince: null,
      model: localModelOf(account) ?? (isCodexAccount(account) || isCopilotAccount(account) ? (request.model ?? null) : null), // slice 186b (B7.1); P13: no model passed, so the account's default; the picker can change it
      permissionMode: 'default',
      startedAt: this.now().toISOString(),
      endedAt: null,
      turns: 0,
      ...(empty ? { started: false } : {}),
      ...(isCodexAccount(account) || isCopilotAccount(account) ? { effort: request.effort ?? null } : {}), // slice 68 (P13), slice 74a: a Codex or Copilot chat has an effort and no mode
      ...(resumeThread ? { codexThreadId: resumeThread } : {}),
      ...(resumeCopilot ? { copilotSessionId: resumeCopilot } : {}),
      ...(assistant ? { assistant: true } : {})
    })
    return this.openLive(live, request, true)
  }

  private newLive(summary: SessionSummary): LiveSession {
    return {
      summary,
      events: [],
      run: null,
      queue: new PromptQueue(),
      abort: new AbortController(),
      translateContext: createTranslateContext(),
      staleResults: 0,
      launching: undefined,
      authReported: false,
      usageNoticed: false,
      handingOver: false,
      handoverEpoch: 0,
      tasks: new TaskTracker(() => this.now()),
      tasksDirty: false,
      lastContext: null,
      notifyParent: false,
      stopped: false,
      pendingNotices: [],
      pendingMessages: [],
      notifySenders: new Set<SessionId>(),
      notifyRemote: new Set<string>(),
      chromeCheck: false,
      codex: null,
      copilot: null
    }
  }

  /** The part of `start` and `startChat` after the summary exists: an empty record, or the first message and the process. */
  private async openLive(live: LiveSession, request: { firstMessage?: string; attachments?: SendAttachment[]; resumeSessionId?: SessionId }, chat: boolean, from?: NestedFrom): Promise<SessionSummary> {
    const id = live.summary.id
    if (request.firstMessage === undefined) {
      // No process, no turn: the record only. The first `send` launches the query (`launch` with `resume` false).
      this.sessions.set(id, live)
      this.publish(live)
      return { ...live.summary }
    }
    const firstMessage = request.firstMessage
    if (this.isCodexLive(live)) {
      // Slice 68 (B1): no Claude process; the Codex runner starts the thread and the turn. A start error fails the turn, the session stays.
      const built = await buildCodexInputWithNotes(firstMessage, request.attachments ?? [], { chat }) // B7.3: a refused file fails the start before anything exists
      this.sessions.set(id, live)
      if (request.resumeSessionId !== undefined) {
        // Slice 77b (B4.1): an archive Resume shows the earlier conversation too (slice 68b, B8); it is read before the first turn begins.
        live.codexHistoryPending = true
        await this.codexHistory(live)
      }
      this.beginTurn(live, firstMessage, null, from, built.files)
      await this.sendToCodex(live, built.input)
      return { ...live.summary }
    }
    if (this.isCopilotLive(live)) {
      // Slice 74a (B1): no Claude process; the Copilot runner starts the client, the session and the turn. A start error fails the turn.
      const built = await this.buildCopilotSend(live, firstMessage, request.attachments ?? [], chat) // slice 74b (B11.2): a refused file fails the start before anything exists
      this.sessions.set(id, live)
      if (request.resumeSessionId !== undefined) {
        // Slice 80b (B4.1): an archive Resume shows the earlier conversation too (slice 74b, B8); it is read before the first turn begins.
        live.copilotHistoryPending = true
        await this.copilotHistory(live)
      }
      this.beginTurn(live, firstMessage, null, from, built.files)
      await this.sendToCopilot(live, built.prompt, built.attachments)
      return { ...live.summary }
    }
    const first = await buildUserMessage(id, firstMessage, request.attachments ?? [], chat ? { inlineOnly: true } : {})
    this.sessions.set(id, live)
    // Slice 29, B6 (P8): an archive "Resume" shows the earlier conversation too; it is read before any process appends to the transcript.
    if (request.resumeSessionId !== undefined && this.deps.loadHistory) {
      live.history = this.fillHistory(live, { id, projectPath: live.summary.projectPath, accountId: live.summary.accountId ?? null }, false)
      await live.history
    }
    try {
      // `launching` is set so a `send` that arrives while the process starts (for example during the history load of a Resume)
      // reuses this launch instead of starting a second process. `launch` is called directly: a fresh session must not resume.
      const launching = this.launch(live, request.resumeSessionId !== undefined)
      live.launching = launching.finally(() => {
        live.launching = undefined
      })
      live.launching.catch(() => undefined) // the failure is reported by the await below
      await launching
    } catch (error) {
      this.sessions.delete(id)
      throw error
    }
    this.beginTurn(live, firstMessage, first, from)
    return { ...live.summary }
  }

  async send(id: SessionId, text: string, attachments: SendAttachment[] = []): Promise<void> {
    const live = this.require(id)
    // Slice 42, B7 (decision 275): /clear, /reset and /new start a new session id, which Dozer does not track. Nothing else runs.
    const refused = refusedCommand(text)
    if (refused) throw new Error(`${refused} does not work here yet. Start a new session with ⌘T.`)
    this.assertNotHandingOver(live)
    const codex = this.isCodexLive(live)
    const copilot = this.isCopilotLive(live)
    // Slice 59 (B2): a message sent while only questions wait declines them (below, once the message is built); a permission blocks.
    let skip = false
    const waiting = live.summary.status === 'waiting' ? this.broker.pending(id) : []
    if (waiting.length > 0) {
      if (waiting.some((r) => r.toolName !== 'AskUserQuestion')) throw new Error(PERMISSION_FIRST)
      skip = true
    } else {
      transition(live.summary.status, 'send') // throws InvalidTransition (e.g. while waiting) before anything happens
    }
    const epoch = live.handoverEpoch
    if (codex) await this.codexHistory(live) // slice 68b (B8): the earlier conversation of a reopened Codex session comes first
    if (copilot) await this.copilotHistory(live) // slice 74b (B8): and of a reopened Copilot session
    await live.history // slice 29, B5: no process starts while the transcript is read, and the new message lands after the history
    const chat = this.isChat(live.summary)
    const built = codex || copilot ? null : await buildUserMessage(id, text, attachments, chat ? { inlineOnly: true } : {}) // decision 79: picked files are read here; a chat takes inline files only (P8)
    const codexBuilt = codex ? await buildCodexInputWithNotes(text, attachments, { chat }) : null // slice 68b (B7.3): a refused file fails the send here, before anything changes
    const copilotBuilt = copilot ? await this.buildCopilotSend(live, text, attachments, chat) : null // slice 74b (B11.2): the same for a Copilot file or picture
    this.assertNoHandoverSince(live, epoch) // a handover may have begun, or begun and completed, while the files were read
    if (skip) {
      // Slice 59 (B4): decline the questions (deny without interrupt, the turn keeps running), then send as from `working`.
      const pending = this.broker.pending(id)
      if (pending.some((r) => r.toolName !== 'AskUserQuestion')) throw new Error(PERMISSION_FIRST)
      for (const r of pending) {
        this.broker.answer(r.id, SKIP_ANSWER)
        this.append(live, { type: 'permission_resolved', requestId: r.id, answer: SKIP_ANSWER })
      }
      if (pending.length > 0) this.afterRequestsChanged(live)
      transition(live.summary.status, 'send')
    }
    const wasEmpty = live.summary.started === false
    // Belt and braces: a launch in progress is joined even in the tick between `live.run` being set and `launching` being cleared.
    // (The one process and the message order of a Resume come from `start` setting `launching` and awaiting it first.)
    if (!codex && !copilot && (live.launching || !live.run)) await this.ensureRun(live)
    this.assertNoHandoverSince(live, epoch) // a handover may have begun while the process was starting; it stops that process
    // Decision 76: the first message of an empty session names it, by the same rule as a session started with one.
    if (wasEmpty && live.summary.titleSource === 'first_message') live.summary.title = firstMessageTitle(text) || (chat ? CHAT_TITLE : EMPTY_TITLE)
    if (codex) {
      delete live.summary.started // a thread will exist (absent = started)
      this.beginTurn(live, text, null, undefined, codexBuilt!.files)
      await this.sendToCodex(live, codexBuilt!.input)
      return
    }
    if (copilot) {
      delete live.summary.started // a Copilot session will exist (absent = started)
      // Slice 84a (B4.1, review round 1): only the send that starts while the session is idle, has no Copilot session yet and no carry under way
      // carries the earlier conversation; the flag is set before anything is awaited, so a concurrent or steering send goes plain.
      const carry = Boolean(live.summary.continuedFromId) && !live.summary.copilotSessionId && !live.copilotCarry && !isBusy(live.summary.status)
      const pending = carry ? undefined : live.copilotCarry // a send that meets a carry under way goes plain, after it: it steers the turn the carry started
      let release: () => void = () => undefined
      if (carry) live.copilotCarry = new Promise<void>((resolve) => (release = resolve))
      try {
        this.beginTurn(live, text, null, undefined, copilotBuilt!.files)
        const carried = carry ? await this.copilotCarried(live, copilotBuilt!.prompt) : undefined
        if (pending) await pending
        await this.sendToCopilot(live, carried?.prompt ?? copilotBuilt!.prompt, copilotBuilt!.attachments, carried?.displayPrompt)
      } finally {
        if (carry) {
          if (!live.summary.copilotSessionId) live.copilotCarry = undefined // the session was not created: the next first send carries again
          release()
        }
      }
      return
    }
    this.beginTurn(live, text, built!)
  }

  async answer(id: SessionId, requestId: string, answer: PermissionAnswer): Promise<void> {
    const live = this.require(id)
    const request = this.broker.get(requestId)
    if (!request || request.sessionId !== id) throw new Error(`Unknown permission request ${requestId}`)
    // Slice 212 (B4.3): "Always allow for this space" on a card that did not offer it counts as Allow once.
    if (answer.kind === 'allow_space' && !request.alwaysSpace) answer = { kind: 'allow_once' }
    const hosted = this.isCodexLive(live) || this.isCopilotLive(live)
    if (answer.kind === 'stop' && !hosted) throw new Error('Stop is only an answer for Codex cards.')
    // Slice 111 (B7): a lasting grant only for a connector tool of a Claude session whose card offered it; refused before anything is resolved.
    const grantable = !hosted && isGrantableTool(request.toolName)
    if (answer.kind === 'allow_always') {
      if (!grantable || !request.alwaysOn) throw new Error('Always allow is only offered for connector tools.')
      const add = this.deps.addAlwaysAllowedTool
      if (!add) throw new Error('Always allow is not available.')
      const accountId = live.summary.accountId
      if (!accountId) throw new Error('Always allow is not available.')
      add.call(this.deps, accountId, request.toolName) // a store error rethrows here: nothing is resolved, the card stays open
    }
    // Slice 201: "Allow everything for this session" only for a card that offered it (a Local model account in Auto); refused before anything is resolved. A card left open when the user left Auto cannot start a grant that would outlive the next Auto (P6).
    if (answer.kind === 'allow_everything' && (hosted || request.offersEverything !== true || live.summary.permissionMode !== 'auto')) throw new Error('Allow everything is only offered on a Local model account in Auto.')
    if (hosted || request.toolName === NEST_TOOL || request.toolName === SEND_TOOL || request.toolName === OPERATOR_START_TOOL) this.codexAnswers.set(requestId, answer) // the card path reads the raw answer: the broker's result cannot tell allow-once from allow-session (slice 100 B5: the Claude start card too)
    if (grantable && answer.kind === 'allow_session') this.toolGrants.add(id, request.toolName)
    this.broker.answer(requestId, answer)
    this.append(live, { type: 'permission_resolved', requestId, answer })
    // Slice 111 (B7, P4): the other waiting cards of this tool in this session get the same answer, oldest first.
    if (grantable && (answer.kind === 'allow_session' || answer.kind === 'allow_always')) {
      for (const other of this.broker.pending(id)) {
        if (other.toolName !== request.toolName) continue
        this.broker.answer(other.id, answer)
        this.append(live, { type: 'permission_resolved', requestId: other.id, answer })
      }
    }
    // Slice 201 (P8): the grant is Dozer's, in memory; the other waiting cards of this session that Auto could not check get the same answer, oldest first.
    if (answer.kind === 'allow_everything') {
      this.uncheckedGrants.add(id)
      for (const other of this.broker.pending(id)) {
        if (other.offersEverything !== true) continue
        this.broker.answer(other.id, answer)
        this.append(live, { type: 'permission_resolved', requestId: other.id, answer })
      }
    }
    this.afterRequestsChanged(live)
  }

  /** Slice 201 (P5): the switch of the profile, read at every call so a change works at once, both ways; a profile that cannot be read counts as off. */
  private profileRunsUnchecked(profileId: ProfileId | null | undefined): boolean {
    if (!profileId) return false
    try {
      return this.deps.getProfile(profileId).autoWithoutAsking === true
    } catch {
      return false
    }
  }

  async stop(id: SessionId): Promise<void> {
    const live = this.require(id)
    if (!isBusy(live.summary.status)) return
    const codex = this.isCodexLive(live)
    const copilot = this.isCopilotLive(live)
    // Slice 68 (B4.4): the Codex runner answers the waiting cards `cancel` and sends `turn/interrupt`; its first step runs before the cards are denied.
    // Slice 74a (B4.4): the Copilot runner answers them `reject` and calls `abort()`.
    const stopping = codex ? live.codex?.stop() : copilot ? live.copilot?.stop() : undefined
    this.denyPending(live, 'Interrupted by the user')
    if (!codex && !copilot) live.staleResults += 1
    live.reportOpen = false // slice 88b (P34): a stopped first turn of a run is not reported later
    try {
      if (stopping) await stopping
      else await live.run?.interrupt()
    } catch (error) {
      log('warn', 'sessions', 'interrupt failed', { sessionId: id, error: String(error) })
    }
    if (canTransition(live.summary.status, 'interrupt')) {
      this.apply(live, 'interrupt')
      live.summary.needsMeSince = null
      live.stopped = true
    }
    this.publish(live)
    this.settleNotices(live)
  }

  async markDone(id: SessionId): Promise<void> {
    const live = this.require(id)
    this.apply(live, 'mark_done') // throws while working or waiting
    this.closeRun(live)
    this.deps.browser?.close(id) // slice 112 (B5.4): the page of a finished session goes with it
    this.assistantReads.delete(id) // slice 152d (D8): what an Assistant chat was allowed to read holds until the chat is Done
    live.summary.usageLimit = null
    live.summary.endedAt = this.now().toISOString()
    live.summary.unread = false
    live.summary.needsMeSince = null
    this.publish(live)
    this.settleNotices(live)
    if (live.summary.scheduleId) this.closeRunChildren(id) // slice 167a (B5.2)
  }

  /**
   * Slice 232 (B2, B3): a session marks a nested or linked session it started Done. A handover moves the work to a new
   * session on both sides, so the starter counts with every session it continues, and the target with its newest
   * continuation. Never throws.
   */
  async markStartedDone(starterId: SessionId, targetId: SessionId): Promise<{ text: string; isError: boolean }> {
    const summaryOf = (id: string): SessionSummary | undefined => this.summaryOf(id)
    const title = (): string => summaryOf(starterId)?.title || 'Untitled session'
    return this.finishStarted(targetId, chainOf(starterId, summaryOf), (s) => [s.parentSessionId, s.linkedFromSessionId], () => `Marked done by "${title()}" (${sessionLinkOf(starterId)}).`)
  }

  private summaryOf(id: string): SessionSummary | undefined {
    return this.sessions.get(id)?.summary ?? this.deps.repository.get(id)
  }

  /**
   * Slice 258e (B8.7): `mark_session_done` of a caller on the computer `from`. Its ids are sessions of that computer: one that is a session
   * here is dropped, and only a linked session counts as started, so no local nested or linked session can be marked by naming its local starter.
   */
  markDoneForRemote(from: string, input: { id: string; starterIds: unknown; starterTitle: string }): Promise<{ text: string; isError: boolean }> {
    const starters = this.remoteStarters(input.starterIds)
    const title = cut(headerTitle(cardText(input.starterTitle)), REMOTE_TITLE_MAX) || 'Untitled session'
    return this.finishStarted(input.id, starters, (s) => [s.linkedFromSessionId], () => `Marked done by "${title}" on ${from} (${sessionRefOf({ id: starters[0]!, computer: from })}).`)
  }

  /** The starter ids another computer names, without anything that is a session here. */
  private remoteStarters(ids: unknown, max = 21): SessionId[] {
    return Array.isArray(ids) ? ids.filter(isSessionId).slice(0, max).filter((id) => !this.knowsSession(id)) : []
  }

  private async finishStarted(
    targetId: SessionId,
    starters: SessionId[],
    startedBy: (s: SessionSummary) => Array<string | null | undefined>,
    line: () => string
  ): Promise<{ text: string; isError: boolean }> {
    const refuse = (text: string): { text: string; isError: boolean } => ({ text, isError: true })
    const summaryOf = (id: string): SessionSummary | undefined => this.summaryOf(id)
    let id = targetId
    for (let steps = 0; steps < 21; steps++) {
      const next = this.continuationOf(id)
      if (!next) break
      id = next
    }
    if (summaryOf(id)?.origin !== 'dozer') return refuse('That session no longer exists in Dozer.')
    if (starters.includes(id)) return refuse('That link is this session itself.')
    const started = chainOf(id, summaryOf).some((t) => {
      const s = summaryOf(t)
      return s !== undefined && startedBy(s).some((by) => typeof by === 'string' && starters.includes(by))
    })
    if (!started) return refuse(NOT_STARTED_BY_YOU)
    try {
      const live = this.require(id)
      const status = live.summary.status
      if (status === 'done') return { text: 'That session was already marked done.', isError: false }
      if (status === 'working') return refuse('That session is working. Wait for it with wait_for_session, then mark it done.')
      if (status === 'waiting') return refuse('That session waits for the user. Ask the user to answer it or to mark it done.')
      this.notice(live, 'info', line())
      await this.markDone(id)
      return { text: `Marked done: "${live.summary.title}".`, isError: false }
    } catch (error) {
      log('warn', 'sessions', 'mark started session done failed', { sessionId: id, error: String(error) })
      return refuse(`Could not mark the session done: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** Slice 258e (B8.7): `mark_session_done` with a link of another computer. */
  async markStartedDoneRemote(starterId: SessionId, computer: string, targetId: SessionId, signal?: AbortSignal): Promise<LinkReply> {
    const refuse = (text: string): LinkReply => ({ text, isError: true })
    const port = this.deps.remoteLinks
    const name = port?.find(computer) ?? null
    if (!port || name === null) return refuse(`No computer called "${computer}" is connected. Call list_sessions to see the connected computers.`)
    if (signal?.aborted) return refuse('The session was not marked done: it was stopped.')
    const summaryOf = (id: string): SessionSummary | undefined => this.summaryOf(id)
    try {
      return replyOf(await port.call(name, 'markDone', { id: targetId, starterIds: chainOf(starterId, summaryOf), starterTitle: headerTitle(summaryOf(starterId)?.title || 'Untitled session') }))
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error))
    }
  }

  async markRead(id: SessionId): Promise<void> {
    const live = this.require(id)
    live.summary.unread = false
    if (live.summary.status !== 'waiting') live.summary.needsMeSince = null
    this.publish(live)
  }

  async rename(id: SessionId, title: string): Promise<void> {
    const live = this.require(id)
    if (live.summary.assistant === true) throw new Error('The Assistant keeps its name.') // slice 152c (C7, P35)
    live.summary.title = title
    live.summary.titleSource = 'manual'
    this.publish(live)
  }

  /** Decision 25: applies a generated title unless the user renamed the session meanwhile. Returns whether it was applied. */
  setGeneratedTitle(id: SessionId, title: string): boolean {
    const live = this.sessions.get(id) ?? this.rehydrate(id)
    if (!live || live.summary.titleSource !== 'first_message') return false
    live.summary.title = title
    live.summary.titleSource = 'generated'
    this.publish(live)
    return true
  }

  async setModel(id: SessionId, model: string | null): Promise<void> {
    const live = this.require(id)
    // Slice 186b (B7.1, P11): a local model account runs one model; the picker offers no other, and a call that names another one is refused.
    const fixed = localModelOf(live.summary.accountId ? this.deps.getAccount(live.summary.accountId) : undefined)
    if (fixed !== undefined && model !== fixed) throw new Error(`A local model account runs only ${fixed}.`)
    await live.run?.setModel(model ?? undefined)
    live.summary.model = model
    if (this.isCodexLive(live) || this.isCopilotLive(live)) live.summary.effort = null // slice 68 (B6.4), slice 74a (B6.4): the new model's default effort; the next turn carries both
    this.publish(live)
  }

  async setPermissionMode(id: SessionId, mode: PermissionMode): Promise<void> {
    assertOffered(mode)
    const live = this.require(id)
    if (this.isCodexLive(live)) throw new Error('Use the Codex mode for this session.') // slice 68 (B6.4)
    if (this.isCopilotLive(live)) throw new Error(COPILOT_USE_MODE) // slice 74a (B6.4)
    if (this.isChat(live.summary)) throw new Error('A chat always asks before connector actions.') // P14
    await live.run?.setPermissionMode(mode)
    live.summary.permissionMode = mode
    if (mode !== 'auto') this.uncheckedGrants.delete(id) // slice 201 (P6)
    this.publish(live)
  }

  /**
   * Slice 75a (B2.1, B3, decisions 790-798): the file of a picture of this Codex session, after the checks of B2.2 (its item id is in the session's index,
   * the file lies inside the account's `generated_images`, a regular file, no link, at most 20 MB, a PNG, JPEG or WebP). The error is always
   * `This picture is no longer available.`; a session that is not Codex's says so first.
   */
  async pictureFile(id: SessionId, itemId: string, options: { archive?: boolean } = {}): Promise<{ path: string; home: string; ext: PictureInfo['ext']; bytes: number; root?: string; prefix?: 'copilot' }> {
    // Slice 85a (B3.1): a Copilot session is answered first and the Codex code below is never reached: the picture is the file Dozer wrote itself under
    // `<DOZER_HOME>/pictures/<account id>/<Copilot session id>/`, found by its id (decision 792's checks, with that folder as the root). It needs no runner:
    // an archive view and a session made before a restart read the same file, and the account may be gone.
    const copilot = this.sessions.get(id)?.summary ?? this.deps.repository.get(id)
    if (copilot && (this.isCopilotSummary(copilot) || copilot.copilotSessionId)) return this.copilotPictureFile(copilot, itemId)
    // Slice 77b (B3.3, decision 815): a picture the archive replay of this session showed is read from the account's folder first, then from the archive copy, with
    // the same checks (decision 792). It needs no live process: an archive view only reads. "Use in next message" asks with `archive: false`.
    if (options.archive !== false) {
      const known = this.sessions.get(id)?.summary ?? this.deps.repository.get(id)
      for (const candidate of archivePictureCandidates(id, itemId, known && this.isCodexSummary(known) ? this.liveAccountOf(known) : undefined)) {
        try {
          const { real, ext, bytes } = inspectPicture(candidate.path, candidate.home)
          return { path: real, home: candidate.home, ext, bytes }
        } catch {
          // the next candidate; a refusal of the last one is `NO_PICTURE` below or from the live route
        }
      }
    }
    // Only a session that is open in this run has a runner to ask. A stored one is never rehydrated here: that would start a second `codex app-server`
    // (`codexHistory`) and leave it connected, and an archive view only reads (the review of 77b).
    const live = this.sessions.get(id)
    if (!live) {
      const stored = this.deps.repository.get(id)
      if (!stored) throw new Error(`Unknown session ${id}`)
      throw new Error(this.isCodexSummary(stored) ? NO_PICTURE : 'This is not a Codex session.')
    }
    if (!this.isCodexLive(live)) throw new Error('This is not a Codex session.')
    await this.codexHistory(live) // a reopened session learns its pictures from its history
    const path = live.codex?.picturePath(itemId)
    const account = this.liveAccountOf(live.summary)
    if (!path || !account) throw new Error(NO_PICTURE)
    const { real, ext, bytes } = inspectPicture(path, account.configDir)
    return { path: real, home: account.configDir, ext, bytes } // the real path: a later swap of the path Codex named changes nothing that is revealed, saved or granted
  }

  /** Slice 85a (B3.1): the Copilot route of `pictureFile`. Every refusal is `NO_PICTURE`. */
  private copilotPictureFile(summary: SessionSummary, itemId: string): { path: string; home: string; ext: PictureInfo['ext']; bytes: number; root: string; prefix: 'copilot' } {
    const accountId = summary.accountId
    const valid = PICTURE_ID.test(itemId) && accountId && SESSION_DIR.test(accountId)
    const root = valid ? paths.copilotPictures(accountId) : null // the ACCOUNT's folder is the root of every check: a session folder that is a link out is refused
    const dir = root ? copilotPictureDir(root, summary.copilotSessionId) : null
    if (!root || !dir) throw new Error(NO_PICTURE)
    for (const ext of ['png', 'jpg', 'webp']) {
      const path = join(dir, `${itemId}.${ext}`)
      try {
        lstatSync(path) // only a name that exists is checked, so a missing extension logs no refusal
      } catch {
        continue
      }
      try {
        const { real, bytes, ext: found } = inspectPicture(path, '', { root })
        return { path: real, home: root, ext: found, bytes, root, prefix: 'copilot' }
      } catch {
        // refused (a link, a wrong type, too big): the next extension
      }
    }
    throw new Error(NO_PICTURE)
  }

  /** Slice 75a (B2): the picture as a data URL, for the window (decision 791). */
  async picture(id: SessionId, itemId: string): Promise<{ dataUrl: string; bytes: number; width: number | null; height: number | null }> {
    const { path, home, root } = await this.pictureFile(id, itemId)
    return readPicture(path, home, root ? { root } : {}) // slice 85a (B3.4): a Copilot picture is read inside its own folder
  }

  /** Slice 75a (B3.3, P4, decision 793): the picture's file is granted like a picked one and returned as an attachment for the next message. */
  async attachPicture(id: SessionId, itemId: string): Promise<PickedFile> {
    const { path } = await this.pictureFile(id, itemId, { archive: false })
    const inspected = await inspectPath(path)
    if (!inspected.ok) throw new Error(NO_PICTURE)
    grantPath(path)
    return inspected.file
  }

  /**
   * Slice 77b (B3, decisions 814, 815): the conversation of a Codex session for the archive window, read only: `thread/read` through a short process on
   * the account, else the archive copy. The pictures it shows are then asked for through `picture` and `pictureFile`.
   * Slice 79: `limits` replaces the window's caps (20,000 events, 50,000 characters of tool output); the export passes none.
   */
  codexArchiveReplay(summary: SessionSummary, limits?: ReplayOptions): Promise<ChatEvent[]> {
    const connect = this.deps.connectCodex
    return codexReplay({
      summary,
      account: ((account) => (account && isCodexAccount(account) ? account : undefined))(this.liveAccountOf(summary)), // never a Claude account
      ...(connect ? { connect: (account: Account) => connect(account) } : {}),
      archiveRoot: (this.deps.archiveRoot ?? (() => paths.archive()))(),
      version: this.deps.appVersion ?? '0.0.0',
      now: () => this.now(),
      ...(limits ? { limits } : {})
    })
  }

  /**
   * Slice 80b (B3.2, decision 848): the conversation of a Copilot session for the archive window and the export, read only: the account's own
   * `events.jsonl` when its folder is still there, else the archive copy. No runtime is started and nothing is written.
   */
  copilotArchiveReplay(summary: SessionSummary, limits?: ReplayOptions): Promise<ChatEvent[]> {
    return copilotReplay({
      summary,
      account: ((account) => (account && isCopilotAccount(account) ? account : undefined))(this.liveAccountOf(summary)), // never a Claude or Codex account
      archiveRoot: this.archiveRootDir(),
      ...(limits ? { limits } : {})
    })
  }

  /**
   * Slice 80b (B4.1): the Copilot session id an archive Resume keeps. Throws when the stored row has none, or when Copilot's own folder of it is no
   * longer in the account's home. Nothing is copied back into a Copilot home (decision 852): the runner resumes by id on the first send.
   */
  private async copilotResumeId(account: Account, stored: SessionSummary | undefined): Promise<string> {
    const id = stored?.copilotSessionId
    if (!id) throw new Error(COPILOT_NO_SESSION)
    if ((await copilotSessionFile(account.configDir, id)) === null) throw new Error(COPILOT_SESSION_GONE)
    return id
  }

  /** Slice 68 (B6.4), slice 74a: the reasoning effort of a Codex or Copilot session or chat; the next turn carries it. */
  async setEffort(id: SessionId, effort: string | null): Promise<void> {
    const live = this.require(id)
    if (!this.isCodexLive(live) && !this.isCopilotLive(live)) throw new Error('This is not a Codex session.')
    live.summary.effort = effort
    this.publish(live)
  }

  /** Slice 68 (B6.4): the mode of a Codex session; the next `turn/start` carries it. A chat has none. */
  async setCodexMode(id: SessionId, mode: CodexMode): Promise<void> {
    const live = this.require(id)
    if (this.isCopilotLive(live)) throw new Error(COPILOT_USE_MODE) // slice 74a (B6.4)
    if (!this.isCodexLive(live)) throw new Error('This is not a Codex session.')
    if (this.isChat(live.summary)) throw new Error('A chat always runs read-only.')
    live.summary.codexMode = mode
    this.publish(live)
  }

  /** Slice 74a (B6.4): the mode of a Copilot session; the next message carries it. A chat has none. */
  async setCopilotMode(id: SessionId, mode: CopilotMode): Promise<void> {
    const live = this.require(id)
    if (!this.isCopilotLive(live)) throw new Error('This is not a Copilot session.')
    if (this.isChat(live.summary)) throw new Error(COPILOT_CHAT_READ_ONLY)
    live.summary.copilotMode = mode
    this.publish(live)
  }

  /**
   * Slice 12: the models a session can switch to. Asks the live query when there is one and caches the answer for
   * the profile; otherwise (or when the SDK has nothing) the cached list, else the static fallback.
   */
  async supportedModels(id: SessionId): Promise<ModelList> {
    const live = this.require(id)
    const accountId = live.summary.accountId ?? null
    if (accountId !== null) await this.refreshModels(accountId, live.run)
    if (this.isChat(live.summary)) return this.chatModels(accountId ?? '')
    return this.modelsFor(live.summary.profileId)
  }

  /** Slice 45, B8: the models for a chat's picker. The cache is per account; a chat has no profile to ask. Never starts a Claude process; for a Codex account the first call starts one short `codex app-server` for `model/list` (slice 68b, B7.1), then the answer is cached. */
  async chatModels(accountId: AccountId): Promise<ModelList> {
    const account = accountId ? this.deps.getAccount(accountId) : undefined
    if (account && isCodexAccount(account)) return this.codexModelList(account) // slice 68b (B7.2): a short `model/list` start, cached per account
    if (account && isCopilotAccount(account)) return this.copilotModelList(account) // slice 74b (B10.1): a short `listModels` start, cached per account
    if (account && isLocalAccount(account)) return localModelList(account) // slice 186b (B7.2): the account's one model, no SDK list
    return this.modelCache.get(accountId) ?? fallbackModelList()
  }

  /**
   * Slice 12: the list for a profile picker. Never starts a Claude process (a Codex account: see `chatModels`). The cache is per account: the profile's account
   * decides. `null` = no profile yet: any cached list, else the fallback.
   */
  async modelsFor(profileId: ProfileId | null): Promise<ModelList> {
    if (profileId !== null) {
      let accountId: AccountId | null | undefined
      try {
        accountId = this.deps.getProfile(profileId).accountId
      } catch {
        accountId = undefined // a deleted profile: fall through to the fallback
      }
      const account = accountId ? this.deps.getAccount(accountId) : undefined
      if (account && isCodexAccount(account)) return this.codexModelList(account) // slice 68b (B7.2)
      if (account && isCopilotAccount(account)) return this.copilotModelList(account) // slice 74b (B10.1)
      if (account && isLocalAccount(account)) return localModelList(account) // slice 186b (B7.2)
      const own = accountId ? this.modelCache.get(accountId) : undefined
      if (own) return own
    }
    const anyCached = profileId === null ? this.modelCache.values().next().value : undefined
    return anyCached ?? fallbackModelList()
  }

  // ---- the slash command menu (slice 42, decisions 268-290) ----

  private commandKey(summary: SessionSummary): string {
    return `${summary.profileId}\0${summary.projectPath}`
  }

  /** Stores the rows of a key and tells the renderer, but only when they changed: a refetch must not start a loop. */
  private setCommandRows(summary: SessionSummary, rows: CommandRow[]): void {
    const key = this.commandKey(summary)
    const before = this.commandCatalog.get(key)
    this.commandCatalog.set(key, rows)
    if (!before || JSON.stringify(before.rows) !== JSON.stringify(rows)) this.emitCommandsChanged(summary)
  }

  private emitCommandsChanged(summary: SessionSummary): void {
    this.safeEmit('sessions:commands-changed', { profileId: summary.profileId, projectPath: summary.projectPath })
  }

  /**
   * What `/` can run in a session (B3). With a process: asks it. Else the cache of the profile and folder, started by a list-only process
   * when `opening` and nothing is cached or the cache is older than ten minutes. `opening: false` never starts a process.
   */
  async commands(id: SessionId, opening: boolean): Promise<CommandList> {
    const live = this.require(id)
    if (this.isChat(live.summary)) return { state: 'ready', commands: [] } // P12: no `/` menu in a chat, and no list-only process either
    if (this.isCodexLive(live)) return live.codex ? live.codex.skills() : { state: 'ready', commands: [], note: SKILLS_AFTER_FIRST_MESSAGE } // slice 73a (B5): the skills Codex reports
    if (this.isCopilotLive(live)) return live.copilot ? live.copilot.skills() : { state: 'ready', commands: [], note: SKILLS_AFTER_FIRST_MESSAGE_COPILOT } // slice 82b (B4.6): the skills Copilot reports
    const key = this.commandKey(live.summary)
    const catalog = this.commandCatalog
    if (live.run) {
      try {
        const rows = toCommandRows(await withTimeout(live.run.supportedCommands(), PANEL_CALL_TIMEOUT_MS, 'supportedCommands'))
        this.setCommandRows(live.summary, rows)
        return { state: 'ready', commands: rows }
      } catch (error) {
        log('debug', 'sessions', 'supportedCommands failed', { sessionId: id, error: String(error) })
      }
    }
    const entry = catalog.get(key)
    if (entry) {
      if (opening && catalog.isStale(key) && !catalog.inFlight(key)) this.startCommandList(live)
      return { state: 'ready', commands: entry.rows }
    }
    if (catalog.inFlight(key)) return { state: 'loading', commands: [] }
    if (opening) {
      catalog.setFailed(key, false)
      if (this.startCommandList(live)) return { state: 'loading', commands: [] }
      catalog.setFailed(key, true)
      this.emitCommandsChanged(live.summary)
    }
    if (catalog.failed(key)) return { state: 'failed', commands: [] }
    return { state: 'loading', commands: [] }
  }

  /**
   * B4: a process that never gets a prompt, only to read the command list; same setup as a session of this profile (decisions 62, 63, 80),
   * no transcript. Returns false when it cannot start (deleted profile, no account); every later failure goes to `onFailed`.
   */
  private startCommandList(live: LiveSession): boolean {
    const { summary } = live
    const key = this.commandKey(summary)
    let profile: Profile
    let account: Account
    try {
      profile = this.deps.getProfile(summary.profileId)
      account = this.accountFor(summary.accountId ?? profile.accountId ?? null, profile.name) // the last line of defence, as in `launch`
      if (isCodexAccount(account)) return false // slice 68 (B9.3): never a list-only Claude process on a Codex account
      if (isCopilotAccount(account)) return false // slice 70 (B7.2): nor on a Copilot account
    } catch (error) {
      log('debug', 'sessions', 'command list cannot start', { profileId: summary.profileId, reason: error instanceof Error ? error.message : String(error) })
      return false
    }
    const id = `cmdlist-${randomUUID()}`
    const abort = new AbortController()
    this.commandCatalog.begin(key, abort)
    void (async () => {
      let run: SdkQueryHandle | undefined
      try {
        let loginShellPath: string | undefined
        try {
          loginShellPath = await this.deps.loginShellPath?.()
        } catch (error) {
          log('warn', 'sessions', 'login shell PATH unavailable', { error: String(error) })
        }
        let accountServers: Record<string, unknown> = {}
        if (this.deps.readAccountMcpServers) {
          try {
            accountServers = this.deps.readAccountMcpServers(account.id)
          } catch (error) {
            log('warn', 'sessions', 'MCP servers of the account skipped for the command list', { accountId: account.id, reason: error instanceof Error ? error.message : String(error) })
          }
        }
        const options: Options = {
          cwd: summary.projectPath,
          ...this.setupOptions(id, profile, account, loginShellPath, accountServers),
          pathToClaudeCodeExecutable: this.deps.claudePath,
          ...SDK_DELIVERY,
          permissionMode: 'default',
          persistSession: false,
          abortController: abort,
          stderr: (data: string) => log('debug', 'sessions', 'claude stderr', { text: data.slice(0, 300) })
        }
        run = this.deps.sdk.start({ prompt: new PromptQueue(), options }) // never pushed to: no message is ever sent
      } catch (error) {
        this.runFiles.remove(id)
        this.commandCatalog.end(key)
        this.commandCatalog.setFailed(key, true)
        log('debug', 'sessions', 'command list failed to start', { reason: error instanceof Error ? error.message : String(error) })
        this.emitCommandsChanged(summary)
        return
      }
      try {
        await runCommandList({
          run,
          onRows: (rows) => {
            this.commandCatalog.setFailed(key, false)
            this.setCommandRows(summary, rows)
          },
          onFailed: (reason) => {
            log('debug', 'sessions', 'command list failed', { reason })
            this.commandCatalog.setFailed(key, true)
            this.emitCommandsChanged(summary)
          },
          sleep: (ms) =>
            new Promise<void>((resolve) => {
              setTimeout(resolve, ms).unref()
            }),
          now: () => Date.now(),
          cleanup: () => this.runFiles.remove(id)
        })
      } finally {
        this.commandCatalog.end(key)
      }
    })()
    return true
  }

  private async refreshModels(accountId: AccountId, run: SdkQueryHandle | null): Promise<void> {
    if (!run) return
    if (isLocalAccount(this.deps.getAccount(accountId))) return // slice 186b (B7.2): a local account offers its one model; the SDK's list is never cached for it
    try {
      const list = modelListFromSdk(await run.supportedModels())
      if (list.source === 'sdk') this.modelCache.set(accountId, list)
    } catch (error) {
      log('debug', 'sessions', 'supportedModels failed', { accountId, error: String(error) })
    }
  }

  /** Decision 22: interrupts every working or waiting session and marks it interrupted; closes every live run. */
  async quitAll(): Promise<void> {
    this.commandCatalog.abortAll() // slice 42: the list-only processes go too
    await Promise.allSettled(
      [...this.sessions.values()].map(async (live) => {
        if (isBusy(live.summary.status)) {
          this.denyPending(live, 'The app is quitting')
          const run = live.run
          if (run) {
            await Promise.race([
              run.interrupt().catch((error: unknown) => log('warn', 'sessions', 'interrupt on quit failed', { sessionId: live.summary.id, error: String(error) })),
              new Promise((resolve) => setTimeout(resolve, INTERRUPT_TIMEOUT_MS))
            ])
          } else if (live.codex) {
            await Promise.race([
              live.codex.stop().catch((error: unknown) => log('warn', 'sessions', 'codex interrupt on quit failed', { sessionId: live.summary.id, error: String(error) })),
              new Promise((resolve) => setTimeout(resolve, INTERRUPT_TIMEOUT_MS))
            ])
          } else if (live.copilot) {
            await Promise.race([
              live.copilot.stop().catch((error: unknown) => log('warn', 'sessions', 'copilot interrupt on quit failed', { sessionId: live.summary.id, error: String(error) })),
              new Promise((resolve) => setTimeout(resolve, INTERRUPT_TIMEOUT_MS))
            ])
          }
          this.apply(live, 'app_quit')
          live.summary.needsMeSince = null
        }
        if (live.codex) await live.codex.close().catch((error: unknown) => log('warn', 'sessions', 'codex close on quit failed', { sessionId: live.summary.id, error: String(error) }))
        if (live.copilot) await live.copilot.close().catch((error: unknown) => log('warn', 'sessions', 'copilot close on quit failed', { sessionId: live.summary.id, error: String(error) }))
        this.closeRun(live)
        this.publish(live)
      })
    )
  }

  // ---- continuing on another account (decision 90) ----

  private assertNotHandingOver(live: LiveSession): void {
    if (live.handingOver) throw new Error('This session is being continued on another account. Wait for it to finish.')
  }

  /** Slice 28a: also refuses when a whole handover started and completed since `epoch` was read (the flag is down again by then). */
  private assertNoHandoverSince(live: LiveSession, epoch: number): void {
    this.assertNotHandingOver(live)
    if (live.handoverEpoch !== epoch) throw new Error('This session was continued on another account while your message was being prepared. Send it in the new session.')
  }

  private handoverDeps(): HandoverDeps {
    if (!this.deps.handover) throw new Error('Continuing on another account is not available.')
    return this.deps.handover
  }

  /** The live account of a summary, or undefined when it is gone (its transcript may still be in the archive). */
  private liveAccountOf(summary: SessionSummary): Account | undefined {
    const account = summary.accountId ? this.deps.getAccount(summary.accountId) : undefined
    return account && !account.deletedAt ? account : undefined
  }

  /** B8: why a session cannot be handed over (first match wins), and the transcript it would copy. Reads only. Slice 45c, B23: a chat has its own wording. */
  private async handoverCheck(summary: SessionSummary, handover: HandoverDeps): Promise<{ blockedReason: string | null; source: HandoverSource | undefined }> {
    const chat = this.isChat(summary)
    const noun = chat ? 'chat' : 'session'
    let blockedReason: string | null = null
    if (summary.origin !== 'dozer') blockedReason = 'Only sessions started in Dozer can be continued on another account.'
    else if (summary.started === false) blockedReason = chat ? 'This chat has no conversation yet. Start a new chat on the other account instead.' : 'This session has no conversation yet. Start a new session on the other profile instead.'
    else if (isBusy(summary.status)) blockedReason = `Stop the ${noun} first: it is still working.`
    if (blockedReason) return { blockedReason, source: undefined }
    const source = await handover.locate({ ...summary }, this.liveAccountOf(summary))
    if (!source) return { blockedReason: `The transcript of this ${noun} is gone from its account and the archive has no copy, so it cannot be continued elsewhere.`, source: undefined }
    return { blockedReason: null, source }
  }

  /**
   * Slice 84a (B2.1): why a Copilot session or chat cannot be handed over (first match wins), and the events file it would carry. Reads only.
   * The first three texts are the Claude ones.
   */
  private async copilotHandoverCheck(summary: SessionSummary): Promise<{ blockedReason: string | null; source: CopilotEventsSource | undefined }> {
    const chat = this.isChat(summary)
    const noun = chat ? 'chat' : 'session'
    let blockedReason: string | null = null
    if (summary.origin !== 'dozer') blockedReason = 'Only sessions started in Dozer can be continued on another account.'
    else if (summary.started === false) blockedReason = chat ? 'This chat has no conversation yet. Start a new chat on the other account instead.' : 'This session has no conversation yet. Start a new session on the other profile instead.'
    else if (isBusy(summary.status)) blockedReason = `Stop the ${noun} first: it is still working.`
    else if (!summary.copilotSessionId) blockedReason = COPILOT_NO_HANDOVER_SESSION
    if (blockedReason) return { blockedReason, source: undefined }
    const source = await copilotEventsSource({ summary, account: this.copilotAccountOf(summary), archiveRoot: this.archiveRootDir() })
    if (!source) return { blockedReason: `The transcript of this ${noun} is gone from its account and the archive has no copy, so it cannot be continued elsewhere.`, source: undefined }
    return { blockedReason: null, source }
  }

  /** The live account of a Copilot summary, never a Claude or Codex account. */
  private copilotAccountOf(summary: SessionSummary): Account | undefined {
    const account = this.liveAccountOf(summary)
    return account && isCopilotAccount(account) ? account : undefined
  }

  private archiveRootDir(): string {
    return (this.deps.archiveRoot ?? (() => paths.archive()))()
  }

  /** Slice 84a (B3.4): the header facts of the carried text. */
  private copilotHandoverMeta(source: SessionSummary): CopilotHandoverMeta {
    return { title: source.title, accountLabel: (source.accountId ? this.deps.getAccount(source.accountId)?.label : undefined) ?? 'another account', startedAt: source.startedAt }
  }

  /** Slice 68 (B9.6): a Codex account is never the target of a handover (decision 639); slice 74a (B9.5): nor a Copilot account. */
  private assertNotCodexTarget(target: HandoverTarget): void {
    let accountId: AccountId | null | undefined
    if (target.kind === 'account') accountId = target.id
    else {
      try {
        accountId = this.deps.getProfile(target.id).accountId
      } catch {
        return // an unknown profile fails later with its own message
      }
    }
    const targetAccount = accountId ? this.deps.getAccount(accountId) : undefined
    if (isCodexAccount(targetAccount)) throw new Error(CODEX_NO_TARGET)
    if (isCopilotAccount(targetAccount)) throw new Error(COPILOT_NO_TARGET) // slice 74a (B9.5): a Copilot account is never a handover target
  }

  /** Slice 186e (B8.10): a move between a Claude account and a local model account whose direction M1 turned off is refused before anything is stopped or copied. An unknown profile fails later with its own message. */
  private assertDirection(source: SessionSummary, target: HandoverTarget): void {
    let accountId: AccountId | null | undefined
    if (target.kind === 'account') accountId = target.id
    else {
      try {
        accountId = this.deps.getProfile(target.id).accountId
      } catch {
        return
      }
    }
    const targetAccount = accountId ? this.deps.getAccount(accountId) : undefined
    if (!targetAccount) return
    const sourceProvider = providerOf(source.accountId ? this.deps.getAccount(source.accountId) : undefined)
    if (!handoverAllowed(sourceProvider, providerOf(targetAccount))) throw new Error(LOCAL_NO_DIRECTION)
  }

  /** Slice 84a (B3.1): the target of a Copilot conversation is a Copilot account. An unknown profile fails later with its own message. */
  private assertCopilotTarget(target: HandoverTarget): void {
    let accountId: AccountId | null | undefined
    if (target.kind === 'account') accountId = target.id
    else {
      try {
        accountId = this.deps.getProfile(target.id).accountId
      } catch {
        return
      }
    }
    const targetAccount = accountId ? this.deps.getAccount(accountId) : undefined
    if (targetAccount && !isCopilotAccount(targetAccount)) throw new Error(COPILOT_ONLY_TARGET)
  }

  private handoverSubject(id: SessionId): { live: LiveSession | undefined; summary: SessionSummary } {
    const live = this.sessions.get(id) ?? this.rehydrate(id)
    const summary = live?.summary ?? this.deps.repository.get(id)
    if (!summary) throw new Error(`Unknown session ${id}`)
    return { live, summary }
  }

  /** B8: what a handover of `id` would copy and where it could go. Starts nothing, writes nothing. */
  async handoverPreview(id: SessionId): Promise<HandoverPreview> {
    const handover = this.handoverDeps()
    const { summary } = this.handoverSubject(id)
    if (this.isCodexSummary(summary)) throw new Error(CODEX_NO_HANDOVER) // slice 68 (B9.6, decision 639)
    // Slice 84a (B2): a Copilot conversation has its own check and its own targets (Copilot accounts only).
    const copilot = this.isCopilotSummary(summary)
    const { blockedReason, source } = copilot ? await this.copilotHandoverCheck(summary) : await this.handoverCheck(summary, handover)
    const found = { source: source?.kind ?? null, transcriptBytes: source ? source.bytes : null, blockedReason }
    // Slice 186e (B8.9): the targets follow the provider of the source's account (an unknown account counts as Claude), so a local session is offered local and Claude accounts.
    const sourceProvider = providerOf(summary.accountId ? this.deps.getAccount(summary.accountId) : undefined)
    // Slice 45c, B21: a chat has no profile, so it lists accounts.
    if (this.isChat(summary)) return { targets: [], accountTargets: chatHandoverTargets(handover.listAccounts(), summary.accountId, sourceProvider), ...found }
    // A session without a profile that is not in the chat folder: the folder is unavailable, so no profile can take it (as `continueOnAccount`).
    if (summary.profileId === '') return { targets: [], ...found, blockedReason: found.blockedReason ?? 'Chats are unavailable: the chat folder could not be made.' }
    return { targets: handoverTargets(handover.listProfiles(), handover.listAccounts(), summary.accountId, sourceProvider), ...found }
  }

  /**
   * B9: copies the transcript of `id` into the account of `targetProfileId`, creates the linked session that forks it on its
   * first message, and marks the source Done. Any throw before the new record exists leaves nothing new behind.
   */
  async continueOnAccount(id: SessionId, targetProfileId: ProfileId): Promise<SessionSummary> {
    return this.continueFrom(id, { kind: 'profile', id: targetProfileId })
  }

  /** Slice 45c, B22: like `continueOnAccount` for a chat, which has no profile: the target is an account. */
  async continueChatOnAccount(id: SessionId, accountId: AccountId): Promise<SessionSummary> {
    // Slice 152c (C7, P24): an Assistant chat stays on its account; it is changed in Settings.
    if ((this.sessions.get(id)?.summary ?? this.deps.repository.get(id))?.assistant === true) throw new Error('The Assistant does not move to another account. Change its account in Settings.')
    return this.continueFrom(id, { kind: 'account', id: accountId })
  }

  private async continueFrom(id: SessionId, target: HandoverTarget): Promise<SessionSummary> {
    const handover = this.handoverDeps()
    const { live: sourceLive, summary: source } = this.handoverSubject(id)
    if (this.isCodexSummary(source)) throw new Error(CODEX_NO_HANDOVER) // slice 68 (B9.6, decision 639)
    const copilot = this.isCopilotSummary(source)
    // Slice 84a (B3.1): a Copilot source goes to a Copilot account only, checked before anything is stopped or read; the others keep their refusals.
    if (copilot) this.assertCopilotTarget(target)
    else {
      this.assertNotCodexTarget(target)
      this.assertDirection(source, target)
    }
    // Before anything is stopped or copied: a chat never continues on a profile, a session never directly on an account.
    // `profileId === ''` also holds when the chat folder is unavailable and `isChat` cannot tell: fail closed.
    if (target.kind === 'profile' && (this.isChat(source) || source.profileId === '')) throw new Error('Pick an account: a chat has no profile.')
    if (target.kind === 'account' && !this.isChat(source)) throw new Error('Only a chat continues on an account directly.')
    if (sourceLive?.handingOver) throw new Error('This session is already being continued on another account.')
    // From here to the end `send` is refused for the source, so nothing can start a process or append to the transcript.
    if (sourceLive) sourceLive.handingOver = true
    try {
      return copilot ? await this.handOverCopilot(sourceLive, source, target) : await this.handOver(handover, sourceLive, source, target)
    } finally {
      if (sourceLive) sourceLive.handingOver = false
    }
  }

  private async handOver(handover: HandoverDeps, sourceLive: LiveSession | undefined, source: SessionSummary, target: HandoverTarget): Promise<SessionSummary> {
    const check = await this.handoverCheck(source, handover)
    if (check.blockedReason) throw new Error(check.blockedReason)
    if (!sourceLive) throw new Error(`Unknown session ${source.id}`)

    const chat = target.kind === 'account'
    const profile = target.kind === 'profile' ? this.deps.getProfile(target.id) : undefined
    const account = profile ? this.accountFor(profile.accountId ?? null, profile.name) : this.accountForChat(target.id) // decision 65: never ~/.claude
    if (account.id === source.accountId) throw new Error(chat ? 'Pick another account: the chat already runs on this one.' : 'Pick a profile on another account: this one uses the same account as the session.')
    if (account.lastAuthState !== 'logged_in') throw new Error(`${account.label} is not logged in. Log in to it first.`)
    assertOffered(source.permissionMode)

    // Stop the source and wait until its stream has ended. That means the process was signalled, not that it exited, so the
    // copy reads what the transcript holds by now; a later append would only add to the source, which stays untouched.
    // A send that was already starting a process when this began finishes that start first, so closeRun stops it too.
    await sourceLive.launching?.catch(() => undefined)
    this.closeRun(sourceLive)
    let timer: ReturnType<typeof setTimeout> | undefined
    const timedOut = await Promise.race([
      (sourceLive.pumpDone ?? Promise.resolve()).then(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(true), HANDOVER_STOP_TIMEOUT_MS)
      })
    ])
    clearTimeout(timer)
    if (timedOut) throw new Error('Claude Code did not stop within 5 seconds. Try again.')
    // Nothing may have revived the source meanwhile (a send that was already past its checks).
    if (isBusy(sourceLive.summary.status) || sourceLive.launching || sourceLive.run) throw new Error(`Stop the ${chat ? 'chat' : 'session'} first: it is still working.`)

    const located = await handover.locate({ ...sourceLive.summary }, this.liveAccountOf(sourceLive.summary))
    if (!located) throw new Error(`The transcript of this ${chat ? 'chat' : 'session'} is gone from its account and the archive has no copy, so it cannot be continued elsewhere.`)
    const copied = await handover.copy(located, account)

    const now = this.now()
    const sourceAccountLabel = (source.accountId ? this.deps.getAccount(source.accountId)?.label : undefined) ?? 'another account'
    // Slice 186e (B8.11, P26): a local target runs the one model of its account; a Claude target after a local source starts from the profile's default (none for a chat); every other handover keeps the model.
    const sourceAccount = source.accountId ? this.deps.getAccount(source.accountId) : undefined
    const model = isLocalAccount(account) ? localModelOf(account) : isLocalAccount(sourceAccount) ? (chat ? null : (profile?.defaultModel ?? null)) : source.model
    const continuation = this.newContinuation(source, account, profile, now, { model: model ?? null })
    return this.finishHandover(
      sourceLive,
      source,
      continuation,
      account,
      chat,
      now,
      // Slice 186e (P30, decision 2181): on a local target the usage sentence is untrue; the context window is the limit (no `local` object: today's text).
      `Continued from “${source.title}” on ${sourceAccountLabel}. The whole conversation was copied (${formatBytes(copied.bytes)}, from ${copied.from === 'archive' ? 'the archive' : 'the account'}). ${
        isLocalAccount(account) && account.local
          ? `Your first message re-reads all of it; a long conversation may not fit in this model's context window of ${account.local.contextWindow.toLocaleString('en-US')} tokens.`
          : "Your first message re-reads it without the prompt cache, which uses more of this account's usage than a normal turn."
      }`
    )
  }

  /**
   * Slice 84a (B3.5): the new session of a handover, empty and not started. `extra` is added to its summary (a Copilot continuation carries the
   * effort and the Copilot mode of the source); a Claude handover passes none.
   */
  private newContinuation(source: SessionSummary, account: Account, profile: Profile | undefined, now: Date, extra: Partial<SessionSummary>): LiveSession {
    return {
      summary: {
        id: randomUUID(),
        profileId: profile?.id ?? '', // a chat has no profile
        accountId: account.id,
        projectPath: realOrGiven(source.projectPath), // slice 218 (B1.2)
        title: source.title,
        titleSource: source.titleSource === 'manual' ? 'manual' : 'generated',
        origin: 'dozer',
        status: 'idle',
        waitingKind: null,
        unread: false,
        needsMeSince: null,
        model: source.model,
        permissionMode: source.permissionMode,
        startedAt: now.toISOString(),
        endedAt: null,
        turns: 0,
        started: false,
        continuedFromId: source.id,
        usageLimit: null,
        // Slice 62 (B20): the continuation of a nested session stays nested; its own turns notify nobody.
        ...(source.parentSessionId ? { parentSessionId: source.parentSessionId } : {}),
        ...extra
      },
      events: [],
      run: null,
      queue: new PromptQueue(),
      abort: new AbortController(),
      translateContext: createTranslateContext(),
      staleResults: 0,
      launching: undefined,
      authReported: false,
      usageNoticed: false,
      handingOver: false,
      handoverEpoch: 0,
      tasks: new TaskTracker(() => this.now()),
      tasksDirty: false,
      lastContext: null,
      notifyParent: false,
      stopped: false,
      pendingNotices: [],
      pendingMessages: [],
      notifySenders: new Set<SessionId>(),
      notifyRemote: new Set<string>(),
      chromeCheck: false,
      codex: null,
      copilot: null
    }
  }

  /** B3.6, the tail both handovers share: the continuation is registered and published, grants and nested sessions move, the notices are added, the source is Done. */
  private finishHandover(sourceLive: LiveSession, source: SessionSummary, continuation: LiveSession, account: Account, chat: boolean, now: Date, continuationNotice: string): SessionSummary {
    this.sessions.set(continuation.summary.id, continuation)
    this.publish(continuation)
    this.deps.browser?.close(source.id) // slice 112 (B5.4): the continuation exists; the page of the session it leaves is closed (its own starts blank)
    try {
      this.deps.sessionLinks?.copyGrants(source.id, continuation.summary.id) // slice 48 (B13): what this session may read, its continuation may read
    } catch (error) {
      log('warn', 'sessions', 'copying session link grants failed', { sessionId: source.id, error: String(error) })
    }
    this.reparentChildren(source.id, continuation.summary.id)
    // Slice 121 (B7.4): the messages the source still held, and the senders to tell, go with its children to the continuation.
    continuation.pendingMessages.push(...sourceLive.pendingMessages.splice(0))
    for (const senderId of sourceLive.notifySenders) continuation.notifySenders.add(senderId)
    sourceLive.notifySenders.clear()
    for (const entry of sourceLive.notifyRemote) continuation.notifyRemote.add(entry)
    sourceLive.notifyRemote.clear()
    this.settleMessages(continuation)
    try {
      this.deps.schedules?.repointSource(source.id, continuation.summary.id) // slice 88b (B6.6, P35): the schedules this session made follow its continuation
    } catch (error) {
      log('warn', 'sessions', 'moving schedules to the continuation failed', { sessionId: source.id, error: String(error) })
    }
    this.notice(continuation, 'info', continuationNotice)

    sourceLive.handoverEpoch += 1 // slice 28a, P1: success only; a send that waited on its attachments meanwhile is refused
    sourceLive.summary.usageLimit = null
    if (canTransition(sourceLive.summary.status, 'mark_done')) {
      this.apply(sourceLive, 'mark_done')
      sourceLive.summary.endedAt = now.toISOString()
      sourceLive.summary.unread = false
      sourceLive.summary.needsMeSince = null
    }
    this.notice(sourceLive, 'info', `Continued on ${account.label} as a new ${chat ? 'chat' : 'session'}.`)
    this.publish(sourceLive)
    this.settleNotices(sourceLive) // slice 62 (B19): what it still held for its nested sessions becomes log lines
    return { ...continuation.summary }
  }

  /**
   * Slice 84a (B3.2 to B3.7, decisions 903, 916): continues a Copilot session or chat on another Copilot account as a NEW session. Copilot cannot
   * move a session between accounts and Dozer writes nothing into a Copilot home, so the continuation's first message carries the earlier
   * conversation as text (`copilotCarried`). Here: the checks, the stop of the source, one read of its events file to count and prove it can be
   * read, then the shared tail. Nothing new exists before the read succeeds.
   */
  private async handOverCopilot(sourceLive: LiveSession | undefined, source: SessionSummary, target: HandoverTarget): Promise<SessionSummary> {
    const check = await this.copilotHandoverCheck(source)
    if (check.blockedReason) throw new Error(check.blockedReason)
    if (!sourceLive) throw new Error(`Unknown session ${source.id}`)

    const chat = target.kind === 'account'
    const noun = chat ? 'chat' : 'session'
    const profile = target.kind === 'profile' ? this.deps.getProfile(target.id) : undefined
    const account = profile ? this.accountFor(profile.accountId ?? null, profile.name) : this.accountForChat(target.id) // decision 65
    if (account.id === source.accountId) throw new Error(chat ? 'Pick another account: the chat already runs on this one.' : 'Pick a profile on another account: this one uses the same account as the session.')
    if (account.lastAuthState !== 'logged_in') throw new Error(`${account.label} is not logged in. Log in to it first.`)

    // Stop the source: its Copilot client is closed within the same cap as a Claude process (decision 916).
    if (sourceLive.copilot) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const timedOut = await Promise.race([
        sourceLive.copilot.close().then(() => false, () => false), // a close that failed has stopped what it could; the client is dropped below
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(true), HANDOVER_STOP_TIMEOUT_MS)
        })
      ])
      clearTimeout(timer)
      if (timedOut) throw new Error('Copilot did not stop within 5 seconds. Try again.')
      sourceLive.copilot = null
    }
    if (isBusy(sourceLive.summary.status)) throw new Error(`Stop the ${noun} first: it is still working.`)

    let built: CopilotHandoverText | undefined
    try {
      built = copilotHandoverText(await this.copilotArchiveReplay(sourceLive.summary, HANDOVER_REPLAY_LIMITS), this.copilotHandoverMeta(sourceLive.summary))
    } catch (error) {
      log('warn', 'sessions', 'reading the Copilot conversation for a handover failed', { sessionId: source.id, error: String(error) })
    }
    if (!built || built.messages === 0) throw new Error(`The conversation of this ${noun} could not be read, so it cannot be continued elsewhere.`)

    const now = this.now()
    const sourceAccountLabel = (source.accountId ? this.deps.getAccount(source.accountId)?.label : undefined) ?? 'another account'
    const continuation = this.newContinuation(source, account, profile, now, { effort: source.effort ?? null, ...(source.copilotMode ? { copilotMode: source.copilotMode } : {}) })
    const left = built.leftOut > 0 ? ` The oldest part did not fit (${built.leftOut} entries left out); the first message of the conversation is kept.` : ''
    return this.finishHandover(
      sourceLive,
      source,
      continuation,
      account,
      chat,
      now,
      `Continued from “${source.title}” on ${sourceAccountLabel}. Copilot cannot move a session between accounts, so your first message here carries the earlier conversation as text (${built.messages} messages, ${formatBytes(built.bytes)}, from ${check.source?.kind === 'archive' ? 'the archive' : 'the account'}). That first message costs more than a normal one.${left}${source.continuedFromId ? ' Earlier sessions it continued from are not carried; open them through “Continued from”.' : ''}`
    )
  }

  /**
   * Slice 84a (B4.1, decisions 906, 907, 908): the first message of a Copilot continuation: the earlier conversation, read again from the source,
   * then the user's text; the user's text alone is what the window shows. Never throws: a conversation that cannot be read is a warning and the
   * message goes without it. Built at every send until the continuation has a Copilot session; never stored.
   */
  private async copilotCarried(live: LiveSession, text: string): Promise<{ prompt: string; displayPrompt?: string }> {
    try {
      const sourceId = live.summary.continuedFromId
      const source = sourceId ? (this.sessions.get(sourceId)?.summary ?? this.deps.repository.get(sourceId)) : undefined
      if (!source) throw new Error('the earlier session is gone')
      const built = copilotHandoverText(await this.copilotArchiveReplay(source, HANDOVER_REPLAY_LIMITS), this.copilotHandoverMeta(source))
      if (built.messages === 0) throw new Error('it holds no messages')
      return { prompt: wrapHandover(built.body, text), displayPrompt: text }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      this.notice(live, 'warning', `The earlier conversation could not be read (${message.slice(0, 300)}). This message goes without it.`)
      return { prompt: text }
    }
  }


  // ---- nested sessions (slice 62, decisions 581-604) ----

  /** B6: the nested sessions of `parentId` that are not Done, in memory first and then in the repository. */
  private openChildren(parentId: SessionId): SessionSummary[] {
    const byId = new Map<SessionId, SessionSummary>()
    for (const s of this.deps.repository.list()) if (s.parentSessionId === parentId) byId.set(s.id, s)
    for (const live of this.sessions.values()) if (live.summary.parentSessionId === parentId) byId.set(live.summary.id, live.summary)
    return [...byId.values()].filter((s) => s.origin === 'dozer' && s.status !== 'done')
  }

  /** Slice 175 (B4.1): the linked sessions `starterId` started that are not Done, in memory first and then in the repository. */
  private openLinked(starterId: SessionId): SessionSummary[] {
    return this.openLinkedOf(new Set([starterId]))
  }

  private openLinkedOf(starterIds: ReadonlySet<SessionId>): SessionSummary[] {
    const byId = new Map<SessionId, SessionSummary>()
    for (const s of this.deps.repository.list()) if (s.linkedFromSessionId && starterIds.has(s.linkedFromSessionId)) byId.set(s.id, s)
    for (const live of this.sessions.values()) if (live.summary.linkedFromSessionId && starterIds.has(live.summary.linkedFromSessionId)) byId.set(live.summary.id, live.summary)
    return [...byId.values()].filter((s) => s.origin === 'dozer' && s.status !== 'done')
  }

  /** Slice 167a (B2): the nested sessions of `parentId` that are working or waiting; a run's cap counts these only. */
  private busyChildren(parentId: SessionId): SessionSummary[] {
    return this.openChildren(parentId).filter((s) => isBusy(s.status))
  }

  /** Slice 167a: the scheduled run that `summary` is a nested session of, if any. */
  private runParentOf(summary: SessionSummary): SessionSummary | undefined {
    const parentId = summary.parentSessionId
    if (!parentId) return undefined
    const parent = this.sessions.get(parentId)?.summary ?? this.deps.repository.get(parentId)
    return parent?.scheduleId ? parent : undefined
  }

  private isRunChild(summary: SessionSummary): boolean {
    return this.runParentOf(summary) !== undefined
  }

  /** Slice 167a (B5.2, P3, P11): a run that closes takes its idle, failed and stopped nested sessions with it; a busy one stays open. */
  private closeRunChildren(runId: SessionId): void {
    for (const child of this.openChildren(runId)) {
      if (child.status !== 'idle' && child.status !== 'error' && child.status !== 'interrupted') continue
      void this.markDone(child.id).catch((error: unknown) => {
        log('warn', 'sessions', 'closing a nested session of a run failed', { sessionId: child.id, error: String(error) })
      })
    }
  }

  /**
   * B6-B10: the `start_session` tool of `parentId`. Every refusal is a result Claude can read, never a throw. The card (B7) is raised here,
   * in every permission mode (P5); `signal` is the tool call's, so Stop on the parent and the 660 s timeout cancel it.
   */
  async startNested(parentId: SessionId, input: { title: string; prompt: string; profile?: string }, signal?: AbortSignal): Promise<{ text: string; isError: boolean }> {
    const refuse = (text: string): { text: string; isError: boolean } => ({ text, isError: true })
    const parent = this.sessions.get(parentId) ?? this.rehydrate(parentId)
    if (!parent) return refuse(`Could not start the nested session: Unknown session ${parentId}`)
    // Slice 167a (B2, P2): a run counts the children working or waiting; every other parent the open ones.
    const isRun = Boolean(parent.summary.scheduleId)
    const capText = isRun
      ? `This run already has ${NESTED_MAX_OPEN} nested sessions working. Wait for one with wait_for_session, then start the next.`
      : `This session already has ${NESTED_MAX_OPEN} open nested or linked sessions. Ask the user to mark one Done first.`
    // Slice 175 (B4.2, P15): an interactive session counts its open nested and its open linked sessions together; a run counts the working nested ones only.
    const capReached = (): boolean => (isRun ? this.busyChildren(parentId).length : this.openChildren(parentId).length + this.openLinked(parentId).length) >= NESTED_MAX_OPEN
    if (this.isChat(parent.summary)) return refuse('Nested sessions cannot start nested sessions.')
    if (parent.summary.parentSessionId) return refuse('Nested sessions cannot start nested sessions. Give a space from list_spaces to start a linked session.') // slice 175 (B2.3)
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (title === '' || title.length > NESTED_TITLE_MAX) return refuse(`Give a title of 1 to ${NESTED_TITLE_MAX} characters.`)
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
    if (prompt === '') return refuse('Give the task as a non-empty prompt.')
    // Slice 262b (B5.3): a named profile. `other` stays null for no name and for the parent's own profile (a plain nested start, P15.1).
    const named = input.profile?.trim() ?? ''
    const targets = named === '' ? undefined : this.deps.assistant?.targets()
    let other: { profile: Profile; account: Account } | null = null
    if (named !== '') {
      if (this.isCodexLive(parent) || this.isCopilotLive(parent)) return refuse('Give a space with the profile, or leave both out for a nested session.')
      if (!targets) return refuse('Nested sessions on another profile are not available.')
      const found = resolveProfile(targets, named)
      if (!found.ok) return refuse(found.error)
      if (found.profile.id !== parent.summary.profileId) other = found
    }
    const crossAccount = other !== null && other.account.id !== (parent.summary.accountId ?? '')
    const otherWords = other ? `on the profile ${other.profile.name} (${other.account.label})` : ''
    if (capReached()) return refuse(capText)
    // Slice 258e (B8.5, decisions 1982, 2804): what this session started on other computers is in the same cap. Asked only when one is connected.
    const cap = this.linkedCap(parentId, capText)
    let elsewhere: Elsewhere | null = null
    if (!isRun && this.othersConnected()) {
      const { no, seen } = await this.capElsewhere(cap, signal, null) // slice 258e (B8.5)
      if (no) return no
      elsewhere = seen
    }

    // Slice 78a (B3.1, decision 823): a Codex parent gets a Codex card that names its Codex mode; the Claude card is unchanged.
    const codexParent = this.isCodexLive(parent)
    // Slice 83a (B3.1, P9): a Copilot parent gets a Copilot card that names its Copilot mode; its child is a Copilot session (decision 581).
    const copilotParent = this.isCopilotLive(parent)
    const toolName = codexParent ? 'CodexStartSession' : copilotParent ? 'CopilotStartSession' : NEST_TOOL
    const nestInput = { title: input.title, prompt: input.prompt, ...(other ? { profile: other.profile.name } : {}) }
    const decisionReason = other
      ? `Starts a nested session ${otherWords}, in this folder, in ${parent.summary.permissionMode} mode. It runs on ${crossAccount ? 'that' : 'this'} subscription.`
      : codexParent
        ? `Starts a nested Codex session on this profile, in this folder, in ${codexModeWords(parent.summary.codexMode)} mode. It runs on this subscription.`
        : copilotParent
          ? `Starts a nested Copilot session on this profile, in this folder, in ${copilotModeWords(parent.summary.copilotMode)} mode. It runs on this subscription.`
          : `Starts a nested session on this profile, in this folder, in ${parent.summary.permissionMode} mode. It runs on this subscription.`
    // Slice 100 (B3, decisions 1162-1171): the session grant wins over the account switch; either one skips the card but leaves a resolved line.
    // Slice 262b (B5.4): on another account only that account's list skips the card (P7).
    const by: 'session' | 'account' | 'otherAccount' | null = crossAccount
      ? this.allowedFrom(parent.summary.accountId, other!.account.id)
        ? 'otherAccount'
        : null
      : this.nestGrants.has(parentId)
        ? 'session'
        : this.deps.getAccount(parent.summary.accountId ?? '')?.nestWithoutAsking === true
          ? 'account'
          : null
    if (by !== null) {
      const request: PermissionRequest = {
        id: randomUUID(),
        sessionId: parentId,
        toolName,
        input: nestInput,
        hasSuggestions: false,
        blockedPath: null,
        decisionReason,
        createdAt: this.now().toISOString(),
        autoAllowed: by
      }
      this.append(parent, { type: 'permission_request', request })
      this.append(parent, { type: 'permission_resolved', requestId: request.id, answer: { kind: 'allow_once' } })
      this.publish(parent)
    } else {
      const asking = this.broker.ask(parentId, toolName, nestInput, { signal: signal ?? new AbortController().signal, decisionReason, offersSession: !crossAccount })
      // `ask` registers the card before it returns: it is the newest of this session. `answer()` keeps its raw answer (decision 1167: Allow once and Allow for this session look alike to the broker); it is dropped once the call settles.
      const requestId = this.broker.pending(parentId).at(-1)?.id
      let answer: Awaited<typeof asking>
      try {
        answer = await asking
      } finally {
        if (requestId) {
          const raw = this.codexAnswers.get(requestId)
          this.codexAnswers.delete(requestId)
          if (raw?.kind === 'allow_session' && !crossAccount) this.nestGrants.add(parentId)
        }
      }
      if (answer.behavior !== 'allow') return refuse('The user did not allow this nested session.')
    }
    if (capReached()) return refuse(capText)
    if (!isRun && this.othersConnected()) {
      const { no } = await this.capElsewhere(cap, signal, elsewhere)
      if (no) return no
    }
    const withdrawn = this.accountSwitchGone(parent, by)
    if (withdrawn) return withdrawn
    if (other) {
      const gone = this.allowGone(parent, by, other.account.id)
      if (gone) return gone
      // B5.5 (P15.6): the card may have waited: the profile may be gone or on another account since.
      const again = resolveProfile(targets!, other.profile.name)
      if (!again.ok) return refuse(again.error)
      if (again.profile.id !== other.profile.id || again.account.id !== other.account.id) return refuse('The profile changed while the card was open. Call list_profiles and try again.')
    }

    const from: NestedFrom = { direction: 'parent', sessionId: parentId, title: parent.summary.title }
    try {
      const { summary: p } = parent
      // Slice 78a (B3.2, decision 824): a Codex child takes the parent's Codex mode, model and effort (decision 586 for Codex); `permissionMode` is never read for Codex.
      const child = await this.startSession(
        {
          // Slice 262b (B5.6): a named profile brings its own account and model; the folder and the mode stay the parent's.
          profileId: other ? other.profile.id : p.profileId,
          projectPath: p.projectPath,
          ...(other ? {} : { accountId: p.accountId ?? undefined }),
          permissionMode: p.permissionMode,
          ...(codexParent ? { codexMode: p.codexMode ?? 'workspace', effort: p.effort ?? null } : {}),
          // Slice 83a (B3.2, P10): a Copilot child takes the parent's Copilot mode, model and effort, on the same profile, account and folder.
          ...(copilotParent ? { copilotMode: p.copilotMode ?? 'ask', effort: p.effort ?? null } : {}),
          firstMessage: `${nestedHeader(from)}\n${prompt}`
        },
        { title, parentSessionId: parentId, model: other ? (other.profile.defaultModel ?? null) : p.model, from }
      )
      try {
        this.deps.sessionLinks?.grantChild(parentId, child.id) // P9: the parent reads what it started
      } catch (error) {
        log('warn', 'sessions', 'granting the parent access to its nested session failed', { sessionId: parentId, error: String(error) })
      }
      const started = `Started nested session "${title}"${other ? ` ${otherWords}` : ''}: dozer://session/${child.id}.`
      return {
        text: isRun
          ? `${started} Wait for it with wait_for_session before report_run.`
          : `${started} You get a message when this task ends. Watch it with read_session or wait_for_session.`,
        isError: false
      }
    } catch (error) {
      return refuse(`Could not start the nested session: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /**
   * Slice 175 (B3, decisions 1968-1985): the `start_session` tool with a `space`: a fresh top-level session in one of the user's spaces, started by
   * `starterId`. Fire and forget: the starter gets the link and read access, no notice when it ends (P13). Every refusal is a result, never a throw.
   * The card is raised here in every permission mode; `signal` is the tool call's.
   */
  async startLinked(starterId: SessionId, input: { title: string; prompt: string; space: string; profile?: string }, signal?: AbortSignal): Promise<{ text: string; isError: boolean }> {
    const refuse = (text: string): { text: string; isError: boolean } => ({ text, isError: true })
    const asked = this.linkedStarter(starterId, input)
    if ('text' in asked) return asked
    const { starter, title, prompt } = asked
    const targets = this.deps.assistant?.targets()
    if (!targets) return refuse('Linked sessions are not available.')
    const target = resolveTarget(targets, { space: typeof input.space === 'string' ? input.space : '', ...(typeof input.profile === 'string' && input.profile !== '' ? { profile: input.profile } : {}) })
    if (!target.ok) return refuse(target.error)
    // B4: an interactive starter shares one cap with its nested sessions; a run's linked sessions count nowhere (P14).
    const isRun = Boolean(starter.summary.scheduleId)
    const capText = LINKED_CAP_TEXT
    const cap = this.linkedCap(starterId, capText)
    const capReached = (): boolean => !isRun && cap.localOpen() >= NESTED_MAX_OPEN
    if (capReached()) return refuse(capText)
    let elsewhere: Elsewhere | null = null
    if (!isRun && this.othersConnected()) {
      const { no, seen } = await this.capElsewhere(cap, signal, null) // slice 258e (B8.5)
      if (no) return no
      elsewhere = seen
    }

    const crossAccount = target.account.id !== (starter.summary.accountId ?? '')
    const cardInput = { title, space: target.space.path, profile: target.profile.name, prompt }
    const shown = startedMode(starter.summary) // slice 243 (B1.3): the mode the card says; read again at the start
    const decisionReason = `Starts the linked session "${title}" on the profile ${target.profile.name} (${target.account.label}), in ${target.space.path}, in ${shown} mode. It runs on that subscription, and this session may read it afterwards.`
    // Slice 100 (B3): inside one account the session grant wins over the account switch and either skips the card, leaving a resolved line.
    // Slice 262a (B3.1): another account asks unless the target account lists the starter's.
    const by: 'session' | 'account' | 'otherAccount' | null = crossAccount
      ? this.allowedFrom(starter.summary.accountId, target.account.id)
        ? 'otherAccount'
        : null
      : this.nestGrants.has(starterId)
        ? 'session'
        : this.deps.getAccount(starter.summary.accountId ?? '')?.nestWithoutAsking === true
          ? 'account'
          : null
    if (by !== null) {
      const request: PermissionRequest = {
        id: randomUUID(),
        sessionId: starterId,
        toolName: NEST_TOOL,
        input: cardInput,
        hasSuggestions: false,
        blockedPath: null,
        decisionReason,
        createdAt: this.now().toISOString(),
        autoAllowed: by
      }
      this.append(starter, { type: 'permission_request', request })
      this.append(starter, { type: 'permission_resolved', requestId: request.id, answer: { kind: 'allow_once' } })
      this.publish(starter)
    } else {
      const asking = this.broker.ask(starterId, NEST_TOOL, cardInput, { signal: signal ?? new AbortController().signal, decisionReason, offersSession: !crossAccount })
      const requestId = this.broker.pending(starterId).at(-1)?.id
      let answer: Awaited<typeof asking>
      try {
        answer = await asking
      } finally {
        if (requestId) {
          const raw = this.codexAnswers.get(requestId)
          this.codexAnswers.delete(requestId)
          if (raw?.kind === 'allow_session' && !crossAccount) this.nestGrants.add(starterId)
        }
      }
      if (answer.behavior !== 'allow') return refuse('The user did not allow this linked session.')
    }
    if (capReached()) return refuse(capText) // the card may have waited
    if (!isRun && this.othersConnected()) {
      const { no } = await this.capElsewhere(cap, signal, elsewhere)
      if (no) return no
    }
    const withdrawn = this.accountSwitchGone(starter, by)
    if (withdrawn) return withdrawn
    const gone = this.allowGone(starter, by, target.account.id)
    if (gone) return gone
    // The card may have waited: the space may be hidden or gone, or its profile may have moved to another account, since. Resolve again; start nothing if it no longer does.
    const again = resolveTarget(targets, { space: target.space.path, profile: target.profile.name })
    if (!again.ok) return refuse(again.error)
    if (again.profile.id !== target.profile.id || again.account.id !== target.account.id) return refuse('The profile changed while the card was open. Call list_profiles and try again.')

    try {
      const child = await this.startSession(
        {
          profileId: again.profile.id,
          projectPath: again.space.path,
          permissionMode: shown === 'auto' ? startedMode(starter.summary) : 'default',
          firstMessage: `${nestedHeader({ direction: 'peer', sessionId: starterId, title: starter.summary.title })}\n${prompt}`
        },
        undefined,
        undefined,
        { title, linkedFromSessionId: starterId }
      )
      try {
        this.deps.sessionLinks?.grantRead(starterId, child.id) // B3.9: the starter reads what it started
      } catch (error) {
        log('warn', 'sessions', 'granting the starter access to its linked session failed', { sessionId: starterId, error: String(error) })
      }
      return {
        text: `Started linked session "${title}": ${sessionLinkOf(child.id)}, in ${target.space.name}. It runs on its own; read it with read_session, or wait for it with wait_for_session if you need its result.`,
        isError: false
      }
    } catch (error) {
      return refuse(`Could not start the linked session: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** Slice 175 (B3): the checks on the starter, title and prompt that a linked start makes, here and on another computer. */
  private linkedStarter(starterId: SessionId, input: { title: string; prompt: string }): { starter: LiveSession; title: string; prompt: string } | LinkReply {
    const refuse = (text: string): LinkReply => ({ text, isError: true })
    const starter = this.sessions.get(starterId) ?? this.rehydrate(starterId)
    if (!starter || this.isChat(starter.summary)) return refuse('Only a session in a folder can start a linked session.')
    // Slice 212 (B2.6, P3): in an operator's folder there is one way in, `start_in_space`.
    if (this.deps.operatorReach?.owns(starter.summary.projectPath)) return refuse('An operator starts sessions in a space with start_in_space.')
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (title === '' || title.length > NESTED_TITLE_MAX) return refuse(`Give a title of 1 to ${NESTED_TITLE_MAX} characters.`)
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
    if (prompt === '') return refuse('Give the task as a non-empty prompt.')
    if (prompt.length > MESSAGE_MAX) return refuse(`Give the task as a prompt of 1 to ${MESSAGE_MAX} characters.`)
    return { starter, title, prompt }
  }

  /** Slice 258e (B8.5): whether a connected computer can hold sessions of a starter here. */
  private othersConnected(): boolean {
    return this.deps.remoteLinks?.computers().some((c) => c.connected) === true
  }

  /** The one cap of 5 a session's nested and linked sessions share, here and elsewhere. */
  private linkedCap(starterId: SessionId, text: string): Cap {
    return { key: starterId, max: NESTED_MAX_OPEN, text, localOpen: () => this.openChildren(starterId).length + this.openLinked(starterId).length, starterIds: () => [starterId] }
  }

  /**
   * Slice 258e (B8.5): the sessions `starterIds` have open on every connected computer. A computer that does not answer, or answers with
   * anything but a number, counts none; one that has not answered after `limitMs` or when `signal` aborts is given up on.
   */
  private async countElsewhere(starterIds: SessionId[], signal?: AbortSignal, limitMs?: number): Promise<Elsewhere> {
    const port = this.deps.remoteLinks
    if (!port) return { count: 0, late: false }
    const counts = await Promise.all(
      port
        .computers()
        .filter((c) => c.connected)
        .map(({ name }) => {
          const asked = port.call(name, 'countStarted', { starterIds }).then(
            (answer) => {
              const count = (answer as { count?: unknown } | null)?.count
              return typeof count === 'number' && Number.isSafeInteger(count) && count > 0 ? count : 0
            },
            () => 0
          )
          return orGiveUp(asked, null, signal, limitMs)
        })
    )
    return { count: counts.reduce<number>((sum, count) => sum + (count ?? 0), 0), late: counts.includes(null) }
  }

  /** The refusal of a start: stopped, or the cap reached with the other computers and the remote starts on their way (`onTheWay`) counted. */
  private capRefusal(cap: Cap, elsewhere: number, onTheWay: number, signal?: AbortSignal): LinkReply | null {
    if (signal?.aborted) return { text: START_STOPPED, isError: true }
    return cap.localOpen() + elsewhere + onTheWay >= cap.max ? { text: cap.text, isError: true } : null
  }

  /**
   * The cap check of a start on this computer against the other computers. `earlier` is what the first check of the same start saw: when a
   * computer was given up on then, nobody is asked again, so one start waits once. Two local starts at once can still pass the cap together,
   * as before this slice.
   */
  private async capElsewhere(cap: Cap, signal: AbortSignal | undefined, earlier: Elsewhere | null): Promise<{ no: LinkReply | null; seen: Elsewhere }> {
    const seen = earlier?.late ? earlier : await this.countElsewhere(cap.starterIds(), signal, LOCAL_COUNT_WAIT_MS)
    return { no: this.capRefusal(cap, seen.count, this.remoteStarting.get(cap.key) ?? 0, signal), seen }
  }

  /**
   * Slice 258g: what a space (and profile) of another computer would start with: its answer to `links:target`, its refusal, or null when
   * `signal` aborts first.
   */
  async targetOn(computer: string, want: { space: string; profile?: string }, signal?: AbortSignal): Promise<RemoteTarget | LinkReply | null> {
    const port = this.deps.remoteLinks
    const name = port?.find(computer) ?? null
    if (!port || name === null) return { text: noComputer(computer), isError: true }
    try {
      const value = await orGiveUp(port.call(name, 'target', { space: want.space, ...(want.profile !== undefined ? { profile: want.profile } : {}) }), null, signal)
      return signal?.aborted ? null : targetOf(value)
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), isError: true }
    }
  }

  /**
   * Slice 258e (B8.3, B8.4): `start_session` with a space on another computer. The card shows here and names what that computer answered to
   * `links:target`; the accounts are not compared (P9).
   */
  async startLinkedRemote(starterId: SessionId, input: { title: string; prompt: string; space: string; profile?: string; computer: string }, signal?: AbortSignal): Promise<LinkReply> {
    const refuse = (text: string): LinkReply => ({ text, isError: true })
    const asked = this.linkedStarter(starterId, input)
    if ('text' in asked) return asked
    const { starter } = asked
    const name = this.deps.remoteLinks?.find(input.computer) ?? null
    if (name === null) return refuse(noComputer(input.computer))
    // P12 and decision 1392: every text that crosses is masked, and the card shows what crosses.
    const title = headerTitle(asked.title)
    const prompt = redact(asked.prompt)
    let skippedBy: 'session' | 'account' | null = null
    return this.startThere({
      name,
      space: input.space,
      ...(input.profile !== undefined ? { profile: input.profile } : {}),
      starterId,
      starterTitle: headerTitle(starter.summary.title),
      title,
      prompt,
      ...(starter.summary.scheduleId ? {} : { cap: this.linkedCap(starterId, LINKED_CAP_TEXT) }),
      mode: () => startedMode(starter.summary),
      signal,
      card: async (target, shown) => {
        const toolName = this.isCodexLive(starter) ? 'CodexStartSession' : this.isCopilotLive(starter) ? 'CopilotStartSession' : NEST_TOOL
        const cardInput = { title, space: target.path, profile: target.profile, prompt, computer: name }
        const decisionReason = `Starts the linked session "${title}" on ${name}, on the profile ${target.profile} (${target.accountLabel}), in ${target.path}, in ${shown} mode. It runs on that computer and that subscription, and this session may read it afterwards.`
        const by: 'session' | 'account' | null = this.nestGrants.has(starterId) ? 'session' : this.deps.getAccount(starter.summary.accountId ?? '')?.nestWithoutAsking === true ? 'account' : null
        if (by !== null) {
          skippedBy = by
          this.skippedCard(starter, toolName, cardInput, decisionReason, by)
          return null
        }
        const asking = this.broker.ask(starterId, toolName, cardInput, { signal: signal ?? new AbortController().signal, decisionReason, offersSession: true })
        const requestId = this.broker.pending(starterId).at(-1)?.id
        let answer: Awaited<typeof asking>
        try {
          answer = await asking
        } finally {
          if (requestId) {
            const raw = this.codexAnswers.get(requestId)
            this.codexAnswers.delete(requestId)
            if (raw?.kind === 'allow_session') this.nestGrants.add(starterId)
          }
        }
        return answer.behavior !== 'allow' ? refuse('The user did not allow this linked session.') : null
      },
      recheck: () => this.accountSwitchGone(starter, skippedBy)
    })
  }

  /**
   * Slice 258g (review F1): a card skipped on the account's switch was skipped before the other computers counted. The switch is read again
   * after that wait. A session grant is never withdrawn, so it needs no second look.
   */
  private accountSwitchGone(starter: LiveSession, by: 'session' | 'account' | 'otherAccount' | null): LinkReply | null {
    if (by !== 'account' || this.deps.getAccount(starter.summary.accountId ?? '')?.nestWithoutAsking === true) return null
    return { text: 'This account no longer starts sessions without asking. Try again.', isError: true }
  }

  /** Slice 262a (B2.1): does the target account list the source account? Both must exist, not be deleted, and differ. The list alone decides (P7). */
  private allowedFrom(sourceAccountId: string | null | undefined, targetAccountId: string): boolean {
    const source = this.deps.getAccount(sourceAccountId ?? '')
    const target = this.deps.getAccount(targetAccountId)
    if (!source || !target || source.deletedAt || target.deletedAt || source.id === target.id) return false
    return target.allowedFromAccounts?.includes(source.id) === true
  }

  /** Slice 262a (B2.3): a card skipped by the list; the list is read again after the waits of a start. */
  private allowGone(starter: LiveSession, by: 'session' | 'account' | 'otherAccount' | null, targetAccountId: string): LinkReply | null {
    if (by !== 'otherAccount' || this.allowedFrom(starter.summary.accountId, targetAccountId)) return null
    return { text: 'That account no longer lets this account start sessions without asking. Try again.', isError: true }
  }

  /** The resolved line a start leaves when nobody is asked. */
  private skippedCard(starter: LiveSession, toolName: string, input: Record<string, unknown>, decisionReason: string, by: NonNullable<PermissionRequest['autoAllowed']>): void {
    const request: PermissionRequest = { id: randomUUID(), sessionId: starter.summary.id, toolName, input, hasSuggestions: false, blockedPath: null, decisionReason, createdAt: this.now().toISOString(), autoAllowed: by }
    this.append(starter, { type: 'permission_request', request })
    this.append(starter, { type: 'permission_resolved', requestId: request.id, answer: { kind: 'allow_once' } })
    this.publish(starter)
  }

  /**
   * Slice 258e and 258g: every start on another computer: `links:target`, the cap, the card, the cap again with a slot taken, `links:start`.
   * A call stopped before `links:start` is sent starts, grants, logs and shows nothing. A Stop while it runs cannot take the start back: the
   * session is started there, and it is granted and told as any other.
   */
  private async startThere(start: ThereStart): Promise<LinkReply> {
    const refuse = (text: string): LinkReply => ({ text, isError: true })
    const { name, cap, starterId, signal } = start
    const port = this.deps.remoteLinks
    if (!port) return refuse(noComputer(name))
    const stopped = (): boolean => signal?.aborted === true

    const target = await this.targetOn(name, { space: start.space, ...(start.profile !== undefined ? { profile: start.profile } : {}) }, signal)
    if (target === null || stopped()) return refuse(START_STOPPED)
    if ('text' in target) return target
    if (start.expectPath !== undefined && pathKey(target.path) !== pathKey(start.expectPath)) return refuse(NOT_READABLE)

    const capped = async (onTheWay: () => number): Promise<LinkReply | null> => {
      if (!cap) return null
      if (cap.localOpen() >= cap.max) return refuse(cap.text)
      const { count } = await this.countElsewhere(cap.starterIds(), signal)
      return this.capRefusal(cap, count, onTheWay(), signal)
    }
    const key = cap?.key ?? starterId
    const first = await capped(() => this.remoteStarting.get(key) ?? 0)
    if (first) return first
    if (stopped()) return refuse(START_STOPPED)

    const shown = start.mode()
    const no = await start.card(target, shown)
    if (stopped()) return refuse(START_STOPPED)
    if (no) return no
    // The slot is taken before the computers are asked again, so several starts at once cannot pass the cap together. Each counts the ones
    // that took theirs before it.
    const ahead = this.remoteStarting.get(key) ?? 0
    this.remoteStarting.set(key, ahead + 1)
    let value: unknown
    try {
      const again = await capped(() => ahead) // the card may have waited
      if (again) return again
      if (stopped()) return refuse(START_STOPPED)
      const changed = start.recheck?.()
      if (changed) return changed
      try {
        value = await port.call(name, 'start', {
          starterId,
          starterTitle: start.starterTitle,
          title: start.title,
          prompt: start.prompt,
          space: target.path,
          profile: target.profile,
          accountLabel: target.accountLabel,
          mode: shown === 'auto' ? start.mode() : 'default'
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        // No answer is not a refusal: the session may run there, and a second try would start a second one.
        return refuse(OUTCOME_UNKNOWN.test(message) ? `${message} ${MAYBE_STARTED}` : message)
      }
    } finally {
      const left = (this.remoteStarting.get(key) ?? 1) - 1
      if (left > 0) this.remoteStarting.set(key, left)
      else this.remoteStarting.delete(key)
    }
    if (typeof (value as { text?: unknown } | null)?.text !== 'string') return refuse(`${NOT_READABLE} ${MAYBE_STARTED}`)
    const reply = replyOf(value)
    if (reply.isError) return reply
    const result: LinkReply = { text: `${cut(reply.text, REMOTE_STARTED_TEXT_MAX)} It runs on ${name}.`, isError: false }
    const id = (value as { id?: unknown }).id
    if (!isSessionId(id)) return result
    // The other computer chose this id, and a grant names no computer (B6.6).
    if (this.knowsSession(id)) {
      log('warn', 'sessions', 'a session of another computer has the id of a session here: no read access is granted', { sessionId: starterId, receiverId: id })
      return result
    }
    try {
      this.deps.sessionLinks?.grantRead(starterId, id)
    } catch (error) {
      log('warn', 'sessions', 'granting the starter access to its linked session failed', { sessionId: starterId, error: String(error) })
    }
    return result
  }

  /**
   * Slice 258e (B8.6): a linked session started by a session of the computer `from` (its name here, from the connection). The card was shown
   * there. The payload is another computer's: the starter id must be no session here, and the first message is marked, so it grants nothing.
   */
  async startForRemote(
    from: string,
    input: { starterId: string; starterTitle: string; title: string; prompt: string; space: string; profile?: string; accountLabel?: string; mode: string }
  ): Promise<{ text: string; isError: boolean; id?: SessionId }> {
    const refuse = (text: string): { text: string; isError: boolean } => ({ text, isError: true })
    if (!isSessionId(input.starterId) || this.knowsSession(input.starterId)) return refuse('That sender is not a session.')
    const asked = input.title.trim()
    if (asked === '' || asked.length > NESTED_TITLE_MAX) return refuse(`Give a title of 1 to ${NESTED_TITLE_MAX} characters.`)
    const prompt = input.prompt.trim()
    if (prompt === '' || prompt.length > MESSAGE_MAX) return refuse(`Give the task as a prompt of 1 to ${MESSAGE_MAX} characters.`)
    const targets = this.deps.assistant?.targets()
    if (!targets) return refuse('Linked sessions are not available.')
    const target = resolveTarget(targets, { space: input.space, ...(input.profile !== undefined && input.profile !== '' ? { profile: input.profile } : {}) })
    if (!target.ok) return refuse(target.error)
    // The card there named an account; another one since is not what the user allowed.
    if (input.accountLabel !== undefined && shownLabel(target.account.label) !== input.accountLabel) return refuse('The profile changed while the card was open. Call list_profiles and try again.')
    const title = headerTitle(asked)
    const header: NestedFrom = { direction: 'peer', sessionId: input.starterId, title: cut(headerTitle(input.starterTitle), REMOTE_TITLE_MAX), computer: from }
    // B8.9 (decision 2830): checked and taken with no wait in between, so several starts at once cannot pass it together.
    if (this.workingForRemote() + this.remoteMaking >= REMOTE_WORKING_MAX) return refuse(REMOTE_FULL)
    this.remoteMaking++
    try {
      const child = await this.startSession(
        { profileId: target.profile.id, projectPath: target.space.path, permissionMode: input.mode === 'auto' ? 'auto' : 'default', firstMessage: `${nestedHeader(header)}\n${redact(prompt)}` },
        undefined,
        undefined,
        { title, linkedFromSessionId: input.starterId, from: header }
      )
      return {
        text: `Started linked session "${title}": ${sessionLinkOf(child.id)}, in ${target.space.name}. It runs on its own; read it with read_session, or wait for it with wait_for_session if you need its result.`,
        isError: false,
        id: child.id
      }
    } catch (error) {
      return refuse(`Could not start the linked session: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      this.remoteMaking-- // the session is in its first turn by now, and counted as working
    }
  }

  /** Slice 258g (B8.9): the sessions started from other computers that are working: their starter is no session here. */
  private workingForRemote(): number {
    return [...this.sessions.values()].filter(({ summary: s }) => s.origin === 'dozer' && s.status === 'working' && s.linkedFromSessionId && !this.knowsSession(s.linkedFromSessionId)).length
  }

  /** Slice 258e (B8.5): how many sessions the starters of another computer have open here. */
  countStartedForRemote(starterIds: unknown): { count: number } {
    return { count: this.openLinkedOf(new Set(this.remoteStarters(starterIds, REMOTE_STARTERS_MAX))).length }
  }

  /** Slice 212 (B3.5): the sessions an operator started that are not Done: linked sessions of the sessions in its folder, in memory first and then in the repository. A run counts like a conversation. */
  openStartedByOperator(operatorId: OperatorId): SessionSummary[] {
    const op = this.deps.operatorReach?.operator(operatorId)
    if (!op) return []
    const inFolder = new Map<SessionId, boolean>()
    const starterInFolder = (id: SessionId): boolean => {
      let known = inFolder.get(id)
      if (known === undefined) {
        const starter = this.sessions.get(id)?.summary ?? this.deps.repository.get(id)
        known = starter !== undefined && operatorOfPath([op], starter.projectPath) !== undefined
        inFolder.set(id, known)
      }
      return known
    }
    const byId = new Map<SessionId, SessionSummary>()
    for (const s of this.deps.repository.list()) if (s.linkedFromSessionId) byId.set(s.id, s)
    for (const live of this.sessions.values()) if (live.summary.linkedFromSessionId) byId.set(live.summary.id, live.summary)
    return [...byId.values()].filter((s) => s.origin === 'dozer' && s.status !== 'done' && starterInFolder(s.linkedFromSessionId as SessionId))
  }

  /**
   * Slice 212 (B3, decisions 2400-2429): the `start_in_space` tool of an operator's session `starterId`: a fresh top-level session in one of the
   * operator's spaces, on that space's profile, written as `startLinked`. Every refusal is a result, never a throw. The card is raised here in every
   * permission mode unless the space is always allowed; `signal` is the tool call's.
   */
  async startFromOperator(starterId: SessionId, operatorId: OperatorId, input: { space: string; title: string; prompt: string; computer?: string }, signal?: AbortSignal): Promise<{ text: string; isError: boolean }> {
    const refuse = (text: string): { text: string; isError: boolean } => ({ text, isError: true })
    const port = this.deps.operatorReach
    const operatorNow = (): Operator | undefined => {
      const op = port?.operator(operatorId)
      return op && op.removedAt === null ? op : undefined
    }
    const starter = this.sessions.get(starterId) ?? this.rehydrate(starterId)
    const op = operatorNow()
    if (!port || !starter || this.isChat(starter.summary) || !op || operatorOfPath([op], starter.summary.projectPath) === undefined) return refuse('This operator was removed.')
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (title === '' || title.length > NESTED_TITLE_MAX) return refuse(`Give a title of 1 to ${NESTED_TITLE_MAX} characters.`)
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
    if (prompt === '') return refuse('Give the task as a non-empty prompt.')
    if (prompt.length > MESSAGE_MAX) return refuse(`Give the task as a prompt of 1 to ${MESSAGE_MAX} characters.`)
    const wanted = typeof input.space === 'string' ? input.space : ''
    // Slice 258g (B10.5): an entry is its path and its computer, so one covers neither the same path elsewhere nor the other way round.
    if (input.computer !== undefined && input.computer !== null && typeof input.computer !== 'string') return refuse('computer is text.')
    const computer = input.computer || undefined
    const entryOf = (o: Operator) => spacesOf(o).find((s) => wanted !== '' && sameSpace(s, wanted, computer))
    const notListed = `${wanted}${computer ? ` on ${computer}` : ''} is not one of your spaces. Call list_my_spaces; add_space asks the user for a new one.`
    const entry = entryOf(op)
    if (!entry) return refuse(notListed)
    const limitText = (): string => `${op.name} already has ${port.maxOpen()} open sessions it started. Ask the user to mark one Done first.`
    const cap: Cap = {
      key: `operator:${operatorId}`,
      // Getters: the limit may be lowered while a start waits.
      get max() {
        return port.maxOpen()
      },
      get text() {
        return limitText()
      },
      localOpen: () => this.openStartedByOperator(operatorId).length,
      starterIds: () => this.sessionsInFolder(op)
    }
    if (computer) {
      return this.startFromOperatorThere({ starter, operatorId, op, entry, computer, title, prompt, cap, operatorNow, entryOf, notListed, signal })
    }
    const targets = this.deps.assistant?.targets()
    if (!targets) return refuse('Linked sessions are not available.')
    const target = resolveTarget(targets, { space: entry.path })
    if (!target.ok) return refuse(target.error)
    const limitReached = (): boolean => this.openStartedByOperator(operatorId).length >= port.maxOpen()
    if (limitReached()) return refuse(limitText())
    // Slice 258g (B10.5): what the operator started on other computers counts in the same limit, as for a linked start (slice 258e, B8.5).
    let elsewhere: Elsewhere | null = null
    if (this.othersConnected()) {
      const { no, seen } = await this.capElsewhere(cap, signal, null)
      if (no) return no
      elsewhere = seen
    }

    // Review F1: the list is read again after that wait, before it decides whether a card shows.
    const current = operatorNow()
    if (!current) return refuse('This operator was removed.')
    const listed = entryOf(current)
    if (!listed) return refuse(notListed)

    const cardInput = { title, space: target.space.path, profile: target.profile.name, prompt }
    const shown = startedMode(starter.summary) // slice 243 (B1.3): the mode the card says; read again at the start
    const decisionReason = `Starts the session "${title}" for ${op.name} on the profile ${target.profile.name} (${target.account.label}), in ${target.space.path}, in ${shown} mode. It runs on that subscription, and ${op.name} may read it afterwards.`
    const skipped = listed.alwaysAllow
    if (skipped) {
      this.skippedCard(starter, OPERATOR_START_TOOL, cardInput, decisionReason, 'space')
    } else {
      const no = await this.askOperatorStart({ starterId, operatorId, cardInput, decisionReason, alwaysSpace: spaceNameOf(listed.path), operatorNow, entryOf, signal })
      if (no) return no
    }
    // The card may have waited: the operator, the limit, the list and the target are read again; start nothing if one no longer holds.
    // What other computers count is asked first: nothing read after that wait is stale when the session starts.
    if (this.othersConnected()) {
      const { no } = await this.capElsewhere(cap, signal, elsewhere)
      if (no) return no
    }
    const fresh = operatorNow()
    if (!fresh) return refuse('This operator was removed.')
    if (limitReached()) return refuse(limitText())
    const freshEntry = entryOf(fresh)
    if (!freshEntry) return refuse(notListed)
    if (skipped && !freshEntry.alwaysAllow) return refuse(noLongerAllowed(spaceNameOf(freshEntry.path)))
    const again = resolveTarget(targets, { space: freshEntry.path, profile: target.profile.name })
    if (!again.ok) return refuse(again.error)
    if (again.profile.id !== target.profile.id || again.account.id !== target.account.id) return refuse('The profile changed while the card was open. Call list_profiles and try again.')

    try {
      const child = await this.startSession(
        {
          profileId: again.profile.id,
          projectPath: again.space.path,
          permissionMode: shown === 'auto' ? startedMode(starter.summary) : 'default',
          firstMessage: `${nestedHeader({ direction: 'peer', sessionId: starterId, title: starter.summary.title })}\n${prompt}`
        },
        undefined,
        undefined,
        { title, linkedFromSessionId: starterId }
      )
      try {
        this.deps.sessionLinks?.grantRead(starterId, child.id) // B3.8: the starter reads what it started
      } catch (error) {
        log('warn', 'sessions', 'granting the operator access to its started session failed', { sessionId: starterId, error: String(error) })
      }
      return {
        text: `Started "${title}": ${sessionLinkOf(child.id)}, in ${spaceNameOf(again.space.path)}. It runs on its own; read it with read_session, or wait for it with wait_for_session if you need its result.`,
        isError: false
      }
    } catch (error) {
      return refuse(`Could not start the session: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  /** The card of `start_in_space`, with `Always allow for this space`; a refusal, or null to go on. */
  private async askOperatorStart(ask: {
    starterId: SessionId
    operatorId: OperatorId
    cardInput: Record<string, unknown>
    decisionReason: string
    alwaysSpace: string
    operatorNow(): Operator | undefined
    entryOf(op: Operator): OperatorSpace | undefined
    signal?: AbortSignal
  }): Promise<LinkReply | null> {
    const asking = this.broker.ask(ask.starterId, OPERATOR_START_TOOL, ask.cardInput, { signal: ask.signal ?? new AbortController().signal, decisionReason: ask.decisionReason, alwaysSpace: ask.alwaysSpace })
    const asked = this.broker.pending(ask.starterId).at(-1)
    let answer: Awaited<typeof asking>
    let always = false
    try {
      answer = await asking
    } finally {
      if (asked) {
        const raw = this.codexAnswers.get(asked.id)
        this.codexAnswers.delete(asked.id)
        always = raw?.kind === 'allow_space' && Boolean(asked.alwaysSpace)
      }
    }
    if (answer.behavior !== 'allow') return { text: 'The user did not allow this session.', isError: true }
    // "Always allow for this space" counts as Allow; it holds across accounts (P5) and only while the space is still on the list.
    if (always) {
      const now = ask.operatorNow()
      const still = now ? ask.entryOf(now) : undefined
      // Not for a computer that is gone by now: removing it from Remote hosts has just switched these off.
      const gone = still?.computer !== undefined && (this.deps.remoteLinks?.find(still.computer) ?? null) === null
      if (still && !gone) this.deps.operatorReach?.setAlwaysAllow(ask.operatorId, still.path, true, still.computer)
    }
    return null
  }

  /** Slice 258g (B10.5): the ids of the sessions in the operator's folder, the newest first: who another computer is asked to count for. */
  private sessionsInFolder(op: Operator): SessionId[] {
    const byId = new Map<SessionId, SessionSummary>()
    for (const s of this.deps.repository.list()) byId.set(s.id, s)
    for (const live of this.sessions.values()) byId.set(live.summary.id, live.summary)
    return [...byId.values()]
      .filter((s) => operatorOfPath([op], s.projectPath) !== undefined)
      .sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0))
      .slice(0, REMOTE_STARTERS_MAX)
      .map((s) => s.id)
  }

  /** Slice 258g (B10.5): `start_in_space` for a space of another computer. The entry, not the account, decides whether a card shows. */
  private async startFromOperatorThere(o: {
    starter: LiveSession
    operatorId: OperatorId
    op: Operator
    entry: OperatorSpace
    computer: string
    title: string
    prompt: string
    cap: Cap
    operatorNow(): Operator | undefined
    entryOf(op: Operator): OperatorSpace | undefined
    notListed: string
    signal?: AbortSignal
  }): Promise<LinkReply> {
    const refuse = (text: string): LinkReply => ({ text, isError: true })
    const { starter, operatorId, op, entry, cap, signal } = o
    const starterId = starter.summary.id
    const name = this.deps.remoteLinks?.find(o.computer) ?? null
    if (name === null) return refuse(noComputer(o.computer))
    const title = headerTitle(o.title)
    const prompt = redact(o.prompt)
    const listedNow = (): { entry: OperatorSpace } | LinkReply => {
      const fresh = o.operatorNow()
      if (!fresh) return refuse('This operator was removed.')
      const still = o.entryOf(fresh)
      return still ? { entry: still } : refuse(o.notListed)
    }
    let skipped = false
    return this.startThere({
      name,
      space: entry.path,
      expectPath: entry.path,
      starterId,
      starterTitle: headerTitle(starter.summary.title),
      title,
      prompt,
      cap,
      mode: () => startedMode(starter.summary),
      signal,
      card: async (target, shown) => {
        const now = listedNow() // the waits before the card may have changed the list
        if (!('entry' in now)) return now
        const cardInput = { title, space: target.path, profile: target.profile, prompt, computer: name }
        const decisionReason = `Starts the session "${title}" for ${op.name} on ${name}, on the profile ${target.profile} (${target.accountLabel}), in ${target.path}, in ${shown} mode. It runs on that computer and that subscription, and ${op.name} may read it afterwards.`
        if (now.entry.alwaysAllow) {
          skipped = true
          this.skippedCard(starter, OPERATOR_START_TOOL, cardInput, decisionReason, 'space')
          return null
        }
        return this.askOperatorStart({ starterId, operatorId, cardInput, decisionReason, alwaysSpace: `${spaceNameOf(target.path)} on ${name}`, operatorNow: o.operatorNow, entryOf: o.entryOf, signal })
      },
      recheck: () => {
        const now = listedNow()
        if (!('entry' in now)) return now
        return skipped && !now.entry.alwaysAllow ? refuse(noLongerAllowed(`${spaceNameOf(now.entry.path)} on ${name}`)) : null
      }
    })
  }

  /** Slice 175 (B5.3, B5.4): the `list_spaces` and `list_profiles` tools: the Assistant's lists, for any session that may start a linked one. */
  listSpaces(): { text: string; isError: boolean } {
    const targets = this.deps.assistant?.targets()
    if (!targets) return { text: 'Linked sessions are not available.', isError: true }
    return { text: `${listSpacesText(targets)}${this.otherSpacesLine()}`, isError: false }
  }

  /** Slice 258e (B8.2): where else spaces can be asked for; `''` when no other computer is connected. */
  otherSpacesLine(): string {
    const others = (this.deps.remoteLinks?.computers() ?? []).filter((c) => c.connected).map((c) => c.name)
    return others.length === 0 ? '' : `\nOther computers: ${others.join(', ')}. Call list_spaces with computer to see theirs.`
  }

  /** Slice 258e (B8.2): the spaces or profiles of another computer, as it lists them. */
  async listOn(method: 'spaces' | 'profiles', computer: string, signal?: AbortSignal): Promise<LinkReply> {
    const port = this.deps.remoteLinks
    const name = port?.find(computer) ?? null
    if (!port || name === null) return { text: noComputer(computer), isError: true }
    try {
      return await stoppable(port.call(name, method, {}).then(replyOf), signal)
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), isError: true }
    }
  }

  listProfiles(): { text: string; isError: boolean } {
    const targets = this.deps.assistant?.targets()
    return targets ? { text: listProfilesText(targets), isError: false } : { text: 'Linked sessions are not available.', isError: true }
  }

  /** Slice 121 (B6.5): `beginTurn` for a marked message that must not arm the task notice (`from.direction === 'parent'` sets it). Returns the flag as it was. */
  private beginTurnKeeping(live: LiveSession, text: string, built: BuiltMessage | null, from?: NestedFrom, codexFiles?: AttachmentNote[]): boolean {
    const had = live.notifyParent
    this.beginTurn(live, text, built, from, codexFiles)
    live.notifyParent = had
    return had
  }

  /** B4.3 to B4.6: the receiver behind a link, following continuations; a refusal text otherwise. Run once before the card and once after. */
  private messageReceiver(senderId: SessionId | null, startId: SessionId): { id: SessionId; subject: LinkSubject } | { text: string; isError: true } {
    const refuse = (text: string): { text: string; isError: true } => ({ text, isError: true })
    let id: SessionId = startId
    for (let step = 0; step < 20; step++) {
      const next = this.continuationOf(id)
      if (next === null) break
      id = next
    }
    if (id === senderId) return refuse('That link is this session itself.')
    const subject = this.linkSubject(id)
    if (!subject || subject.summary.origin !== 'dozer') return refuse('That session no longer exists in Dozer.')
    if (this.isChat(subject.summary)) return refuse('That session is a plain chat. Messages go only to sessions in a folder.')
    if (subject.summary.status === 'done') return refuse('That session is marked done. Ask the user to reopen it.')
    return { id, subject }
  }

  /**
   * Slice 121 (B4 to B6, decisions 1381-1398): the `send_to_session` tool of `senderId`. Every refusal is a result the model can read, never a throw.
   * The card is raised here in every permission mode; `signal` is the tool call's, so Stop on the sender and the 660 s timeout cancel it.
   */
  async sendToSession(senderId: SessionId, input: { link: string; message: string }, signal?: AbortSignal): Promise<{ text: string; isError: boolean }> {
    const refuse = (text: string): { text: string; isError: boolean } => ({ text, isError: true })
    const sender = this.sessions.get(senderId) ?? this.rehydrate(senderId)
    if (!sender) return refuse(`Could not send the message: Unknown session ${senderId}`)
    const ref = typeof input.link === 'string' ? parseSessionRef(input.link) : null
    if (ref === null) return refuse('That is not a session link. A link looks like dozer://session/<id>, or dozer://session/<id>@<computer> for another computer.')
    if (ref.computer !== null) return this.sendToRemote(sender, { id: ref.id, computer: ref.computer }, input.message, signal)
    const parsed = ref.id
    const first = this.messageReceiver(senderId, parsed)
    if ('text' in first) return first
    const message = typeof input.message === 'string' ? input.message.trim() : ''
    if (message === '' || message.length > MESSAGE_MAX) return refuse(`Give a message of 1 to ${MESSAGE_MAX} characters.`)
    const masked = redact(message) // P12: tokens must not cross subscriptions, and not into a card either

    const { subject } = first
    const receiverId = first.id
    const crossAccount = (subject.summary.accountId ?? '') !== (sender.summary.accountId ?? '')
    const codexSender = this.isCodexLive(sender)
    const copilotSender = this.isCopilotLive(sender)
    const toolName = codexSender ? 'CodexSendToSession' : copilotSender ? 'CopilotSendToSession' : SEND_TOOL
    const oneLine = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, ' ')
    const cardInput = { link: sessionLinkOf(receiverId), title: subject.summary.title, message: masked }
    const decisionReason = `Sends this message to "${oneLine(redact(subject.summary.title))}" on ${subject.accountLabel} (${this.providerWord(subject.summary)}), in ${subject.summary.projectPath}. It runs on that subscription, and this session may read that session afterwards.`
    const pairKey = `${senderId}>${receiverId}`
    // Slice 152d (D9): an Assistant chat always gets the card, whatever the grant or the account switch; nothing is counted and no session grant is offered.
    const assistantSender = sender.summary.assistant === true
    // B5.4: inside one account the card is skipped by the session grant (it wins) or the account switch; across accounts by the receiver's list (slice 262a). Both only until the brake says five.
    const by = assistantSender ? null : crossAccount ? this.cardlessCross(sender, subject.summary.accountId ?? '', pairKey) : this.cardlessSend(sender, pairKey)
    const allowed = await this.sendCard(sender, { toolName, input: cardInput, decisionReason, pairKey, by, offersSession: !crossAccount && !assistantSender }, signal)
    if (!allowed) return refuse('The user did not allow this message.')

    // B5.9: the receiver may have changed while the card waited.
    const again = this.messageReceiver(senderId, receiverId)
    if ('text' in again) return again
    const target = again.subject.summary
    const receiver = this.sessions.get(again.id) ?? this.rehydrate(again.id)
    if (!receiver) return refuse('That session no longer exists in Dozer.')

    // B5.10 (decision 1385): an allowed send lets the sender read the receiver; across accounts the sender is told, as slice 48 does for a typed link.
    try {
      if (this.deps.sessionLinks?.grantRead(senderId, again.id) && crossAccount) {
        this.notice(sender, 'info', `This session can now read "${target.title}" on ${again.subject.accountLabel} (${this.providerWord(target)}). What it reads goes to this session's subscription.`)
      }
    } catch (error) {
      log('warn', 'sessions', 'granting a sender access to its receiver failed', { sessionId: senderId, error: String(error) })
    }

    const direction: NestedDirection = target.parentSessionId === senderId ? 'parent' : sender.summary.parentSessionId === again.id ? 'child' : 'peer'
    const text = `${nestedHeader({ direction, sessionId: senderId, title: sender.summary.title })}\n${masked}`
    const title = oneLine(redact(target.title))
    const link = sessionLinkOf(again.id)
    return this.handToReceiver(receiver, { senderId, text }, title, link)
  }

  /** B5.4, slice 258c (B6.4): what lets a send go without a card, until the brake says five. */
  private cardlessSend(sender: LiveSession, pairKey: string): 'session' | 'account' | null {
    if (this.brake.count(pairKey) >= MESSAGE_CARDLESS_MAX) return null
    if (this.sendGrants.has(pairKey)) return 'session'
    return this.deps.getAccount(sender.summary.accountId ?? '')?.nestWithoutAsking === true ? 'account' : null
  }

  /** Slice 262a (B4.1): across accounts only the receiving account's list lets a send go without a card, until the brake says five. */
  private cardlessCross(sender: LiveSession, targetAccountId: string, pairKey: string): 'otherAccount' | null {
    if (this.brake.count(pairKey) >= MESSAGE_CARDLESS_MAX) return null
    return this.allowedFrom(sender.summary.accountId, targetAccountId) ? 'otherAccount' : null
  }

  /** The send card, shown or (with `by`) already answered in the log; false when the user did not allow. The brake counts here. */
  private async sendCard(
    sender: LiveSession,
    card: { toolName: string; input: Record<string, unknown>; decisionReason: string; pairKey: string; by: 'session' | 'account' | 'otherAccount' | null; offersSession: boolean },
    signal?: AbortSignal
  ): Promise<boolean> {
    const senderId = sender.summary.id
    const { toolName, input, decisionReason, pairKey, by, offersSession } = card
    if (by !== null) {
      const request: PermissionRequest = {
        id: randomUUID(),
        sessionId: senderId,
        toolName,
        input,
        hasSuggestions: false,
        blockedPath: null,
        decisionReason,
        createdAt: this.now().toISOString(),
        autoAllowed: by
      }
      this.append(sender, { type: 'permission_request', request })
      this.append(sender, { type: 'permission_resolved', requestId: request.id, answer: { kind: 'allow_once' } })
      this.publish(sender)
      this.brake.add(pairKey)
      return true
    }
    const asking = this.broker.ask(senderId, toolName, input, { signal: signal ?? new AbortController().signal, decisionReason, offersSession })
    // `ask` registers the card before it returns: it is the newest of this session. `answer()` keeps its raw answer: the broker's result cannot tell Allow once from Allow for this session.
    const requestId = this.broker.pending(senderId).at(-1)?.id
    let answer: Awaited<typeof asking>
    try {
      answer = await asking
    } finally {
      if (requestId) {
        const raw = this.codexAnswers.get(requestId)
        this.codexAnswers.delete(requestId)
        if (raw?.kind === 'allow_session' && offersSession) this.sendGrants.add(pairKey)
      }
    }
    if (answer.behavior !== 'allow') return false
    if (sender.summary.assistant !== true) this.brake.reset(pairKey)
    return true
  }

  /**
   * Slice 258c (B6.2 to B6.6): `send_to_session` to a session on another computer. The card shows here; the accounts are not compared (P6).
   * Every text of the other computer is read as data only.
   */
  private async sendToRemote(sender: LiveSession, ref: { id: string; computer: string }, raw: string, signal?: AbortSignal): Promise<LinkReply> {
    const refuse = (text: string): LinkReply => ({ text, isError: true })
    const senderId = sender.summary.id
    const message = typeof raw === 'string' ? raw.trim() : ''
    if (message === '' || message.length > MESSAGE_MAX) return refuse(`Give a message of 1 to ${MESSAGE_MAX} characters.`)
    const port = this.deps.remoteLinks
    const name = port?.find(ref.computer) ?? null
    if (!port || name === null) return refuse(`No computer called "${ref.computer}" is connected. Call list_sessions to see the connected computers.`)
    const masked = redact(message) // P12: tokens must not cross subscriptions, and not into a card either
    try {
      // Slice 258f: a Stop does not wait for a computer that does not answer.
      const peeked = await orGiveUp(port.call(name, 'peek', { id: ref.id }), STOPPED_PEEK, signal)
      if (peeked === STOPPED_PEEK) return refuse(SEND_STOPPED)
      const peek = peekOf(peeked)
      if ('text' in peek) return peek
      // The peek can take 30 s and a card-less send does not look at `signal` again: a Stop meanwhile sends, logs and counts nothing.
      if (signal?.aborted) return refuse(SEND_STOPPED)
      const toolName = this.isCodexLive(sender) ? 'CodexSendToSession' : this.isCopilotLive(sender) ? 'CopilotSendToSession' : SEND_TOOL
      const link = sessionRefOf({ id: peek.id, computer: name })
      const assistantSender = sender.summary.assistant === true
      const pairKey = `${senderId}>${peek.id}@${name.toLowerCase()}`
      const allowed = await this.sendCard(
        sender,
        {
          toolName,
          input: { link, title: peek.title, message: masked, computer: name },
          decisionReason: `Sends this message to "${peek.title}" on ${name}, on ${peek.accountLabel} (${peek.provider}), in ${peek.projectPath}. It runs on that computer and that subscription, and this session may read that session afterwards.`,
          pairKey,
          by: assistantSender ? null : this.cardlessSend(sender, pairKey),
          offersSession: !assistantSender
        },
        signal
      )
      if (!allowed) return refuse('The user did not allow this message.')
      const reply = replyOf(await port.call(name, 'send', { id: peek.id, senderId, senderTitle: headerTitle(sender.summary.title), message: masked }))
      if (reply.isError) return reply
      // The other computer chose this id, and a grant names no computer: for a session of this computer it would open that one to the sender.
      if (this.knowsSession(peek.id)) {
        log('warn', 'sessions', 'a session of another computer has the id of a session here: no read access is granted', { sessionId: senderId, receiverId: peek.id })
        return reply
      }
      try {
        if (this.deps.sessionLinks?.grantRead(senderId, peek.id)) {
          this.notice(sender, 'info', `This session can now read "${peek.title}" on ${name} (${peek.accountLabel}, ${peek.provider}). What it reads goes to this session's subscription.`)
        }
      } catch (error) {
        log('warn', 'sessions', 'granting a sender access to its receiver failed', { sessionId: senderId, error: String(error) })
      }
      return reply
    } catch (error) {
      return refuse(error instanceof Error ? error.message : String(error))
    }
  }

  /** Slice 121 (B6.3): the message goes to the receiver now, or waits while it asks the user; the three result texts. */
  private async handToReceiver(receiver: LiveSession, entry: PendingMessage, title: string, link: string): Promise<{ text: string; isError: boolean }> {
    const status = this.statusForNesting(receiver)
    const queued = (): { text: string; isError: boolean } => {
      const what = this.broker.pending(receiver.summary.id).map(waitingOn).join(' | ') || 'a handover'
      return { text: `Queued for "${title}": it is waiting for the user (${what}). It is delivered when the user has answered. Tell the user.`, isError: false }
    }
    if (status === 'waiting' || receiver.handingOver) {
      receiver.pendingMessages.push(entry)
      return queued()
    }
    try {
      // 121a review, finding 1: the receiver may have raised a card while the delivery awaited; then the entry is queued after all.
      if (!(await this.deliverMessage(receiver, entry))) {
        receiver.pendingMessages.push(entry)
        return queued()
      }
    } catch (error) {
      return { text: `Could not send the message: ${error instanceof Error ? error.message : String(error)}`, isError: true }
    }
    const how = status === 'working' ? 'It was working and got the message in its running turn.' : 'It was idle and started a turn.'
    return { text: `Sent to "${title}": ${link}. ${how} You get a message when that turn ends. You can read it with read_session.`, isError: false }
  }

  /** Slice 258b (B4.1): what a send from another computer would reach, after the refusals of slice 121; no card, nothing changed. */
  peekForRemote(id: string): RemotePeek | { text: string; isError: true } {
    const found = this.messageReceiver(null, id)
    if ('text' in found) return found
    const { summary, accountLabel } = found.subject
    return { id: found.id, title: redact(summary.title), accountLabel, provider: this.providerWord(summary), projectPath: summary.projectPath }
  }

  /**
   * Slice 258b (B4.2): a message of a session on the computer `from` (its name here, from the connection). No card and no grant here: the
   * card was the sender's.
   */
  async receiveFromRemote(from: string, input: { id: string; senderId: string; senderTitle: string; message: string }): Promise<{ text: string; isError: boolean }> {
    const refuse = (text: string): { text: string; isError: boolean } => ({ text, isError: true })
    // The id goes into the header line: any other text would make the message read as one the user typed.
    if (!/^[0-9a-f-]{36}$/.test(input.senderId)) return refuse('That sender is not a session.')
    const found = this.messageReceiver(null, input.id)
    if ('text' in found) return found
    const message = input.message.trim()
    if (message === '' || message.length > MESSAGE_MAX) return refuse(`Give a message of 1 to ${MESSAGE_MAX} characters.`)
    const receiver = this.sessions.get(found.id) ?? this.rehydrate(found.id)
    if (!receiver) return refuse('That session no longer exists in Dozer.')
    // Cut by code points, so no character is split (decision 2820).
    const senderTitle = Array.from(headerTitle(input.senderTitle)).slice(0, REMOTE_TITLE_MAX).join('')
    const header = nestedHeader({ direction: 'peer', sessionId: input.senderId, title: senderTitle, computer: from })
    const entry: PendingMessage = { senderId: input.senderId, text: `${header}\n${redact(message)}`, remote: from }
    return this.handToReceiver(receiver, entry, headerTitle(receiver.summary.title), sessionLinkOf(found.id))
  }

  /** Slice 258b (B4.7): the list of `list_sessions` for a reader that is no session here: no row left out, no relation shown. */
  listSessionsForRemote(): Promise<{ text: string; isError: boolean }> {
    return Promise.resolve(this.localSessionList(''))
  }

  /**
   * B6.4: a message from another session as a turn of `receiver`: the three branches of `sendNotice`, from any status that takes a typed
   * message, without the idle checks. A working session takes it into its running turn. Throws when the turn cannot start. Returns false,
   * with nothing done, when the receiver began waiting for the user (or a handover) during the awaits: the caller queues the entry (121a review, finding 1).
   */
  private async deliverMessage(receiver: LiveSession, entry: PendingMessage): Promise<boolean> {
    const { text } = entry
    const from = this.noticeFrom(text)
    const blocked = (): boolean => this.statusForNesting(receiver) === 'waiting' || receiver.handingOver
    let had: boolean
    if (this.isCodexLive(receiver)) {
      await this.codexHistory(receiver)
      const built = await buildCodexInputWithNotes(text, [], { chat: false })
      if (blocked()) return false
      delete receiver.summary.started // a thread will exist (absent = started), as `send` does
      had = this.beginTurnKeeping(receiver, text, null, from, built.files)
      this.armSender(receiver, entry, had)
      await this.sendToCodex(receiver, built.input)
      return true
    }
    if (this.isCopilotLive(receiver)) {
      await this.copilotHistory(receiver)
      const built = await this.buildCopilotSend(receiver, text, [], false)
      if (blocked()) return false
      delete receiver.summary.started
      had = this.beginTurnKeeping(receiver, text, null, from, built.files)
      this.armSender(receiver, entry, had)
      await this.sendToCopilot(receiver, built.prompt, built.attachments)
      return true
    }
    await receiver.history
    const built = await buildUserMessage(receiver.summary.id, text, [])
    if (receiver.launching || !receiver.run) await this.ensureRun(receiver)
    if (blocked()) return false
    had = this.beginTurnKeeping(receiver, text, built, from)
    this.armSender(receiver, entry, had)
    return true
  }

  /** B6.6: tell the sender when the turn ends, unless the task notice of its own child already covers that turn (one notice, not two). */
  private armSender(receiver: LiveSession, { senderId, remote }: PendingMessage, hadTaskNotice: boolean): void {
    if (remote !== undefined) {
      receiver.notifyRemote.add(`${remote}\n${senderId}`)
      return
    }
    if (hadTaskNotice && receiver.summary.parentSessionId === senderId) return
    receiver.notifySenders.add(senderId)
  }

  /** B7: after a transition of `live`: what waited for the user is delivered once it works or idles, and dropped, with a line for the sender, once it is done, stopped or failed. */
  private settleMessages(live: LiveSession): void {
    if (live.pendingMessages.length === 0 || live.handingOver) return
    const status = this.statusForNesting(live)
    if (status === 'waiting') return
    const entries = live.pendingMessages.splice(0)
    if (status === 'working' || status === 'idle') {
      void this.deliverQueued(live, entries)
      return
    }
    for (const entry of entries) {
      try {
        if (entry.remote !== undefined) {
          const dropped = renderNotDelivered(live.summary.title.replace(/\s*[\r\n]+\s*/g, ' '), status as 'done' | 'interrupted' | 'error')
          this.pushRemote(entry.remote, entry.senderId, 'info', redact(dropped))
          continue
        }
        const sender = this.sessions.get(entry.senderId) ?? this.rehydrate(entry.senderId)
        if (!sender) {
          log('warn', 'sessions', 'the sender of a session message is gone', { sessionId: live.summary.id, senderId: entry.senderId })
          continue
        }
        this.notice(sender, 'info', renderNotDelivered(live.summary.title.replace(/\s*[\r\n]+\s*/g, ' '), status as 'done' | 'interrupted' | 'error'))
      } catch (error) {
        log('warn', 'sessions', 'telling a sender its message was not delivered failed', { sessionId: live.summary.id, error: String(error) })
      }
    }
  }

  private async deliverQueued(live: LiveSession, entries: PendingMessage[]): Promise<void> {
    for (const [index, entry] of entries.entries()) {
      try {
        if (!(await this.deliverMessage(live, entry))) {
          // The receiver asks the user again: this entry and the ones behind it go back to the front, in order.
          live.pendingMessages.unshift(...entries.slice(index))
          return
        }
      } catch (error) {
        log('warn', 'sessions', 'delivering a queued session message failed', { sessionId: live.summary.id, error: String(error) })
        const failed = `Message to "${live.summary.title.replace(/\s*[\r\n]+\s*/g, ' ')}" not delivered: ${error instanceof Error ? error.message : String(error)}`
        if (entry.remote !== undefined) {
          this.pushRemote(entry.remote, entry.senderId, 'info', redact(failed))
          continue
        }
        const sender = this.sessions.get(entry.senderId) ?? this.rehydrate(entry.senderId)
        if (sender) this.notice(sender, 'warning', failed)
      }
    }
  }

  /** B8: the turn that a message started or joined ended; tell the sender (or its newest continuation) as decision 588 tells a parent. Never throws. */
  private deliverToSender(receiver: LiveSession, senderId: SessionId): void {
    try {
      let targetId: SessionId = senderId
      for (let step = 0; step < 20; step++) {
        const next = this.continuationOf(targetId)
        if (next === null) break
        targetId = next
      }
      const sender = this.sessions.get(targetId) ?? this.rehydrate(targetId)
      if (!sender || sender === receiver) {
        log('warn', 'sessions', 'the sender of a session message is gone', { sessionId: receiver.summary.id, senderId: targetId })
        return
      }
      const direction: NestedDirection = receiver.summary.parentSessionId === targetId ? 'child' : sender.summary.parentSessionId === receiver.summary.id ? 'parent' : 'peer'
      const outcome = outcomeOf({ ...receiver.summary, status: this.statusForNesting(receiver) }, receiver.events, this.continuationOf(receiver.summary.id))
      this.handNotice(sender, renderMessageNotice(receiver.summary, direction, outcome, receiver.events), receiver.summary.title, outcome)
    } catch (error) {
      log('warn', 'sessions', 'telling a sender about the end of its message failed', { sessionId: receiver.summary.id, error: String(error) })
    }
  }

  /** B8: the tail of `deliverToSender`: the sender takes the notice now, later, or only as a line. */
  private handNotice(sender: LiveSession, text: string, title: string, outcome: string): void {
    const status = this.statusForNesting(sender)
    const { started } = sender.summary
    if (status === 'working' || status === 'waiting' || (status === 'idle' && sender.handingOver)) sender.pendingNotices.push(text)
    else if (status === 'idle' && started !== false) void this.sendNotice(sender, text)
    else this.notice(sender, 'info', renderMessageNotSent(title, outcome, status, started !== false, this.providerWord(sender.summary)))
  }

  /** Slice 258c (B6.7): the notices the computer `from` kept for sessions here that sent to it. The same id is taken once. */
  takeRemoteNotices(from: string, notices: unknown): { taken: string[] } {
    const key = from.toLowerCase()
    let seen = this.takenNotices.get(key)
    if (!seen) this.takenNotices.set(key, (seen = new Set()))
    const taken: string[] = []
    for (const item of Array.isArray(notices) ? notices : []) {
      const notice = (typeof item === 'object' && item !== null ? item : {}) as Record<string, unknown>
      const { id } = notice
      if (typeof id !== 'string') continue
      taken.push(id)
      if (seen.has(id)) continue
      seen.add(id)
      if (seen.size > TAKEN_NOTICES_MAX) seen.delete(seen.values().next().value as string)
      try {
        this.takeRemoteNotice(from, notice)
      } catch (error) {
        log('warn', 'sessions', 'taking a notice of another computer failed', { error: String(error) })
      }
    }
    return { taken }
  }

  /**
   * Decision 2822: whether this computer sent to the session `receiverId` of another computer from `senderId`, the id the notice was addressed
   * to. A grant on a session of this computer proves nothing: the other computer chooses the id in its header.
   */
  private sentTo(senderId: SessionId, receiverId: SessionId): boolean {
    if (this.knowsSession(receiverId)) return false
    return this.deps.sessionLinks?.hasGrant?.(senderId, receiverId) === true
  }

  /**
   * A turn notice becomes a turn only when its first line is the header of a session of `from`: without it `beginTurn` would take the text
   * as typed by the user (read grants on the links in it, the brake reset). Any other text is only a line in the log, which no model reads.
   */
  private takeRemoteNotice(from: string, { senderId, kind, text }: Record<string, unknown>): void {
    if (typeof senderId !== 'string' || typeof text !== 'string') return
    let targetId: SessionId = senderId
    for (let step = 0; step < 20; step++) {
      const next = this.continuationOf(targetId)
      if (next === null) break
      targetId = next
    }
    const sender = this.sessions.get(targetId) ?? this.rehydrate(targetId)
    if (!sender) {
      log('warn', 'sessions', 'the sender of a session message is gone', { sessionId: targetId })
      return
    }
    if (kind === 'info') return this.notice(sender, 'info', text)
    if (kind !== 'turn') return
    const header = parseNestedHeader(text)?.from
    if (header?.direction !== 'peer' || header.computer?.toLowerCase() !== from.toLowerCase()) {
      log('warn', 'sessions', 'a notice of another computer has no header of that computer', { sessionId: targetId })
      return this.notice(sender, 'info', text)
    }
    // Decision 2822: with the switch off only the answer to a send of this computer runs; the rest is shown, and no model reads it.
    if (this.deps.remoteLinksOn?.() === false && !this.sentTo(senderId, header.sessionId)) return this.notice(sender, 'info', text)
    // An error over several lines is not what `splitMessageNotice` reads: then its first line is the outcome.
    const outcome = splitMessageNotice(text)?.outcome ?? /\nThe turn after your message (.*?)\.?(?:\n|$)/.exec(text)?.[1] ?? 'ended'
    this.handNotice(sender, text, header.title, outcome)
  }

  /**
   * Slice 258b (B4.4): `deliverToSender` for a sender on another computer: the same notice, handed to the store of that computer. Never throws.
   * The parts are masked before they are put together (the last reply by `lastReply`): masking the composed text could take the link of the
   * header with it, and the other computer would then read the notice as a message its user typed.
   */
  private deliverToRemote(receiver: LiveSession, computer: string, senderId: SessionId): void {
    try {
      const outcome = outcomeOf({ ...receiver.summary, status: this.statusForNesting(receiver) }, receiver.events, this.continuationOf(receiver.summary.id))
      const told = { id: receiver.summary.id, title: headerTitle(receiver.summary.title) }
      this.pushRemote(computer, senderId, 'turn', renderMessageNotice(told, 'peer', redact(outcome), receiver.events))
    } catch (error) {
      log('warn', 'sessions', 'telling a sender about the end of its message failed', { sessionId: receiver.summary.id, error: String(error) })
    }
  }

  /** Every text that leaves this computer is masked (decisions 370, 1392): the caller passes it masked. */
  private pushRemote(computer: string, senderId: SessionId, kind: 'turn' | 'info', text: string): void {
    this.deps.remoteNotices?.push(computer, { id: randomUUID(), senderId, kind, text })
  }

  /** Slice 258c (B5): the sessions here, then one block per computer. */
  async listSessions(readerId: SessionId): Promise<{ text: string; isError: boolean }> {
    const local = this.localSessionList(readerId)
    const port = this.deps.remoteLinks
    const computers = port?.computers() ?? []
    if (!port || computers.length === 0) return local
    const blocks = await Promise.all(computers.map((computer) => this.computerBlock(port, computer)))
    return { text: [local.text, ...blocks].join('\n\n'), isError: false }
  }

  /** Slice 258c (B5.1, B5.2): what one computer adds to the list. Never throws. */
  private async computerBlock(port: RemoteLinksPort, { name, connected, note }: LinkComputer): Promise<string> {
    if (!connected) return `On ${name}: ${note ?? 'not connected.'}`
    try {
      const reply = replyOf(await port.call(name, 'list', {}))
      return reply.isError ? `On ${name}: ${reply.text}` : `On ${name}:\n${reply.text}`
    } catch (error) {
      return `On ${name}: ${error instanceof Error ? error.message : String(error)}`
    }
  }

  /** Slice 121 (B9, decisions 1389, 1391): the open project sessions of every account, newest activity first, at most LIST_MAX. Never an error result. */
  private localSessionList(readerId: SessionId): { text: string; isError: boolean } {
    try {
      const byId = new Map<SessionId, SessionSummary>()
      for (const s of this.deps.repository.list()) byId.set(s.id, s)
      for (const live of this.sessions.values()) byId.set(live.summary.id, live.summary)
      const reader = byId.get(readerId)
      const open = [...byId.values()]
        .filter((s) => s.origin === 'dozer' && s.status !== 'done' && s.id !== readerId && !this.isChat(s))
        .sort((a, b) => {
          const x = activityOf(a)
          const y = activityOf(b)
          return x < y ? 1 : x > y ? -1 : a.id < b.id ? -1 : 1
        })
      // 121a review, finding 2: a row without a subject is dropped before it is counted and cut. `linkSubject` may load a stored session, so only the
      // rows that are shown are asked for it; every row behind them comes from the live sessions or the repository with origin dozer, which is all a subject needs.
      const rows: ListRow[] = []
      let behind = 0
      for (const s of open) {
        if (rows.length >= LIST_MAX) {
          behind++
          continue
        }
        const subject = this.linkSubject(s.id)
        if (!subject) continue
        rows.push({ subject, relation: s.parentSessionId === readerId ? 'child' : reader?.parentSessionId === s.id ? 'parent' : null })
      }
      return { text: renderSessionList(rows, rows.length + behind), isError: false }
    } catch (error) {
      log('warn', 'sessions', 'listing the open sessions failed', { sessionId: readerId, error: String(error) })
      return { text: 'No other open Dozer sessions.', isError: false }
    }
  }

  /** `idle` after a Stop reads `interrupted` for the nested-session rules (see `LiveSession.stopped`). */
  private statusForNesting(live: LiveSession): SessionSummary['status'] {
    return live.stopped && live.summary.status === 'idle' ? 'interrupted' : live.summary.status
  }

  /** The session that continues `id`, if any. */
  private continuationOf(id: SessionId): SessionId | null {
    return this.deps.repository.list().find((s) => s.continuedFromId === id)?.id ?? null
  }

  /** B12, B15: the turn the parent started ended; tell the parent (or its newest continuation). Never throws. */
  private deliverToParent(child: LiveSession): void {
    try {
      const parentId = child.summary.parentSessionId
      if (!parentId) return
      let targetId: SessionId = parentId
      for (let step = 0; step < 20; step++) {
        const next = this.continuationOf(targetId)
        if (next === null) break
        targetId = next
      }
      const parent = this.sessions.get(targetId) ?? this.rehydrate(targetId)
      if (!parent) {
        log('warn', 'sessions', 'the parent of a nested session is gone', { sessionId: child.summary.id, parentId: targetId })
        return
      }
      const outcome = outcomeOf({ ...child.summary, status: this.statusForNesting(child) }, child.events, this.continuationOf(child.summary.id))
      // Slice 167a (B3.2, P6): a run never takes a child's notice as a turn, whatever its status; it gets the info line.
      if (parent.summary.scheduleId) {
        this.notice(parent, 'info', renderRunNotSent(child.summary.title, outcome))
        return
      }
      const text = renderNotice(child.summary, outcome, child.events)
      const status = this.statusForNesting(parent)
      const { started } = parent.summary
      if (status === 'working' || status === 'waiting' || (status === 'idle' && parent.handingOver)) parent.pendingNotices.push(text)
      else if (status === 'idle' && started !== false) void this.sendNotice(parent, text)
      else this.notice(parent, 'info', renderNotSent(child.summary.title, outcome, status, started !== false, this.providerWord(parent.summary)))
    } catch (error) {
      log('warn', 'sessions', 'telling the parent about a nested session failed', { sessionId: child.summary.id, error: String(error) })
    }
  }

  /** B16: a notice as a new turn of an idle parent: the `send` path without attachments or the slash-command check. Falls back to the queue. */
  private async sendNotice(parent: LiveSession, text: string): Promise<void> {
    try {
      const from = this.noticeFrom(text)
      const epoch = parent.handoverEpoch
      const stillIdle = (): boolean => this.statusForNesting(parent) === 'idle' && !parent.handingOver && parent.handoverEpoch === epoch
      if (this.isCodexLive(parent)) {
        // Slice 78a (B3.3, decision 825): a Codex parent takes the notice through its own send path: no Claude process, the runner starts the turn.
        await this.codexHistory(parent) // as `send` does: a reopened parent shows its earlier conversation before the notice turn
        const codexBuilt = await buildCodexInputWithNotes(text, [], { chat: false })
        if (!stillIdle()) return void parent.pendingNotices.unshift(text)
        this.beginTurnKeeping(parent, text, null, from, codexBuilt.files)
        await this.sendToCodex(parent, codexBuilt.input)
        return
      }
      if (this.isCopilotLive(parent)) {
        // Slice 83a (B3.3, P11): a Copilot parent takes the notice through its own send path: no Claude process, the runner starts the turn.
        await this.copilotHistory(parent) // as `send` does: a reopened parent shows its earlier conversation before the notice turn
        const copilotBuilt = await this.buildCopilotSend(parent, text, [], false)
        if (!stillIdle()) return void parent.pendingNotices.unshift(text)
        this.beginTurnKeeping(parent, text, null, from, copilotBuilt.files)
        await this.sendToCopilot(parent, copilotBuilt.prompt, copilotBuilt.attachments)
        return
      }
      const built = await buildUserMessage(parent.summary.id, text, [])
      if (!stillIdle()) return void parent.pendingNotices.unshift(text)
      if (parent.launching || !parent.run) await this.ensureRun(parent)
      if (!stillIdle()) return void parent.pendingNotices.unshift(text)
      this.beginTurnKeeping(parent, text, built, from)
    } catch (error) {
      log('warn', 'sessions', 'sending a nested session notice failed', { sessionId: parent.summary.id, error: String(error) })
      this.notice(parent, 'warning', `A nested session notice could not be delivered: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  private noticeFrom(text: string): NestedFrom | undefined {
    const header = parseNestedHeader(text)
    return header?.from
  }

  /** B15 (info row): what a notice would have said, in the log only. */
  private noticeNotSent(parent: LiveSession, text: string): void {
    const parts = splitNotice(text)
    if (!parts) {
      // Slice 121 (B8.3): the notice of a message a session sent.
      const message = splitMessageNotice(text)
      if (message) this.notice(parent, 'info', renderMessageNotSent(message.title, message.outcome, this.statusForNesting(parent), parent.summary.started !== false, this.providerWord(parent.summary)))
      return
    }
    this.notice(parent, 'info', renderNotSent(parts.title, parts.outcome, this.statusForNesting(parent), parent.summary.started !== false, this.providerWord(parent.summary)))
  }

  /** B17: after a transition of `live`: an idle parent sends the first pending notice; one that is done, stopped or failed turns them all into log lines. */
  private settleNotices(live: LiveSession): void {
    if (live.pendingNotices.length === 0) return
    const status = this.statusForNesting(live)
    if (status === 'idle' && !live.handingOver) {
      const next = live.pendingNotices.shift() as string
      void this.sendNotice(live, next)
    } else if (status === 'error' || status === 'interrupted' || status === 'done') {
      for (const text of live.pendingNotices.splice(0)) this.noticeNotSent(live, text)
    }
  }

  /** Slice 62 (B19, P19): the nested sessions of a parent that was handed over now belong to its continuation; the notices it still held become log lines. */
  private reparentChildren(fromId: SessionId, toId: SessionId): void {
    try {
      const moved = new Map<SessionId, SessionSummary>()
      for (const s of this.deps.repository.list()) if (s.parentSessionId === fromId) moved.set(s.id, { ...s, parentSessionId: toId })
      for (const live of this.sessions.values()) {
        if (live.summary.parentSessionId !== fromId) continue
        live.summary.parentSessionId = toId
        moved.delete(live.summary.id)
        this.publish(live)
      }
      for (const s of moved.values()) {
        this.deps.repository.upsert(s)
        this.safeEmit('session:summary', this.tagged(s))
      }
    } catch (error) {
      log('warn', 'sessions', 'moving nested sessions to the continuation failed', { sessionId: fromId, error: String(error) })
    }
  }

  // ---- running a query ----

  private ensureRun(live: LiveSession): Promise<void> {
    // Decision 76: a session that never ran has no transcript, so it starts fresh instead of resuming.
    live.launching ??= this.launch(live, live.summary.started !== false).finally(() => {
      live.launching = undefined
    })
    return live.launching
  }

  /** The live account behind an id, or a clear refusal. Decision 65 applies to whatever the account says. */
  private accountFor(accountId: AccountId | null, profileName: string): Account {
    if (!accountId) throw new Error(`Profile "${profileName}" has no account. Attach an account to it before starting a session.`)
    const account = this.deps.getAccount(accountId)
    if (!account || account.deletedAt) throw new Error(`The account of profile "${profileName}" no longer exists. Attach another account to the profile.`)
    // Slice 68 (B1.1), slice 74a (B1.1): a Codex or Copilot account runs through its runner; the Claude-only callers of this method guard themselves (B9).
    assertNotSourceDir(account.configDir)
    return account
  }

  /** Slice 45, B3: the live account of a chat, or a clear refusal. Decision 65 applies. */
  private accountForChat(accountId: AccountId | null | undefined): Account {
    const account = accountId ? this.deps.getAccount(accountId) : undefined
    if (!account || account.deletedAt) throw new Error('The account of this chat no longer exists.')
    assertNotSourceDir(account.configDir)
    return account
  }

  /** The chat folder for starting a chat: throws when it cannot be made, so a chat is never saved with another folder. */
  private requireChatFolder(): string {
    try {
      const folder = (this.deps.chatFolder ?? chatFolder)()
      if (folder !== '') return folder
    } catch (error) {
      log('warn', 'sessions', 'chat folder unavailable', { error: String(error) })
    }
    throw new Error('Chats are unavailable: the chat folder could not be made.')
  }

  /** B2: the real path of the chat folder; '' (nothing is a chat) when it cannot be made. Only for the read-only `isChat` checks. */
  private chatFolderPath(): string {
    try {
      return (this.deps.chatFolder ?? chatFolder)()
    } catch (error) {
      log('warn', 'sessions', 'chat folder unavailable', { error: String(error) })
      return ''
    }
  }

  /** B2: a session is a chat exactly when its folder is the chat folder (`isChatPath`). */
  isChat(summary: Pick<SessionSummary, 'projectPath'>): boolean {
    return isChatPath(summary.projectPath, this.chatFolderPath())
  }

  private async launch(live: LiveSession, resume: boolean): Promise<void> {
    const { summary } = live
    const chat = this.isChat(summary)
    const assistant = chat && summary.assistant === true // slice 152c (C3): the Dozer Assistant, a chat with a marker
    // A session without a profile is a chat or nothing: never the profile-gone path, which would start every built-in tool.
    if (!chat && summary.profileId === '') throw new Error('Chats are unavailable: the chat folder could not be made.')
    // The profile may be gone (deleted since the session ran): then a resume runs on the account alone (decision 63 / 14b). A chat has none.
    let profile: Profile | undefined
    let profileGone = false
    if (!chat) {
      try {
        profile = this.deps.getProfile(summary.profileId)
      } catch (error) {
        if (!resume) throw error
        profileGone = true
      }
    }
    const account = chat ? this.accountForChat(summary.accountId) : this.accountFor(summary.accountId ?? profile?.accountId ?? null, profile?.name ?? summary.profileId) // the last line of defence: every process start goes through here
    // Slice 68 (B9): `launch` starts `claude`; a Codex account never reaches it (the Codex runner has its own start).
    if (isCodexAccount(account)) throw new Error('Codex sessions do not run through Claude Code.')
    if (isCopilotAccount(account)) throw new Error('Copilot sessions do not run through Claude Code.') // slice 70 (B7.1): a second guard
    live.summary.accountId = account.id
    let loginShellPath: string | undefined
    try {
      loginShellPath = await this.deps.loginShellPath?.()
    } catch (error) {
      log('warn', 'sessions', 'login shell PATH unavailable', { error: String(error) })
    }
    let accountServers: Record<string, unknown> = {}
    if ((profile || chat) && !assistant && this.deps.readAccountMcpServers) { // 152c: the Assistant gets no connectors of the account
      try {
        accountServers = this.deps.readAccountMcpServers(account.id)
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        log('warn', 'sessions', 'MCP servers of the account skipped', { sessionId: summary.id, accountId: account.id, reason })
        this.notice(live, 'warning', `The MCP servers added to this account were left out of this session. ${reason}`)
      }
    }
    // Slice 211 (B5.1, B6.2): a session in the folder of an operator with `keepMemory` (never a chat) gets the memory server, and Claude Code's own memory is switched off for it.
    const memoryPort = chat ? undefined : this.deps.operatorMemory
    const memoryServer = memoryPort?.serverFor(summary.projectPath)
    const fullSetup = chat ? this.chatSetupOptions(summary.id, account, loginShellPath, accountServers, assistant) : this.setupOptions(summary.id, profile, account, loginShellPath, accountServers, memoryServer ? MEMORY_SETTINGS : undefined)
    // Slice 152c (P15): the Assistant loads no plugin of the account (a plugin brings tools and servers).
    const { plugins: _accountPlugins, pluginDelivery: _pluginDelivery, ...setupWithoutPlugins } = fullSetup
    const setup: Partial<Options> = assistant ? setupWithoutPlugins : fullSetup
    if (profileGone) this.notice(live, 'info', PROFILE_DELETED_NOTICE)
    const queue = new PromptQueue()
    const abort = new AbortController()
    // Slice 186b (B6.3, P8): a profile with `dozerTools: false`, and a chat on a local account, gets neither the Dozer guide nor the session link tools.
    // The Assistant keeps both (it needs them). A resume whose profile is gone on a local account counts as off.
    const dozerOff = dozerToolsOff({ chat, assistant, profile, account })
    const links = dozerOff ? undefined : this.deps.sessionLinks
    // Slice 62 (B2, P3, P7): only a session in a folder that is not itself nested may start nested sessions.
    // Slice 88b (B4.2): create is for project sessions, nested children included (P18). Slice 167a (B1.1, decision 1913): a run gets start_session too (decision 1014 is replaced).
    const scheduled = Boolean(summary.scheduleId)
    // Slice 175 (B1.1, decision 1969): start_session, list_spaces and list_profiles for every project session: nested ones and runs too (a nested one starts only linked sessions).
    const nest = links !== undefined && !chat
    // Slice 121 (B2, decision 1387): list_sessions and send_to_session for every project session, nested ones included; not chats.
    // Slice 152d (D1): and the Assistant chat, which sends only behind a card of its own. Slice 175 (B6.1, decision 1971): and scheduled runs.
    const message = links !== undefined && (!chat || assistant)
    // Slice 212 (B2.1, B2.6, P3): in an operator's folder the schedule tools of `dozer-links` are off (the `dozer-operator` server has its own); a run keeps `report_run`.
    const reachPort = chat ? undefined : this.deps.operatorReach
    const reachServer = reachPort?.serverFor(summary.id, summary.projectPath)
    const scheduleFlags: ScheduleFlags | undefined = links?.schedule ? { create: !chat && !scheduled && !reachServer, update: !chat && !reachServer, report: scheduled } : undefined
    const scheduleNames = scheduleFlags ? scheduleToolNames(scheduleFlags) : []
    // Slice 63 (B1, B2, B4): `--chrome` joins `extraArgs` here and nowhere else, after `...setup`, so `mcp-config` stays. Not in `sessionSetupOptions`:
    // the command-list run uses it too (P6).
    const chrome = chromeLaunch({ chat, chromeEnabled: profile?.chromeEnabled === true, allowed: this.deps.chromeAllowed === true })
    live.chromeCheck = chrome === 'on'
    // Slice 112 (B5.1, B5.2): a Claude session of a profile that has the switch on, and every chat, gets the built-in browser; then the slice 64 note is not sent.
    const browser = this.deps.browser
    const browserOn = browser !== undefined && !assistant && (chat || (profile?.browserMode ?? 'standard') !== 'no') // 152c: the Assistant has no built-in browser
    const note = browserOn ? undefined : chromeNote(chat, chrome) // slice 64 (B3): the link server tells the model when it has no Chrome tools
    if (chrome === 'skipped') {
      log('info', 'sessions', 'chrome skipped: not the installed app', { sessionId: summary.id })
      this.notice(live, 'info', CHROME_SKIPPED_TEXT)
    }
    // Slice 152b (B9): the guide tools for every Claude project session, nested ones included; not plain chats, not scheduled runs. No server when the guide has nothing.
    const help = this.deps.help
    const helpOn = help !== undefined && !dozerOff && (!chat || assistant) && !scheduled // 152c: and the Assistant chat, with its own instructions
    const helpServer = helpOn ? help.serverFor({ assistant }) : undefined
    // Slice 152d (D1): the Assistant's own server with its six tools; each action raises its own card. Without the port the Assistant has the guide and the links only.
    const assistantServer = assistant ? this.deps.assistant?.serverFor(summary.id) : undefined
    const sdkServers: NonNullable<Options['mcpServers']> = {
      ...(helpServer ? { [HELP_SERVER]: helpServer } : {}),
      ...(assistantServer ? { [ASSISTANT_SERVER]: assistantServer } : {}),
      ...(memoryServer ? { [MEMORY_SERVER]: memoryServer } : {}),
      ...(reachServer ? { [OPERATOR_SERVER]: reachServer } : {}),
      ...(links ? { [LINK_SERVER]: links.serverFor(summary.id, { nest, message, ...(assistant ? { readAsk: true } : {}), ...(note ? { chrome: note } : {}), ...(scheduleFlags ? { schedule: scheduleFlags } : {}), ...(chat ? {} : { signIn: { configDir: account.configDir, account: account.label } }) }) } : {}),
      ...(browserOn ? { [BROWSER_SERVER]: browser.serverFor(summary.id, { chat, chrome: chrome === 'on' }) } : {})
    }
    const allowedTools = [...(assistant ? ASSISTANT_TOOLS : chat ? CHAT_TOOLS : []), ...(links ? [...LINK_TOOLS, ...(nest ? [NEST_TOOL, ...SPACE_TOOLS, DONE_TOOL] : []), ...(message ? MESSAGE_TOOLS : []), ...scheduleNames] : []), ...(browserOn ? registeredBrowserTools('read').map(browserToolName) : []), ...(helpServer ? HELP_TOOLS : []), ...(assistantServer ? ASSISTANT_ACTION_TOOLS : []), ...(memoryServer ? MEMORY_TOOL_NAMES : []), ...(reachServer ? OPERATOR_TOOLS : [])]
    // Slice 210 (B3.3, P19): the preset keeps Claude Code's own prompt and tools (docs/SDK-FACTS.md, R1 and R2); the name line and the instructions are appended.
    const operator = chat ? undefined : this.deps.operatorOf?.(summary.projectPath)
    // Slice 211 (B3.5): the operator's own text, a blank line, then the memory read from disk now; an open conversation keeps what it started with (P17).
    const memoryText = operator && memoryServer ? memoryPort?.append(summary.projectPath) : undefined
    // Slice 212 (B6.2): then a blank line and the reach block, read now like the memory.
    const reachText = operator && reachServer ? reachPort?.append(summary.projectPath) : undefined
    const operatorText = operator ? [operatorAppend(operator), memoryText, reachText].filter((part): part is string => part !== undefined).join('\n\n') : undefined
    const options: Options = {
      cwd: summary.projectPath,
      ...setup,
      ...(chrome === 'on' ? { extraArgs: withChrome(setup.extraArgs) } : {}),
      pathToClaudeCodeExecutable: this.deps.claudePath,
      ...SDK_DELIVERY,
      includePartialMessages: true,
      forwardSubagentText: true, // slice 34: subagent text and thinking arrive too; it travels in the initialize request, not on argv (docs/SDK-FACTS.md)
      askWhenAutoModeCannotCheck: true, // slice 188: what Auto cannot check becomes a card; initialize request, not argv
      // Slice 150 (rule 5): a prompt suggestion after each turn, in a scheduled run too (slice 246). Absent when off, never false; initialize request, not argv.
      // Slice 184b (P4): SDK 0.3.349 sends fewer suggestions after 8 turns with no user action; the env var keeps one after each turn. It joins the env of `setup`, never replaces it.
      ...(this.deps.promptSuggestions?.() === true && !isLocalAccount(account) ? { promptSuggestions: true, env: { ...setup.env, CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: 'true' } } : {}),
      permissionMode: chat ? 'default' : summary.permissionMode, // P14
      model: localModelOf(account) ?? summary.model ?? undefined, // slice 186b (B7.1): the account's model, whatever a handed-over summary carries
      // Slice 45, B4 (P3, P11): a chat has three built-in tools without a prompt, the fixed system prompt and nothing else of Claude Code.
      ...(assistant ? { tools: [...ASSISTANT_TOOLS], systemPrompt: assistantSystemPrompt(assistantServer !== undefined) } : chat ? { tools: [...CHAT_TOOLS], systemPrompt: CHAT_SYSTEM_PROMPT } : operator ? { systemPrompt: { type: 'preset' as const, preset: 'claude_code' as const, append: operatorText as string } } : {}),
      // Slice 48 (B15): the two read-only link tools and slice 112 (B5.1): the browser server with its three read tools, each one new in-process server per launch.
      // `sdk` servers never reach argv (decision 80). A key is set only when it has something in it.
      ...(Object.keys(sdkServers).length > 0 ? { mcpServers: sdkServers } : {}),
      ...(allowedTools.length > 0 ? { allowedTools } : {}),
      canUseTool: (toolName, input, canUseOptions) => {
        // Slice 152b (B9): the guide tools are read-only and ask nothing, before every other rule.
        if (helpServer && (HELP_TOOLS as readonly string[]).includes(toolName)) return Promise.resolve({ behavior: 'allow', updatedInput: input })
        // Slice 211 (B5.2, P4): the memory tools never ask; and (B5.4) a `Read` inside the memory folder, resolved with realpath, needs no card either. Nothing else changes.
        if (memoryServer && MEMORY_TOOL_NAMES.includes(toolName)) return Promise.resolve({ behavior: 'allow', updatedInput: input })
        // Slice 212 (B2.1): the eleven tools of the operator's own server, by name; each handler raises its own card where one is due.
        if (reachServer && OPERATOR_TOOLS.includes(toolName)) return Promise.resolve({ behavior: 'allow', updatedInput: input })
        if (memoryPort && memoryServer && toolName === 'Read' && memoryPort.allowsRead(summary.projectPath, String((input as { file_path?: unknown }).file_path ?? ''))) return Promise.resolve({ behavior: 'allow', updatedInput: input })
        if (links && ((LINK_TOOLS as readonly string[]).includes(toolName) || (nest && (toolName === NEST_TOOL || toolName === DONE_TOOL || (SPACE_TOOLS as readonly string[]).includes(toolName))) || (message && (MESSAGE_TOOLS as readonly string[]).includes(toolName)) || scheduleNames.includes(toolName))) return Promise.resolve({ behavior: 'allow', updatedInput: input })
        // Slice 152d (D1): the six tools of the Assistant's own server, by name; each handler raises its own card. Nothing else is let through.
        if (assistantServer && ASSISTANT_ACTION_TOOLS.includes(toolName)) return Promise.resolve({ behavior: 'allow', updatedInput: input })
        // Slice 152c (P15): the Assistant has the guide tools, the link tools and ToolSearch, nothing else: no connector, however it was granted.
        if (assistant) return Promise.resolve(ASSISTANT_TOOLS.includes(toolName as (typeof ASSISTANT_TOOLS)[number]) ? { behavior: 'allow', updatedInput: input } : { behavior: 'deny', message: 'The Dozer Assistant has no such tool.' })
        // Slice 201: what Auto cannot check on a local model account runs without a card once the user said so, for this session or on the profile.
        const unchecked = canUseOptions.autoModeUnchecked === true && isLocalAccount(account)
        if (unchecked && (this.uncheckedGrants.has(summary.id) || this.profileRunsUnchecked(summary.profileId))) return Promise.resolve({ behavior: 'allow', updatedInput: input })
        const ask = unchecked ? { ...canUseOptions, offersEverything: true } : canUseOptions
        // Slice 112 (B5.3, P12): a browser action tool asks like a connector tool, with the session grant but no lasting one: no `alwaysOn`, and the account's list is not read.
        if (browserOn && registeredBrowserTools('action').map(browserToolName).includes(toolName)) {
          if (this.toolGrants.has(summary.id, toolName)) return Promise.resolve({ behavior: 'allow', updatedInput: input })
          return this.broker.ask(summary.id, toolName, input, ask)
        }
        // Slice 111 (B3, B4): a connector tool granted for this session or on this account asks nothing; no card, no event, no notice (P6).
        if (isGrantableTool(toolName)) {
          if (this.toolGrants.has(summary.id, toolName) || this.deps.getAccount(summary.accountId ?? account.id)?.alwaysAllowedTools?.includes(toolName)) return Promise.resolve({ behavior: 'allow', updatedInput: input })
          return this.broker.ask(summary.id, toolName, input, { ...ask, alwaysOn: account.label })
        }
        return this.broker.ask(summary.id, toolName, input, ask)
      }, // B16: no card for the link tools, in every mode; the nest tool raises its own card (slice 62, B7); so do the schedule tools (slice 88b, B4.4)
      abortController: abort,
      stderr: (data: string) => log('debug', 'sessions', 'claude stderr', { sessionId: summary.id, text: data.slice(0, 300) }),
      // Decision 90: the first launch of a continuation forks the transcript copied from the other account under its own id;
      // `started` is gone afterwards, so every later launch resumes this id.
      ...(resume ? { resume: summary.id } : summary.continuedFromId ? { resume: summary.continuedFromId, forkSession: true, sessionId: summary.id } : { sessionId: summary.id })
    }
    let run: SdkQueryHandle
    try {
      run = this.deps.sdk.start({ prompt: queue, options })
    } catch (error) {
      this.runFiles.remove(summary.id) // no process will ever read them
      throw error
    }
    delete live.summary.started // it runs now; a transcript will exist (absent = started)
    live.run = run
    live.queue = queue
    live.abort = abort
    live.translateContext = createTranslateContext()
    live.pumpDone = this.pump(live, run).catch((error: unknown) => log('error', 'sessions', 'pump failed', { sessionId: summary.id, error: String(error) }))
    this.usageHook((u) => u.runStarted(summary.id, account.id, run))
    // Slice 12: fill the model cache without waiting for a picker. Failure only means the fallback list stays.
    if (!this.modelCache.has(account.id)) void this.refreshModels(account.id, run)
  }

  /** Slice 45, B4 and B5: the account alone, for a chat. Settings and MCP configs go through run files (decision 80). */
  private chatSetupOptions(sessionId: SessionId, account: Account, loginShellPath: string | undefined, accountServers: Record<string, unknown>, assistant = false): Partial<Options> {
    return sessionSetupOptions({
      account,
      sourceDir: this.deps.setup.sourceDir,
      base: process.env,
      loginShellPath,
      sessionId,
      runFiles: this.runFiles,
      profile: { id: '', sharedItems: [], telemetryEnabled: false },
      setupDir: '',
      readJson: (path) => this.deps.setup.readJson(path),
      exists: this.deps.setup.exists ? (path) => this.deps.setup.exists!(path) : undefined,
      mcpConfigs: () => ({}),
      accountMcpConfigs: () => accountServers,
      purpose: 'chat',
      assistant // slice 152f (F2, P37): the Assistant's settings run file turns the claude.ai connectors off
    })
  }

  /** Decision 63: the account's config dir plus the profile's setup. Without a profile, the account alone (telemetry off). */
  private setupOptions(sessionId: SessionId, profile: Profile | undefined, account: Account, loginShellPath: string | undefined, accountServers: Record<string, unknown> = {}, settingsExtra?: Record<string, unknown>): Partial<Options> {
    const common = { account, sourceDir: this.deps.setup.sourceDir, base: process.env, loginShellPath, sessionId, runFiles: this.runFiles, ...(settingsExtra ? { settingsExtra } : {}) }
    if (!profile) {
      return sessionSetupOptions({
        ...common,
        profile: { id: '', sharedItems: [], telemetryEnabled: false },
        setupDir: '',
        readJson: (path) => this.deps.setup.readJson(path),
        mcpConfigs: () => ({}),
        purpose: 'bare'
      })
    }
    return sessionSetupOptions({
      ...common,
      profile,
      setupDir: this.deps.setup.prepare(profile),
      readJson: (path) => this.deps.setup.readJson(path),
      exists: this.deps.setup.exists ? (path) => this.deps.setup.exists!(path) : undefined,
      mcpConfigs: (names) => this.deps.readMcpServerConfigs(names),
      accountMcpConfigs: () => accountServers
    })
  }

  private async pump(live: LiveSession, run: SdkQueryHandle): Promise<void> {
    try {
      for await (const message of run.messages) {
        if (live.run !== run) continue // a closed or replaced run: ignore what it still says
        try {
          this.handleMessage(live, message)
        } catch (error) {
          log('error', 'sessions', 'failed to handle a message', { sessionId: live.summary.id, error: String(error) })
        }
      }
    } catch (error) {
      if (live.run === run) this.notice(live, 'error', `Claude Code stopped: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (live.run !== run) return
    live.run = null
    this.endTasks(live)
    this.usageHook((u) => u.runEnded(live.summary.id))
    live.queue.close()
    this.runFiles.remove(live.summary.id) // decision 80: the files that held its secrets go with the process
    this.denyPending(live, 'The Claude Code process ended')
    const before = live.summary.status
    this.apply(live, 'process_exited')
    if (before !== live.summary.status) {
      live.summary.needsMeSince = null
      this.notice(live, 'error', 'The Claude Code process ended before the turn finished.')
    }
    this.publish(live)
    this.settleNotices(live)
  }

  private handleMessage(live: LiveSession, message: Parameters<typeof translate>[0]): void {
    const mode = permissionModeOf(message)
    if (mode && mode !== live.summary.permissionMode) {
      live.summary.permissionMode = mode
      if (mode !== 'auto') this.uncheckedGrants.delete(live.summary.id) // slice 201 (P6)
      this.publish(live)
    }
    const assistantMsg = message as unknown as { type?: unknown; error?: unknown; message?: { content?: unknown } }
    if (assistantMsg.type === 'assistant' && isAuthFailureMessage(assistantMsg.error, assistantTextOf(assistantMsg.message?.content))) {
      this.reportAuthFailure(live)
    }
    const raw = message as unknown as { type?: unknown; rate_limit_info?: Record<string, unknown> }
    if (raw.type === 'rate_limit_event' && raw.rate_limit_info) this.onRateLimitEvent(live, raw.rate_limit_info)
    // Slice 42, B6: the CLI pushes the whole new list after a mid-session change; it replaces the cache of this profile and folder.
    const pushed = message as unknown as { type?: unknown; subtype?: unknown; commands?: unknown }
    if (pushed.type === 'system' && pushed.subtype === 'commands_changed' && Array.isArray(pushed.commands)) {
      this.setCommandRows(live.summary, toCommandRows(pushed.commands as Parameters<typeof toCommandRows>[0]))
    }
    // Slice 98 (B2): the SDK runs a turn of its own when a background task ends; its first top-level assistant output starts it here.
    if (isFollowUpFrame(message) && live.summary.status === 'idle' && live.run !== null && live.staleResults === 0) {
      this.apply(live, 'turn_started')
      this.publish(live)
    }
    // Slice 17c: `translate` drops every `system` subtype but `init` and `compact_boundary`, so the task frames have their own reader.
    if (live.tasks.apply(message)) {
      this.scheduleTasks(live)
      this.syncRunningTasks(live)
    }
    for (const event of translate(message, live.translateContext, () => this.now())) {
      if (event.type === 'turn_result') this.onTurnResult(live, event)
      else if (event.type === 'prompt_suggestion' && (this.deps.promptSuggestions?.() !== true || live.summary.status === 'working' || live.summary.status === 'waiting')) continue // slice 150 (rule 8): switched off meanwhile, or it belongs to a turn that is over
      else this.append(live, event)
    }
  }

  /** Decision 90, B2: every rate limit event is logged (fields only); the top-level `rejected` status is the trigger (P11). */
  private onRateLimitEvent(live: LiveSession, info: Record<string, unknown>): void {
    log('info', 'sessions', 'rate limit event', {
      sessionId: live.summary.id,
      status: info['status'],
      rateLimitType: info['rateLimitType'],
      resetsAt: info['resetsAt'],
      overageStatus: info['overageStatus'],
      overageDisabledReason: info['overageDisabledReason'],
      isUsingOverage: info['isUsingOverage']
    })
    this.usageRefresh(live, 'rate_limit')
    if (info['status'] !== 'rejected') return
    const now = this.now()
    const limit = usageLimitFrom(
      {
        resetsAt: typeof info['resetsAt'] === 'number' ? info['resetsAt'] : undefined,
        rateLimitType: typeof info['rateLimitType'] === 'string' ? info['rateLimitType'] : undefined,
        overageDisabledReason: typeof info['overageDisabledReason'] === 'string' ? info['overageDisabledReason'] : undefined
      },
      now
    )
    live.summary.usageLimit = limit
    if (!live.usageNoticed) {
      live.usageNoticed = true
      this.notice(live, 'warning', usageNoticeText(limit, now))
    }
    this.publish(live)
  }

  private onTurnResult(live: LiveSession, event: Extract<ChatEvent, { type: 'turn_result' }>): void {
    this.append(live, event)
    if (typeof event.tokens === 'number') this.addTokens(live, this.counterOf(live).cumulative(event.tokens)) // slice 97 (B1.3)
    this.denyPending(live, 'The turn ended')
    if (!this.isCodexLive(live) && !this.isCopilotLive(live)) this.usageRefresh(live, 'turn_end') // slice 68: the usage meter asks Claude
    if (!event.success && live.staleResults > 0) {
      live.staleResults -= 1 // the aftermath of an interrupt we already handled in stop()
      return
    }
    if (event.success) {
      live.staleResults = 0
      live.summary.usageLimit = null // decision 90: a successful turn means the window is open again (or paid extra usage covered it)
    }
    // Slice 68: a Codex session has its own login rule (B4.5, `host.authFailed`); a Claude pattern in Codex's text means nothing.
    if (!event.success && !this.isCodexLive(live) && !this.isCopilotLive(live) && isAuthFailureText(event.errors.join('\n'))) this.reportAuthFailure(live)
    // After the `staleResults` return above on purpose (spec B5 says after the first three lines): the leftover result of an interrupted turn is not
    // this launch's first real turn, so the check waits for the next `result` and then runs once.
    if (live.chromeCheck) this.checkChrome(live)
    const kind: SessionEvent = event.success ? 'turn_finished' : 'turn_failed'
    // Slice 88b (B6.3, P34): the first turn of a run ends here, reported or not; a successful turn that reported `news: false` closes the run by itself.
    const reportWasOpen = live.reportOpen === true
    live.reportOpen = false
    if (!canTransition(live.summary.status, kind)) return
    this.apply(live, kind)
    live.summary.turns += 1
    // Slice 167a (B5.1, P4): a run with a working nested session never closes quietly.
    const quiet = event.success && reportWasOpen && live.summary.scheduleId && live.summary.runNews === false && this.busyChildren(live.summary.id).length === 0
    if (quiet) {
      // No unread, no Needs me, no banner: idle and Done in one publish (the status goes working to done).
      live.summary.unread = false
      live.summary.needsMeSince = null
      this.apply(live, 'mark_done')
      this.closeRun(live)
      live.summary.endedAt = this.now().toISOString()
    } else if (event.success) {
      // Slice 167a (B4, P7, P8): the turn a run started in its nested session ends quietly while the run is open; the run's report sums it up.
      const runParent = live.notifyParent ? this.runParentOf(live.summary) : undefined
      if (runParent !== undefined && runParent.status !== 'done') {
        live.summary.unread = false
        live.summary.needsMeSince = null
      } else {
        live.summary.unread = true
        live.summary.needsMeSince = this.now().toISOString()
      }
    } else {
      live.summary.needsMeSince = null
    }
    this.publish(live)
    this.settleNotices(live)
    if (quiet) this.closeRunChildren(live.summary.id)
    if (event.success && live.summary.turns === 1 && live.summary.titleSource === 'first_message') this.notifyFirstTurn(live)
  }

  /**
   * Slice 63 (B5, P8, P9): after the first `result` of a launch, one read of the MCP statuses decides whether Chrome is connected. Not awaited;
   * a timeout or an error is logged and shows nothing. At most one check and one notice per launch, success or failed turn alike.
   */
  private checkChrome(live: LiveSession): void {
    live.chromeCheck = false
    const run = live.run
    if (!run) return
    void (async () => {
      try {
        const statuses = await withTimeout(run.mcpServerStatus(), PANEL_CALL_TIMEOUT_MS, 'mcpServerStatus')
        if (chromeNotConnected(statuses)) this.notice(live, 'info', chromeNotConnectedText())
      } catch (error) {
        log('warn', 'sessions', 'chrome status unavailable', { sessionId: live.summary.id, error: String(error) })
      }
    })()
  }

  /** Slice 08 (decision 25): hands the first exchange to the title generator. */
  private notifyFirstTurn(live: LiveSession): void {
    const hook = this.deps.onTurnFinished
    if (!hook) return
    const firstMessage =
      live.events.find((e): e is Extract<ChatEvent, { type: 'user_message' }> => e.type === 'user_message' && !live.fromHistory?.has(e))?.text ?? live.summary.title
    const reply = [...live.events].reverse().find((e): e is Extract<ChatEvent, { type: 'assistant_message' }> => e.type === 'assistant_message' && (e.parentToolUseId ?? null) === null && !live.fromHistory?.has(e))
    const firstReply = (reply?.blocks ?? []).flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n')
    try {
      hook({ summary: { ...live.summary }, firstMessage, firstReply })
    } catch (error) {
      log('warn', 'sessions', 'onTurnFinished failed', { sessionId: live.summary.id, error: String(error) })
    }
  }

  /** Decision 18: tell the owner of the login once per turn; the session itself only gets a notice. */
  private reportAuthFailure(live: LiveSession): void {
    if (live.authReported) return
    live.authReported = true
    // Slice 45, B8: a chat has no profile; it reports its account (`recheck` and `markNeedsLogin` take either).
    const chat = this.isChat(live.summary)
    this.notice(live, 'error', `The login of this ${chat ? 'account' : 'profile'} has expired. Log in again from Needs me, then send your message again.`)
    try {
      this.deps.onAuthFailure?.(chat ? (live.summary.accountId ?? '') : live.summary.profileId, live.summary.id)
    } catch (error) {
      log('warn', 'sessions', 'onAuthFailure failed', { sessionId: live.summary.id, error: String(error) })
    }
  }

  /** `from` (slice 62): a nested message. It is marked, grants no link access (P10) and, when it is the parent's prompt, makes this turn the one reported back. */
  private beginTurn(live: LiveSession, text: string, built: BuiltMessage | null, from?: NestedFrom, codexFiles?: AttachmentNote[]): void {
    this.apply(live, 'send')
    live.stopped = false
    live.authReported = false
    live.usageNoticed = false
    live.summary.usageLimit = null // decision 90: a new send tries again
    live.summary.unread = false
    live.summary.needsMeSince = null
    live.summary.endedAt = null
    const at = this.now().toISOString()
    // Slice 68: `built` is null for a Codex session; its files (B7.3, slice 68b) come as `codexFiles`.
    const files = built ? built.files : (codexFiles ?? [])
    this.append(live, { type: 'user_message', id: randomUUID(), text, attachments: built?.legacy ?? [], ...(files.length > 0 ? { files } : {}), at, ...(from ? { from } : {}) })
    if (from?.direction === 'parent') live.notifyParent = true
    if (!from) {
      this.recordLinks(live, text)
      this.brake.resetSession(live.summary.id) // slice 121 (B5.8): waldo typed in this session; the cardless count of its pairs restarts
    }
    for (const reason of built?.skipped ?? []) this.notice(live, 'warning', `Not attached: ${reason}`)
    if (built) live.queue.push(built.message)
    this.publish(live)
  }

  private hasNoDozerTools(summary: SessionSummary): boolean {
    const chat = this.isChat(summary)
    let profile: Profile | undefined
    if (!chat) {
      try {
        profile = this.deps.getProfile(summary.profileId)
      } catch {
        profile = undefined // a deleted profile: the account alone decides
      }
    }
    return dozerToolsOff({ chat, assistant: chat && summary.assistant === true, profile, account: summary.accountId ? this.deps.getAccount(summary.accountId) : undefined })
  }

  /**
   * Slice 48 (B2-B4): the links in the text the user typed give this session access to those sessions. Only typed text reaches here
   * (never a tool result, a file or anything of the model). A failure never breaks the turn.
   */
  private recordLinks(live: LiveSession, text: string): void {
    const links = this.deps.sessionLinks
    if (!links) return
    // Slice 186b (B6.3): a session with no link server has no read tool either: no grant, no "can now read" notice.
    if (this.hasNoDozerTools(live.summary)) return
    try {
      for (const { target, isNew } of links.recordLinks({ ...live.summary }, text)) {
        if (!isNew || target.accountId === live.summary.accountId) continue
        const label = (target.accountId ? this.deps.getAccount(target.accountId)?.label : undefined) ?? 'another account'
        // Slice 78a (B1.3, decisions 640, 820), slice 83a (B1.3): the notice names the provider of what is read.
        this.notice(live, 'info', `This session can now read "${target.title}" on ${label} (${this.providerWord(target)}). What it reads goes to this session's subscription.`)
      }
    } catch (error) {
      log('warn', 'sessions', 'recording session links failed', { sessionId: live.summary.id, error: String(error) })
    }
  }

  /**
   * Slice 48 (B14): what a linked session looks like to its reader. Loads a stored session into memory like opening it does: no
   * process, and nothing of its summary changes. Undefined for an unknown session and for one that is not a Dozer session.
   */
  linkSubject(id: SessionId): LinkSubject | undefined {
    const open = this.sessions.get(id)
    // Slice 78a (P-m), slice 83a (B1.4, P7): a Codex or Copilot session that is not open is read from its stored row: it is not loaded into memory and no process of its own starts.
    const stored = open ? undefined : (this.storedCodex(id) ?? this.storedCopilot(id))
    const live = open ?? (stored ? undefined : this.rehydrate(id))
    if (!live && !stored) return undefined
    const summary = { ...(live ? live.summary : (stored as SessionSummary)) }
    const provider = this.providerWord(summary).toLowerCase() as 'claude' | 'codex' | 'copilot' // decision 640: a Codex or Copilot session is read like any other, and says so
    const label = (summary.accountId ? this.deps.getAccount(summary.accountId)?.label : undefined) ?? 'another account'
    return {
      summary,
      accountLabel: label,
      pending: live ? this.broker.pending(id) : [],
      runningSubagents: provider !== 'claude' || !live ? 0 : live.tasks.list().filter((t) => t.state === 'running' && t.subagentType !== null).length,
      continuedAs: this.deps.repository.list().find((s) => s.continuedFromId === id)?.id ?? null,
      provider
    }
  }

  /** Slice 83a (B1.3): the word for the agent of a session in notices and reads: Copilot first, then Codex, else Claude. Slice 186b (B7.7): a local model session runs Claude Code and is `Claude` here. */
  private providerWord(summary: SessionSummary): 'Claude' | 'Codex' | 'Copilot' {
    return this.isCopilotSummary(summary) ? 'Copilot' : this.isCodexSummary(summary) ? 'Codex' : 'Claude'
  }

  /** The stored row of a Dozer session of a Codex account (not open in memory), else undefined. */
  private storedCodex(id: SessionId): SessionSummary | undefined {
    if (this.sessions.has(id)) return undefined
    const stored = this.deps.repository.get(id)
    return stored && stored.origin === 'dozer' && this.isCodexSummary(stored) ? stored : undefined
  }

  /**
   * Slice 78a (P-m): the events a link read shows. An open session (or a Claude one) gives its own, as `loadEvents`. A Codex session that is not open
   * is read like the archive window does (`codexArchiveReplay`: a short `thread/read` process on its account, stopped after, else the archive copy):
   * it is not rehydrated and no lasting process starts. A read that fails is one warning notice, never a throw.
   */
  async linkEvents(id: SessionId): Promise<ChatEvent[]> {
    const open = this.sessions.get(id)
    if (open && this.isCopilotLive(open) && open.copilotHistoryPending) {
      // Slice 83a (B1.5, decision 848): an open Copilot session whose earlier conversation is not in memory yet is read from its files, never through its runtime.
      return [...(await this.copilotLinkReplay(open.summary)), ...open.events]
    }
    const storedCopilot = this.storedCopilot(id)
    if (storedCopilot) return this.copilotLinkReplay(storedCopilot)
    const stored = this.storedCodex(id)
    if (!stored) return this.loadEvents(id)
    if (!stored.codexThreadId) return []
    try {
      return await this.codexArchiveReplay(stored)
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 300).replace(/\.+$/, '')
      return [{ type: 'notice', level: 'warning', text: `Codex could not load this session: ${message}.`, at: this.now().toISOString() }]
    }
  }

  /** The stored row of a Dozer session of a Copilot account (not open in memory), else undefined. */
  private storedCopilot(id: SessionId): SessionSummary | undefined {
    if (this.sessions.has(id)) return undefined
    const stored = this.deps.repository.get(id)
    return stored && stored.origin === 'dozer' && this.isCopilotSummary(stored) ? stored : undefined
  }

  /** Slice 83a (B1.5): the conversation of a Copilot session for a link read: `copilotArchiveReplay` (files only); a failure is one warning notice. */
  private async copilotLinkReplay(summary: SessionSummary): Promise<ChatEvent[]> {
    if (!summary.copilotSessionId) return []
    try {
      return await this.copilotArchiveReplay(summary)
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)).slice(0, 300).replace(/\.+$/, '')
      return [{ type: 'notice', level: 'warning', text: `Copilot could not load this session: ${message}.`, at: this.now().toISOString() }]
    }
  }

  /** Slice 27: a usage hook can never break a session. */
  private usageHook(fn: (u: UsageHooks) => void): void {
    const hooks = this.deps.usage
    if (!hooks) return
    try {
      fn(hooks)
    } catch (e) {
      log('warn', 'sessions', 'usage hook failed', { error: String(e) })
    }
  }

  private usageRefresh(live: LiveSession, reason: UsageRefreshReason): void {
    const accountId = live.summary.accountId
    if (accountId) this.usageHook((u) => u.refresh(accountId, reason))
  }

  private closeRun(live: LiveSession): void {
    const run = live.run
    live.run = null
    if (run) {
      this.endTasks(live)
      this.usageHook((u) => u.runEnded(live.summary.id))
    }
    live.queue.close()
    this.runFiles.remove(live.summary.id)
    // Slice 68 (B4.8): the Codex process of this session ends too; the runner starts a new one (resuming the thread) on the next send.
    live.codex?.close().catch((error: unknown) => log('warn', 'sessions', 'codex close failed', { sessionId: live.summary.id, error: String(error) }))
    live.copilot?.close().catch((error: unknown) => log('warn', 'sessions', 'copilot close failed', { sessionId: live.summary.id, error: String(error) })) // slice 74a (B4.9)
    if (run) {
      try {
        run.close()
      } catch (error) {
        log('warn', 'sessions', 'close failed', { sessionId: live.summary.id, error: String(error) })
      }
    }
  }

  // ---- right panel (slice 17c) ----

  /**
   * The context usage of a session. With a process: asks the SDK (`summary` only) and keeps the answer. Without one, or when the SDK refuses or does not
   * answer within 10 s (P-1: a call during a turn may reject), the last answer, marked as not live; `null` when there never was one.
   */
  async panelContext(id: SessionId): Promise<ContextUsageView | null> {
    const live = this.require(id)
    if (this.isCopilotLive(live)) return live.copilot?.context() ?? null // slice 81a (B4.2): the last report of the runner, null before the first
    if (this.isCodexLive(live)) return live.codex?.context() ?? null // slice 76a (B3.1): the last token report of the runner, null before the first
    const stale = (): ContextUsageView | null => (live.lastContext ? { ...live.lastContext, live: false } : null)
    const run = live.run
    if (!run) return stale()
    try {
      const response = await withTimeout(run.getContextUsage({ detail: 'summary' }), PANEL_CALL_TIMEOUT_MS, 'getContextUsage')
      live.lastContext = toContextUsageView(response, this.now().toISOString())
      return { ...live.lastContext }
    } catch (error) {
      log('debug', 'sessions', 'context usage unavailable', { sessionId: id, error: String(error) })
      return stale()
    }
  }

  /** The MCP servers: the SDK's statuses with a process (no `config`), else what is configured for the profile and the account, as `not_started`. */
  async panelConnectors(id: SessionId): Promise<ConnectorView[]> {
    const live = this.require(id)
    if (this.isCopilotLive(live)) return live.copilot ? live.copilot.connectors() : [] // slice 81a (B4.3): none before the first message
    if (this.isCodexLive(live)) return this.codexConnectors(live) // slice 76a (B3.2)
    const accountNames = this.accountServerNames(live)
    const run = live.run
    if (!run) {
      let profileNames: string[] = []
      try {
        profileNames = this.deps.getProfile(live.summary.profileId).mcpServerNames ?? []
      } catch {
        // a deleted profile: the account's servers only
      }
      const names = [...new Set([...accountNames, ...profileNames])]
      return names.map((name) => ({ name, state: 'not_started', source: accountNames.has(name) ? ACCOUNT_SOURCE : null, tools: [], error: null }))
    }
    try {
      const statuses = await withTimeout(run.mcpServerStatus(), PANEL_CALL_TIMEOUT_MS, 'mcpServerStatus')
      return statuses.map((status) => toConnectorView(status, accountNames))
    } catch (error) {
      log('debug', 'sessions', 'mcp status unavailable', { sessionId: id, error: String(error) })
      throw new Error('The MCP servers could not be read right now.')
    }
  }

  async panelReconnect(id: SessionId, name: string): Promise<void> {
    const target = this.require(id)
    if (this.isCodexLive(target) || this.isCopilotLive(target)) return // slice 68 (B9.5), slice 74a (B9.4)
    const run = target.run
    if (!run) throw new Error('This session has no process yet, so there is nothing to reconnect.')
    await run.reconnectMcpServer(name)
  }

  /**
   * Slice 154 (B2): the login commands of one server of this session, from the config the session's process got (its run file),
   * so the registration matches it exactly, headers included. Throws a `LoginCommandsError` with the text the user sees.
   */
  loginCommandBlock(id: SessionId, name: string): LoginBlock {
    const live = this.require(id)
    if (this.isCodexLive(live) || this.isCopilotLive(live)) throw new LoginCommandsError('Copy login commands works for Claude sessions only.')
    if (!live.run) throw new LoginCommandsError('This session has no process, so its servers are not known. Send a message first.')
    const servers = this.runFiles.readMcpServers?.(id) ?? null
    const account = live.summary.accountId ? this.deps.getAccount(live.summary.accountId) : undefined
    if (!servers || !Object.prototype.hasOwnProperty.call(servers, name) || !account) throw new LoginCommandsError("This server is not in the session's setup.")
    return loginCommandBlock(account.configDir, name, servers[name], process.platform)
  }

  panelTasks(id: SessionId): Promise<TaskView[]> {
    const live = this.require(id)
    if (this.isCodexLive(live) || this.isCopilotLive(live)) return Promise.resolve([]) // slice 68 (B9.5), slice 74a (B9.4)
    return Promise.resolve(live.tasks.list())
  }

  /** Stops that task only; Dozer does not cascade to its children (P12). */
  async panelStopTask(id: SessionId, taskId: string): Promise<void> {
    const target = this.require(id)
    if (this.isCodexLive(target) || this.isCopilotLive(target)) return // slice 68 (B9.5), slice 74a (B9.4)
    const run = target.run
    if (!run) throw new Error('This session has no process, so no task is running.')
    await run.stopTask(taskId)
  }

  /** The names of the servers added to the session's account (decision 113). A corrupt file is logged and reads as none. */
  private accountServerNames(live: LiveSession): Set<string> {
    const accountId = live.summary.accountId
    if (!accountId || !this.deps.readAccountMcpServers) return new Set()
    try {
      return new Set(Object.keys(this.deps.readAccountMcpServers(accountId)))
    } catch (error) {
      log('warn', 'sessions', 'account MCP servers unreadable for the panel', { sessionId: live.summary.id, error: String(error) })
      return new Set()
    }
  }

  private endTasks(live: LiveSession): void {
    live.tasks.endAll()
    this.scheduleTasks(live)
    this.syncRunningTasks(live)
  }

  /** Slice 98 (B1): the number of running tasks of every type goes on the summary (in memory); published only when it changed. */
  private syncRunningTasks(live: LiveSession): void {
    const n = live.tasks.list().filter((t) => t.state === 'running').length
    if (n === (live.summary.runningTasks ?? 0)) return
    live.summary.runningTasks = n
    this.publish(live)
  }

  /** `session:tasks` at most every 500 ms per session: the first change goes out at once, changes during the window go out once when it ends. */
  private scheduleTasks(live: LiveSession): void {
    if (live.tasksWindow !== undefined) {
      live.tasksDirty = true
      return
    }
    this.safeEmit('session:tasks', { sessionId: live.summary.id, tasks: live.tasks.list() })
    const timer = setTimeout(() => {
      live.tasksWindow = undefined
      if (!live.tasksDirty) return
      live.tasksDirty = false
      this.scheduleTasks(live)
    }, TASKS_EMIT_INTERVAL_MS)
    timer.unref?.()
    live.tasksWindow = timer
  }

  // ---- permissions ----

  private onPermissionRequested(request: PermissionRequest): void {
    const live = this.sessions.get(request.sessionId)
    if (!live || (live.summary.status !== 'working' && live.summary.status !== 'waiting')) {
      // Nobody can answer a request of a session that is not running; deny it so the SDK is not left hanging.
      queueMicrotask(() => {
        try {
          this.broker.answer(request.id, { kind: 'deny', note: 'The session is not running' })
        } catch {
          // already gone
        }
      })
      return
    }
    this.append(live, { type: 'permission_request', request })
    if (live.summary.status === 'working') {
      this.apply(live, 'permission_requested')
      live.summary.needsMeSince = this.now().toISOString()
    }
    live.summary.waitingKind = this.waitingKindOf(live)
    this.publish(live)
  }

  private onPermissionAborted(request: PermissionRequest): void {
    const live = this.sessions.get(request.sessionId)
    if (!live) return
    this.append(live, { type: 'permission_resolved', requestId: request.id, answer: { kind: 'deny', note: 'Cancelled' } })
    this.afterRequestsChanged(live)
  }

  private denyPending(live: LiveSession, reason: string): void {
    for (const request of this.broker.cancelAll(live.summary.id, reason)) {
      this.append(live, { type: 'permission_resolved', requestId: request.id, answer: { kind: 'deny', note: reason } })
    }
  }

  /** After an answer or abort: back to working when nothing is pending, otherwise keep waiting on the oldest request. */
  private afterRequestsChanged(live: LiveSession): void {
    if (live.summary.status === 'waiting') {
      if (this.broker.pending(live.summary.id).length === 0) {
        this.apply(live, 'permission_answered')
        live.summary.needsMeSince = null
      } else {
        live.summary.waitingKind = this.waitingKindOf(live)
      }
    }
    this.publish(live)
  }

  private waitingKindOf(live: LiveSession): WaitingKind {
    const oldest = this.broker.pending(live.summary.id)[0]
    return oldest?.toolName === 'AskUserQuestion' ? 'question' : 'permission'
  }

  // ---- the Dozer Assistant's actions (slice 152d, decisions 1698-1732) ----

  /** In an Assistant chat's memory: the sessions it was allowed to read by a card, by reader id. Dropped when the chat is Done; gone with a quit. */
  private readonly assistantReads = new Map<SessionId, Set<SessionId>>()

  /** D8: the reader was allowed, by a read card, to read the target. Nothing is stored. */
  hasSessionRead(readerId: SessionId, targetId: SessionId): boolean {
    return this.assistantReads.get(readerId)?.has(targetId) ?? false
  }

  /**
   * D8: the card of an Assistant chat that reads a session it has no grant for. Allow holds until the chat is Done. A target that is not a Dozer
   * session asks nothing (the service answers that it is gone). `signal` is the tool call's.
   */
  async askReadAccess(readerId: SessionId, targetId: SessionId, signal?: AbortSignal, remote?: RemoteReadTarget): Promise<boolean> {
    const card = remote ? this.remoteReadCard(targetId, remote) : this.localReadCard(targetId)
    if (!card) return false
    const answer = await this.askCard(readerId, READ_SESSION_TOOL, card.input, {
      signal,
      decisionReason: `${card.reads} What it reads goes to this chat's subscription. Allow lets this chat read that session until the chat is Done.`
    })
    if (answer.behavior !== 'allow') return false
    const set = this.assistantReads.get(readerId) ?? new Set<SessionId>()
    set.add(targetId)
    this.assistantReads.set(readerId, set)
    return true
  }

  private localReadCard(targetId: SessionId): { input: Record<string, unknown>; reads: string } | null {
    const subject = this.linkSubject(targetId)
    if (!subject || subject.summary.origin !== 'dozer') return null
    const title = subject.summary.title.replace(/\s*[\r\n]+\s*/g, ' ')
    return {
      input: { link: sessionLinkOf(targetId), title: subject.summary.title },
      reads: `Reads "${redact(title)}" on ${subject.accountLabel} (${this.providerWord(subject.summary)}), in ${subject.summary.projectPath}.`
    }
  }

  /** Slice 258d (B7.1): the read card of a session on another computer; its texts are cleaned and cut as those of the send card (B6.3). */
  private remoteReadCard(targetId: SessionId, target: RemoteReadTarget): { input: Record<string, unknown>; reads: string } {
    const title = cut(headerTitle(cardText(target.title)), REMOTE_TITLE_MAX)
    const label = cut(collapsed(cardText(target.accountLabel)), PEEK_LABEL_MAX)
    const provider = target.provider === 'Codex' || target.provider === 'Copilot' ? target.provider : 'Claude'
    return {
      input: { link: sessionRefOf({ id: targetId, computer: target.computer }), title, computer: target.computer },
      reads: `Reads "${title}" on ${target.computer}, on ${label} (${provider}).`
    }
  }

  /** Slice 258d: the other computers, for the link tools; absent where none can be reached. */
  remotePort(): RemoteLinksPort | undefined {
    return this.deps.remoteLinks
  }

  /** Slice 258 (B6.6, B7.1): whether the id is a session of this computer. A grant names no computer. */
  knowsSession(id: SessionId): boolean {
    return this.sessions.has(id) || this.deps.repository.get(id) !== undefined
  }

  /** D3.5: the sessions this Assistant chat started that are not Done, in memory first and then in the repository. */
  private openStartedBy(assistantId: SessionId): SessionSummary[] {
    const byId = new Map<SessionId, SessionSummary>()
    for (const s of this.deps.repository.list()) if (s.startedByAssistantId === assistantId) byId.set(s.id, s)
    for (const live of this.sessions.values()) if (live.summary.startedByAssistantId === assistantId) byId.set(live.summary.id, live.summary)
    return [...byId.values()].filter((s) => s.origin === 'dozer' && s.status !== 'done')
  }

  /**
   * D3: the `start_session` tool of the Assistant chat `assistantId`. Every refusal is a result the model can read, never a throw. The card is
   * raised here in every permission mode and offers no session grant; `signal` is the tool call's.
   */
  async startFromAssistant(assistantId: SessionId, input: { space: string; profile?: string; title: string; prompt: string; computer?: string }, signal?: AbortSignal): Promise<{ text: string; isError: boolean }> {
    const refuse = (text: string): { text: string; isError: boolean } => ({ text, isError: true })
    const assistant = this.sessions.get(assistantId) ?? this.rehydrate(assistantId)
    if (!assistant || assistant.summary.assistant !== true) return refuse('Only the Dozer Assistant can use this tool.')
    const title = typeof input.title === 'string' ? input.title.trim() : ''
    if (title === '' || title.length > NESTED_TITLE_MAX) return refuse(`Give a title of 1 to ${NESTED_TITLE_MAX} characters.`)
    const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
    if (prompt === '' || prompt.length > MESSAGE_MAX) return refuse(`Give the task as a prompt of 1 to ${MESSAGE_MAX} characters.`)
    const capText = `This Assistant chat already has ${ASSISTANT_MAX_OPEN} open sessions it started. Ask the user to mark one Done first.`
    const cap: Cap = { key: assistantId, max: ASSISTANT_MAX_OPEN, text: capText, localOpen: () => this.openStartedBy(assistantId).length, starterIds: () => [assistantId] }
    // Slice 258g (B10.6): on another computer. The card stays, and no grant of any kind skips it.
    const computer = typeof input.computer === 'string' ? input.computer : ''
    if (computer !== '') {
      const name = this.deps.remoteLinks?.find(computer) ?? null
      if (name === null) return refuse(noComputer(computer))
      const shownTitle = headerTitle(title)
      const shownPrompt = redact(prompt)
      return this.startThere({
        name,
        space: typeof input.space === 'string' ? input.space : '',
        ...(typeof input.profile === 'string' && input.profile !== '' ? { profile: input.profile } : {}),
        starterId: assistantId,
        starterTitle: ASSISTANT_TITLE,
        title: shownTitle,
        prompt: shownPrompt,
        cap,
        mode: () => 'default',
        signal,
        card: async (target) => {
          const answer = await this.askCard(
            assistantId,
            START_SESSION_TOOL,
            { title: shownTitle, space: target.path, profile: target.profile, prompt: shownPrompt, computer: name },
            {
              signal,
              decisionReason: `Starts the session "${shownTitle}" on ${name}, on the profile ${target.profile} (${target.accountLabel}), in ${target.path}, in default mode. It runs on that computer and that subscription, and this session may read it afterwards.`
            }
          )
          return answer.behavior !== 'allow' ? refuse('The user did not allow this session.') : null
        }
      })
    }
    const targets = this.deps.assistant?.targets()
    if (!targets) return refuse('The Assistant cannot start sessions here.')
    const target = resolveTarget(targets, { space: typeof input.space === 'string' ? input.space : '', ...(typeof input.profile === 'string' && input.profile !== '' ? { profile: input.profile } : {}) })
    if (!target.ok) return refuse(target.error)
    if (this.openStartedBy(assistantId).length >= ASSISTANT_MAX_OPEN) return refuse(capText)
    let elsewhere: Elsewhere | null = null
    if (this.othersConnected()) {
      const { no, seen } = await this.capElsewhere(cap, signal, null)
      if (no) return no
      elsewhere = seen
    }

    const answer = await this.askCard(
      assistantId,
      START_SESSION_TOOL,
      { title, space: target.space.path, profile: target.profile.name, prompt },
      {
        signal,
        decisionReason: `Starts the session "${title}" on the profile ${target.profile.name} (${target.account.label}), in ${target.space.path}, in default mode. It runs on that subscription, and this chat may read that session afterwards.`
      }
    )
    if (answer.behavior !== 'allow') return refuse('The user did not allow this session.')
    if (this.openStartedBy(assistantId).length >= ASSISTANT_MAX_OPEN) return refuse(capText) // the card may have waited
    if (this.othersConnected()) {
      const { no } = await this.capElsewhere(cap, signal, elsewhere)
      if (no) return no
    }
    // The card may have waited: the space may be hidden or gone, or its profile may have moved to another account, since. Resolve again; start nothing if it no longer does.
    const again = resolveTarget(targets, { space: target.space.path, profile: target.profile.name })
    if (!again.ok) return refuse(again.error)
    if (again.profile.id !== target.profile.id || again.account.id !== target.account.id) return refuse('The profile changed while the card was open. Call list_profiles and try again.')

    try {
      const child = await this.startSession(
        {
          profileId: again.profile.id,
          projectPath: again.space.path,
          permissionMode: 'default',
          firstMessage: `${nestedHeader({ direction: 'peer', sessionId: assistantId, title: ASSISTANT_TITLE })}\n${prompt}`
        },
        undefined,
        undefined,
        { title, startedByAssistantId: assistantId }
      )
      try {
        this.deps.sessionLinks?.grantRead(assistantId, child.id) // D3.9: the Assistant reads what it started
      } catch (error) {
        log('warn', 'sessions', 'granting the Assistant access to its session failed', { sessionId: assistantId, error: String(error) })
      }
      return { text: `Started "${title}": ${sessionLinkOf(child.id)}, in ${target.space.name}. Use wait_for_session to wait for it and read_session to see it.`, isError: false }
    } catch (error) {
      return refuse(`Could not start the session: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // ---- Codex sessions (slice 68, decisions 675-695) ----

  /** Raw answers of Codex cards, by request id: the broker's own result cannot tell `allow_once` from `allow_session`. */
  private readonly codexAnswers = new Map<string, PermissionAnswer>()

  /** Slice 111 (B2): connector tools granted with "Allow for this session", by session id and exact tool name. In memory only, until Dozer quits. */
  private readonly toolGrants = new SessionToolGrants()
  /** Slice 201: sessions whose user pressed "Allow everything for this session" (a Local model account in Auto). In memory only, until Dozer quits; a mode other than Auto drops it. */
  private readonly uncheckedGrants = new Set<SessionId>()

  /** Slice 100 (B1): parents whose start card was answered "Allow for this session". In memory only, until Dozer quits (decisions 21, 1164). */
  private readonly nestGrants = new Set<SessionId>()

  /** Slice 121 (B5.7, decision 1386): `${senderId}>${receiverId}` pairs whose send card was answered "Allow for this session". Memory only, until Dozer quits. */
  private readonly sendGrants = new Set<string>()
  /** Slice 258e (B8.5): per cap (a starter, or an operator), the starts on another computer that have no answer yet. */
  private readonly remoteStarting = new Map<string, number>()
  /** Slice 258g (B8.9): the sessions for other computers being made now; each holds its place until it works. */
  private remoteMaking = 0
  /** Slice 258c (B6.7): per computer (lower-cased), the ids of the notices taken. */
  private readonly takenNotices = new Map<string, Set<string>>()

  /** Slice 121 (B5.8, decision 1385): messages sent without a card, per pair. */
  private readonly brake = new CardlessBrake()

  /** Slice 128b (FIX 2): a Codex or Copilot summary says so (`provider`) wherever the manager lists or emits it; what is stored stays as it is. */
  private tagged(summary: SessionSummary): SessionSummary {
    return withProvider(summary, summary.accountId ? this.deps.getAccount(summary.accountId) : undefined)
  }

  private isCodexSummary(summary: SessionSummary): boolean {
    return isCodexAccount(summary.accountId ? this.deps.getAccount(summary.accountId) : undefined)
  }

  private isCodexLive(live: LiveSession): boolean {
    return this.isCodexSummary(live.summary)
  }

  private isCopilotSummary(summary: SessionSummary): boolean {
    return isCopilotAccount(summary.accountId ? this.deps.getAccount(summary.accountId) : undefined)
  }

  private isCopilotLive(live: LiveSession): boolean {
    return this.isCopilotSummary(live.summary)
  }

  private codexModels: CodexModels | undefined

  /** Slice 68b (B7.1, B7.2, P8): the model list of a Codex account. Never throws; without a Codex connector it is the fallback. */
  private codexModelList(account: Account): Promise<ModelList> {
    if (!this.deps.connectCodex) return Promise.resolve(codexModelsFallback())
    this.codexModels ??= createCodexModels({ connect: (a) => this.deps.connectCodex!(a), version: this.deps.appVersion ?? '0.0.0' })
    return this.codexModels.list(account)
  }

  /**
   * Slice 68b (B8): the earlier conversation of a Codex session read from the database. It is read once, when the session is opened or
   * written to: Codex's `thread/resume` through the session's own runner, whose process then stays for the next message. Never throws.
   */
  private codexHistory(live: LiveSession): Promise<void> {
    if (!live.codexHistoryPending) return live.history ?? Promise.resolve()
    live.codexHistoryPending = false
    const task = (async (): Promise<void> => {
      let events: ChatEvent[]
      try {
        events = await this.codexRunner(live).openHistory()
      } catch (error) {
        const message = (error instanceof Error ? error.message : String(error)).slice(0, 300).replace(/\.+$/, '')
        events = [{ type: 'notice', level: 'warning', text: `Codex could not load this session: ${message}.`, at: this.now().toISOString() }]
      }
      live.fromHistory = new Set(events)
      live.events = [...events, ...live.events]
    })()
    live.history = task
    return task
  }

  private copilotModels: CopilotModels | undefined

  /** Slice 74b (B10.1, B10.3): the model service of Copilot accounts: one short client per account, the list cached until the app quits. */
  private copilotModelService(): CopilotModels | undefined {
    const open = this.deps.openCopilot
    if (!open) return undefined
    this.copilotModels ??= createCopilotModels({ open: (a) => open(a) })
    return this.copilotModels
  }

  /** Never throws; without a Copilot opener it is the fallback note. */
  private copilotModelList(account: Account): Promise<ModelList> {
    return this.copilotModelService()?.list(account) ?? Promise.resolve(copilotModelsFallback())
  }

  /**
   * Slice 74b (B11.2): the prompt, files and chips of a Copilot message. The model is asked about pictures only when a file comes with the
   * message, so a plain message never starts a client for the list. Throws, before anything changes, for a file Copilot cannot be given.
   */
  private async buildCopilotSend(live: LiveSession, text: string, attachments: SendAttachment[], chat: boolean): Promise<CopilotSend> {
    const account = attachments.length > 0 ? this.liveAccountOf(live.summary) : undefined
    const vision = account ? ((await this.copilotModelService()?.supportsVision(account, live.summary.model)) ?? true) : true
    return buildCopilotSendWithNotes(text, attachments, { chat, vision })
  }

  /**
   * Slice 74b (B8): the earlier conversation of a Copilot session read from the database. It is read once, when the session is opened or written
   * to: `resumeSession` and `getEvents` through the session's own runner, whose client then stays for its next message. Never throws.
   */
  private copilotHistory(live: LiveSession): Promise<void> {
    if (!live.copilotHistoryPending) return live.history ?? Promise.resolve()
    live.copilotHistoryPending = false
    const task = (async (): Promise<void> => {
      let events: ChatEvent[]
      try {
        events = await this.copilotRunner(live).openHistory()
      } catch (error) {
        const message = (error instanceof Error ? error.message : String(error)).slice(0, 300).replace(/\.+$/, '')
        events = [{ type: 'notice', level: 'warning', text: `Copilot could not load this session: ${message}.`, at: this.now().toISOString() }]
      }
      live.fromHistory = new Set(events)
      live.events = [...events, ...live.events]
    })()
    live.history = task
    return task
  }

  /** B1.4: the runner of a Codex session, made on first use; its process starts with the first message. */
  private codexRunner(live: LiveSession): CodexRunner {
    if (live.codex) return live.codex
    const connect = this.deps.connectCodex
    if (!connect) throw new Error('Codex is not available.')
    const account = this.liveAccountOf(live.summary)
    if (!account) throw new Error('The account of this session no longer exists.')
    const accountId = account.id
    live.codex = createCodexRunner({
      host: this.codexHost(live),
      account,
      connect,
      version: this.deps.appVersion ?? '0.0.0',
      now: () => this.now(),
      setup: () => this.codexSetupFor(live, account),
      onUsage: (windows) => this.usageHook((u) => u.ingest?.(accountId, windows)), // slice 76a (B1.4)
      onTokens: (cumulative) => this.addTokens(live, this.counterOf(live).cumulative(cumulative)), // slice 97 (B1.3)
      configuredServers: () => this.codexConfiguredServers(live, account),
      links: this.codexLinks(live), // slice 78a (B2)
      ...this.operatorResumeNotice(live)
    })
    return live.codex
  }

  /** Slice 214a (B4.4, P6): a Codex thread that is resumed has none of Dozer's tools; in an operator's folder the session says so. */
  private operatorResumeNotice(live: LiveSession): { resumeNotice?: string } {
    const name = this.isChat(live.summary) ? undefined : this.deps.operatorProviders?.nameOf(live.summary.projectPath)
    return name === undefined ? {} : { resumeNotice: `${name}'s tools are off in a reopened Codex conversation. Start a new conversation to use them.` }
  }

  /**
   * Slice 78a (B2.1, B2.2): the link tools of a Codex session. A chat gets read and wait only (decision 587), a nested session too (decision 583); the
   * reader of every call is this session, fixed here as it is in the Claude server, so no tool input can change it.
   */
  private codexLinks(live: LiveSession, provider: 'codex' | 'copilot' = 'codex'): CodexLinks | undefined {
    const service = this.deps.sessionLinks?.service
    if (!service) return undefined
    const readerId = live.summary.id
    const nest = !this.isChat(live.summary) // slice 175b (B8, P1): every session in a folder, a nested one and a run included, as the Claude launch decides it
    const message = !this.isChat(live.summary) // slice 175b (B8, P4): a run too (slice 121b B2 had excluded it)
    // Slice 213a (B3.3, P2): the same rule as the Claude launch (`scheduleFlags`): create outside chats and runs, update outside chats, report in a run.
    const handlers = this.deps.sessionLinks?.schedule ? this.deps.sessionLinks.scheduleHandlers : undefined
    const scheduled = Boolean(live.summary.scheduleId)
    const chat = this.isChat(live.summary)
    // Slice 214a (B4.3): in an operator's folder the operator's own schedule tools replace the two of the links, as on Claude (212 B2.6); `report_run` stays.
    const calls = chat ? undefined : this.deps.operatorProviders?.callsFor(readerId, live.summary.projectPath, provider)
    const schedule: ScheduleFlags | undefined = handlers ? { create: !chat && !scheduled && !calls, update: !chat && !calls, report: scheduled } : undefined
    return {
      nest,
      message,
      provider,
      ...(schedule ? { schedule } : {}),
      ...(calls ? { extra: { specs: calls.specs, names: calls.names, call: (tool: string, args: unknown, signal?: AbortSignal) => calls.call(tool, args, signal) } } : {}),
      call: (tool, args, signal) => {
        const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>
        switch (tool) {
          case 'schedule_prompt':
            return handlers ? handlers.schedule(readerId, a, signal) : Promise.resolve({ text: `Dozer has no tool ${tool}.`, isError: true })
          case 'update_schedule':
            return handlers ? handlers.update(readerId, a, signal) : Promise.resolve({ text: `Dozer has no tool ${tool}.`, isError: true })
          case 'report_run':
            return handlers ? handlers.report(readerId, a) : Promise.resolve({ text: `Dozer has no tool ${tool}.`, isError: true })
          case 'read_session':
            return service.read(readerId, { link: String(a['link']), before: a['before'] as number | undefined, after: a['after'] as number | undefined, entry: a['entry'] as number | undefined }, {}, signal)
          case 'wait_for_session':
            return service.wait(readerId, { link: String(a['link']) }, signal)
          case 'start_session':
            // Slice 175b (B8): a `space` (and `profile`) makes it a linked session; the service routes it (slice 175a).
            // Slice 258f (B9): with `computer`, on that computer.
            return service.start(readerId, { title: String(a['title']), prompt: String(a['prompt']), ...(typeof a['space'] === 'string' ? { space: a['space'] } : {}), ...(typeof a['profile'] === 'string' ? { profile: a['profile'] } : {}), ...(typeof a['computer'] === 'string' ? { computer: a['computer'] } : {}) }, signal)
          case 'list_spaces':
          case 'list_profiles': {
            const computer = typeof a['computer'] === 'string' ? a['computer'] : undefined
            const listed = tool === 'list_spaces' ? service.listSpaces(readerId, computer) : service.listProfiles(readerId, computer)
            return computer?.trim() ? stoppable(listed, signal) : listed
          }
          case 'mark_session_done':
            return service.markDone(readerId, { link: String(a['link']) }, signal)
          case 'send_to_session':
            return service.send(readerId, { link: String(a['link']), message: String(a['message']) }, signal)
          case 'list_sessions':
            return this.othersConnected() ? stoppable(service.list(readerId), signal) : service.list(readerId)
          default:
            return Promise.resolve({ text: `Dozer has no tool ${tool}.`, isError: true })
        }
      }
    }
  }

  /** Slice 76a (B2.3): the MCP servers this session's Codex process starts with, by origin (the account's own, and the profile's). Never throws. */
  private codexConfiguredServers(live: LiveSession, account: Account): { profile: string[]; account: string[] } {
    const accountNames = [...this.accountServerNames(live)]
    try {
      const names = Object.keys(this.codexSetupFor(live, account).config.mcp_servers ?? {})
      return { profile: names.filter((name) => !accountNames.includes(name)), account: names.filter((name) => accountNames.includes(name)) }
    } catch (error) {
      log('debug', 'sessions', 'codex configured servers unreadable', { sessionId: live.summary.id, error: String(error) })
      return { profile: [], account: [] }
    }
  }

  /** Slice 76a (B3.2): the runner's answer; before it exists (no message yet) the configured servers, `not_started`. */
  private async codexConnectors(live: LiveSession): Promise<ConnectorView[]> {
    const account = this.liveAccountOf(live.summary)
    if (!live.codex) return connectorViews(null, account ? this.codexConfiguredServers(live, account) : { profile: [], account: [] })
    try {
      return await withTimeout(live.codex.connectors(), PANEL_CALL_TIMEOUT_MS * 2, 'mcpServerStatus')
    } catch (error) {
      log('debug', 'sessions', 'codex mcp status unavailable', { sessionId: live.summary.id, error: String(error) })
      throw new Error('The MCP servers could not be read right now.')
    }
  }

  /**
   * Slice 73a (B1): what a Codex process of this session starts with, read when the process starts: the profile's and the account's MCP servers,
   * the shared `CLAUDE.md` and the skills folder, by the profile's ticks (P5). A chat gets the account's servers only (P8); a deleted profile
   * counts as none.
   */
  private codexSetupFor(live: LiveSession, account: Account): CodexSetup {
    const summary = live.summary
    const chat = this.isChat(summary)
    let profile: Profile | null = null
    if (!chat) {
      try {
        profile = this.deps.getProfile(summary.profileId)
      } catch (error) {
        // Decision 789: a deleted profile means the account alone: nothing of the setup, and the notice of the Claude path.
        log('info', 'sessions', 'codex setup without its profile', { sessionId: summary.id, error: String(error) })
        return this.withOperatorText({ config: {}, developerInstructions: null, skillRoots: [], notices: [{ level: 'info', text: PROFILE_DELETED_NOTICE }] }, summary, 'codex')
      }
    }
    return this.withOperatorText(
      codexSetup({
        profile,
        chat,
        sourceDir: this.deps.setup.sourceDir,
        readMcpServerConfigs: (names) => this.deps.readMcpServerConfigs([...names]),
        readAccountServers: () => this.deps.readAccountMcpServers?.(account.id) ?? {}
      }),
      summary,
      'codex'
    )
  }

  /**
   * Slice 214a (B2.2, P2): in an operator's folder (never a chat) the operator's text follows the setup's own developer instructions, after a blank
   * line. `thread/resume` sends the setup's instructions too, so a reopened conversation gets the current text.
   */
  private withOperatorText(setup: CodexSetup, summary: SessionSummary, provider: 'codex'): CodexSetup
  private withOperatorText(setup: CopilotSetup, summary: SessionSummary, provider: 'copilot'): CopilotSetup
  private withOperatorText(setup: CodexSetup | CopilotSetup, summary: SessionSummary, provider: 'codex' | 'copilot'): CodexSetup | CopilotSetup {
    const text = this.isChat(summary) ? undefined : this.deps.operatorProviders?.textFor(summary.projectPath, provider)
    if (text === undefined) return setup
    const join = (base: string | null | undefined): string => (base ? `${base}\n\n${text}` : text)
    if ('developerInstructions' in setup) return { ...setup, developerInstructions: join(setup.developerInstructions) }
    return { ...setup, session: { ...setup.session, systemMessage: { mode: 'append', content: join(setup.session.systemMessage?.content) } } }
  }

  /** The turn is already begun (`beginTurn`); the runner starts or resumes the thread and sends it. A failure ends the turn, never throws. */
  private async sendToCodex(live: LiveSession, input: UserInput[]): Promise<void> {
    try {
      await this.codexRunner(live).send(input)
      if (!live.codexSkillsAnnounced && !this.isChat(live.summary)) {
        live.codexSkillsAnnounced = true
        this.emitCommandsChanged(live.summary) // the menu can list the skills now
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log('warn', 'sessions', 'codex send failed', { sessionId: live.summary.id, error: message })
      this.notice(live, 'error', message)
      this.onTurnResult(live, { type: 'turn_result', success: false, numTurns: 1, costUsd: 0, durationMs: 0, errors: [message], at: this.now().toISOString() })
    }
  }

  /** Slice 74a (B1.3): the runner of a Copilot session, made on first use; its client starts with the first message. */
  private copilotRunner(live: LiveSession): CopilotRunner {
    if (live.copilot) return live.copilot
    const open = this.deps.openCopilot
    if (!open) throw new Error('Copilot is not available.')
    const account = this.liveAccountOf(live.summary)
    if (!account) throw new Error('The account of this session no longer exists.')
    const chat = this.isChat(live.summary)
    const accountId = account.id
    live.copilot = createCopilotRunner({
      host: this.copilotHost(live),
      account,
      open,
      folder: live.summary.projectPath,
      run: () => copilotRunMode(live.summary, chat),
      now: () => this.now(),
      setup: () => this.copilotSetupFor(live, account), // slice 82b (B1.6)
      onUsage: (windows) => this.usageHook((u) => u.ingest?.(accountId, windows)), // slice 81a (B4.1)
      onTokenDelta: (delta) => this.addTokens(live, this.counterOf(live).add(delta)), // slice 97 (B1.3)
      picturesRoot: paths.copilotPictures(accountId), // slice 85a (B4.3): where Dozer writes the pictures Copilot makes
      links: this.codexLinks(live, 'copilot'), // slice 83a (B2.1): the link tools; nothing in the builder is Codex specific
      // Slice 214a (B4.5, P7): the memory folder of an operator is read without a card.
      extraReadRoots: () => {
        const dir = chat ? undefined : this.deps.operatorProviders?.memoryDir(live.summary.projectPath)
        return dir === undefined ? [] : [dir]
      }
    })
    return live.copilot
  }

  /**
   * Slice 82b (B1.6): what a Copilot client of this session starts with, read when the client starts (P14): the profile's and the account's MCP
   * servers, the shared `CLAUDE.md` and the skills folder, by the profile's ticks. A chat gets the account's servers only (P9); a deleted profile
   * counts as none (decision 789).
   */
  private copilotSetupFor(live: LiveSession, account: Account): CopilotSetup {
    const summary = live.summary
    const chat = this.isChat(summary)
    let profile: Profile | null = null
    if (!chat) {
      try {
        profile = this.deps.getProfile(summary.profileId)
      } catch (error) {
        log('info', 'sessions', 'copilot setup without its profile', { sessionId: summary.id, error: String(error) })
        return this.withOperatorText({ session: { mcpOAuthTokenStorage: 'in-memory', enableConfigDiscovery: false }, skillRoots: [], notices: [{ level: 'info', text: PROFILE_DELETED_NOTICE }] }, summary, 'copilot')
      }
    }
    return this.withOperatorText(
      copilotSetup({
        profile,
        chat,
        sourceDir: this.deps.setup.sourceDir,
        readMcpServerConfigs: (names) => this.deps.readMcpServerConfigs([...names]),
        readAccountServers: () => this.deps.readAccountMcpServers?.(account.id) ?? {}
      }),
      summary,
      'copilot'
    )
  }

  /** The turn is already begun (`beginTurn`); the runner starts or resumes the session and sends it. A failure ends the turn, never throws. */
  private async sendToCopilot(live: LiveSession, prompt: string, attachments: unknown[], displayPrompt?: string): Promise<void> {
    try {
      await this.copilotRunner(live).send(prompt, attachments, displayPrompt)
      if (!live.copilotSkillsAnnounced && !this.isChat(live.summary)) {
        live.copilotSkillsAnnounced = true
        this.emitCommandsChanged(live.summary) // slice 82b (B4.6): the menu can list the skills now
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log('warn', 'sessions', 'copilot send failed', { sessionId: live.summary.id, error: message })
      this.notice(live, 'error', message)
      this.onTurnResult(live, { type: 'turn_result', success: false, numTurns: 1, costUsd: 0, durationMs: 0, errors: [message], at: this.now().toISOString() })
    }
  }

  /** B2: the narrow view of one Codex session that its runner gets. */
  private codexHost(live: LiveSession): CodexHost {
    return this.runnerHost(live, 'Codex')
  }

  /** Slice 74a (B2): the same view for a Copilot session, with the Copilot fields in `update`. */
  private copilotHost(live: LiveSession): CopilotHost {
    return this.runnerHost(live, 'Copilot')
  }

  /** What a Codex or a Copilot runner may ask of its session: the same calls, so one body. */
  private runnerHost(live: LiveSession, provider: 'Codex' | 'Copilot'): CodexHost & CopilotHost {
    const id = live.summary.id
    return {
      summary: () => live.summary,
      append: (event) => this.append(live, event),
      turnResult: (event) => this.onTurnResult(live, event),
      apply: (event) => {
        if (!canTransition(live.summary.status, event)) return
        this.apply(live, event)
        if (event === 'send') {
          // The queued message of B4.2 starts a turn of its own: what `beginTurn` does for a message the user sends.
          live.stopped = false
          live.authReported = false
          live.usageNoticed = false
          live.summary.usageLimit = null
          live.summary.unread = false
          live.summary.needsMeSince = null
          live.summary.endedAt = null
        } else if (event === 'interrupt') {
          live.summary.needsMeSince = null
          live.stopped = true
        } else if (event === 'process_exited') {
          live.summary.needsMeSince = null
          this.denyPending(live, `The ${provider} process ended`)
        }
        this.publish(live)
        this.settleNotices(live)
      },
      notice: (level, text) => this.notice(live, level === 'warn' ? 'warning' : level, text),
      update: (changes) => {
        Object.assign(live.summary, changes)
        this.publish(live)
      },
      requestPermission: (request) => {
        const result = this.broker.ask(id, request.toolName, request.input, {
          signal: new AbortController().signal,
          ...(request.blockedPath ? { blockedPath: request.blockedPath } : {}),
          ...(request.decisionReason ? { decisionReason: request.decisionReason } : {})
        })
        // `ask` registers the request before it returns: it is the newest one of this session.
        const pending = this.broker.pending(id)
        const requestId = pending[pending.length - 1]?.id
        return result.then((outcome): PermissionAnswer => {
          const raw = requestId ? this.codexAnswers.get(requestId) : undefined
          if (requestId) this.codexAnswers.delete(requestId)
          return raw ?? { kind: 'deny', ...(outcome.behavior === 'deny' ? { note: outcome.message } : {}) }
        })
      },
      authFailed: () => {
        if (live.authReported) return
        live.authReported = true
        try {
          this.deps.onAuthFailure?.(this.isChat(live.summary) ? (live.summary.accountId ?? '') : live.summary.profileId, id)
        } catch (error) {
          log('warn', 'sessions', 'onAuthFailure failed', { sessionId: id, error: String(error) })
        }
      },
      setTitle: (title) => void this.setGeneratedTitle(id, title)
    }
  }

  // ---- state helpers ----

  /** Runs the state machine; keeps `waitingKind` consistent with the new status. Throws InvalidTransition. */
  private apply(live: LiveSession, event: SessionEvent): void {
    const to = transition(live.summary.status, event)
    live.summary.status = to
    if (to !== 'waiting') live.summary.waitingKind = null
    // The `status` chat event is appended in publish(), once waitingKind is final.
  }

  private append(live: LiveSession, event: ChatEvent): void {
    if (event.type === 'assistant_message') {
      // The full message replaces the streamed deltas of the same message.
      live.events = live.events.filter(
        (e) => !((e.type === 'text_delta' || e.type === 'thinking_delta') && e.messageId === event.messageId && (e.parentToolUseId ?? null) === (event.parentToolUseId ?? null))
      )
    }
    if (event.type === 'tool_output_delta') {
      // Decision 702: a `replace` event holds the whole output kept so far (its tail): it drops the earlier events of its tool.
      const tools = this.deltaTools.get(live) ?? new Set<string>()
      this.deltaTools.set(live, tools)
      if (event.replace && tools.has(event.toolUseId)) live.events = live.events.filter((e) => !(e.type === 'tool_output_delta' && e.toolUseId === event.toolUseId))
      tools.add(event.toolUseId)
    } else if (event.type === 'tool_result' && this.deltaTools.get(live)?.delete(event.toolUseId)) {
      // The result of a Codex command replaces the output streamed while it ran, so the log holds the output once.
      live.events = live.events.filter((e) => !(e.type === 'tool_output_delta' && e.toolUseId === event.toolUseId))
    }
    // Slice 150 (rule 9, decision 1658): the log never holds two, and the next turn's message drops the old one (the smoke expects 0 after a discarded suggestion).
    if (event.type === 'prompt_suggestion' || event.type === 'user_message') live.events = live.events.filter((e) => e.type !== 'prompt_suggestion')
    live.events.push(event)
    this.safeEmit('session:event', { sessionId: live.summary.id, event })
    // Slice 97 (B3.2): what the brain shows changed: a request came or went, or a session said something new.
    if (event.type === 'permission_request' || event.type === 'permission_resolved' || (event.type === 'assistant_message' && !event.parentToolUseId && event.blocks.some((b) => b.type === 'text'))) this.brainChanged()
  }

  // ---- Agent Brain (slice 97) ----

  private brainChanged(): void {
    try {
      this.deps.brainChanged?.()
    } catch (error) {
      log('warn', 'sessions', 'brainChanged failed', { error: String(error) })
    }
  }

  /** B1.1: per live session, the last cumulative figure a runtime reported. */
  private readonly tokenCounters = new WeakMap<LiveSession, TokenCounter>()
  private counterOf(live: LiveSession): TokenCounter {
    let counter = this.tokenCounters.get(live)
    if (!counter) this.tokenCounters.set(live, (counter = new TokenCounter(this.reportedBefore(live))))
    return counter
  }

  /**
   * What a process of this session already counts in its first cumulative figure. A reopened session resumes with its own earlier total (review
   * F1); a Claude continuation forks from its source, so its figures also carry the total of the sessions it continues (F2, chain of at most 21).
   */
  private reportedBefore(live: LiveSession): number {
    let seed = live.summary.tokens ?? 0
    if (this.isCodexLive(live) || this.isCopilotLive(live)) return seed
    const seen = new Set<SessionId>([live.summary.id])
    let id = live.summary.continuedFromId
    while (id && !seen.has(id) && seen.size < 22) {
      seen.add(id)
      const source = this.deps.repository.get(id)
      seed += source?.tokens ?? 0
      id = source?.continuedFromId
    }
    return seed
  }
  /** B1.3: the `session:summary` of a token change is sent at most once per second per session (trailing); the row is written at once. */
  private readonly tokenEmitters = new WeakMap<LiveSession, BrainChangeNotifier>()

  /** B1.3: `delta > 0` only. */
  private addTokens(live: LiveSession, delta: number): void {
    if (!(delta > 0)) return
    live.summary.tokens = (live.summary.tokens ?? 0) + delta
    this.deps.repository.upsert({ ...live.summary })
    let emitter = this.tokenEmitters.get(live)
    if (!emitter) this.tokenEmitters.set(live, (emitter = createBrainChangeNotifier(() => this.safeEmit('session:summary', this.tagged({ ...live.summary })))))
    emitter.notify()
  }

  /** B3.1: the requests a live session waits on, oldest first; none for a session that is not in memory. */
  brainPending(id: SessionId): PermissionRequest[] {
    return this.sessions.has(id) ? this.broker.pending(id) : []
  }

  /** B3.1: the event log of a live session, undefined when it is not in memory. Nothing is loaded. */
  brainEvents(id: SessionId): readonly ChatEvent[] | undefined {
    return this.sessions.get(id)?.events
  }

  private notice(live: LiveSession, level: 'info' | 'warning' | 'error', text: string): void {
    this.append(live, { type: 'notice', level, text, at: this.now().toISOString() })
  }

  /** Decision 702: the tools of a session that have live output in its event log (so a result of another tool costs no pass over the log). */
  private readonly deltaTools = new WeakMap<LiveSession, Set<string>>()

  private lastPublished = new WeakMap<LiveSession, { status: SessionSummary['status']; waitingKind: WaitingKind | null }>()

  /** Writes the summary to the repository, emits it, and logs a `status` event when status or waitingKind changed. */
  private publish(live: LiveSession): void {
    const { status, waitingKind } = live.summary
    const last = this.lastPublished.get(live)
    if (!last || last.status !== status || last.waitingKind !== waitingKind) {
      this.lastPublished.set(live, { status, waitingKind })
      this.append(live, { type: 'status', status, waitingKind, at: this.now().toISOString() })
    }
    const summary = { ...live.summary }
    this.deps.repository.upsert(summary)
    this.deps.stateHistory?.observe(summary)
    this.safeEmit('session:summary', this.tagged(summary))
    // Slice 62 (B12): the turn the parent started is over, however it ended (turn end, failure, Stop, Done, handover).
    if (live.notifyParent && !isBusy(live.summary.status)) {
      live.notifyParent = false
      this.deliverToParent(live)
    }
    // Slice 121 (B8): the turn a message started or joined is over; tell the senders. Then (B7) what waited in the queue.
    if (live.notifySenders.size > 0 && !isBusy(live.summary.status)) {
      const senders = [...live.notifySenders]
      live.notifySenders.clear()
      for (const senderId of senders) this.deliverToSender(live, senderId)
    }
    // Slice 258b (B4.4): and the senders on other computers.
    if (live.notifyRemote.size > 0 && !isBusy(live.summary.status)) {
      const entries = [...live.notifyRemote]
      live.notifyRemote.clear()
      for (const entry of entries) {
        const cut = entry.lastIndexOf('\n')
        this.deliverToRemote(live, entry.slice(0, cut), entry.slice(cut + 1))
      }
    }
    this.settleMessages(live)
  }

  private safeEmit<E extends keyof DozerEvents>(event: E, payload: DozerEvents[E]): void {
    try {
      this.deps.emit(event, payload)
    } catch (error) {
      log('error', 'sessions', 'emit failed', { event, error: String(error) })
    }
  }

  private require(id: SessionId): LiveSession {
    const live = this.sessions.get(id) ?? this.rehydrate(id)
    if (!live) throw new Error(`Unknown session ${id}`)
    return live
  }

  /**
   * A session of a previous run (or finished and forgotten) lives only in the repository. Load it without a process;
   * the first `send` resumes it through `ensureRun` (`resume: true`). Its in-memory event log is gone, which the log says.
   */
  private rehydrate(id: SessionId): LiveSession | undefined {
    const stored = this.deps.repository.get(id)
    if (!stored || stored.origin !== 'dozer') return undefined
    const live: LiveSession = {
      summary: { ...stored },
      events: [],
      run: null,
      queue: new PromptQueue(),
      abort: new AbortController(),
      translateContext: createTranslateContext(),
      staleResults: 0,
      launching: undefined,
      authReported: false,
      usageNoticed: false,
      handingOver: false,
      handoverEpoch: 0,
      tasks: new TaskTracker(() => this.now()),
      tasksDirty: false,
      lastContext: null,
      notifyParent: false,
      stopped: false,
      pendingNotices: [],
      pendingMessages: [],
      notifySenders: new Set<SessionId>(),
      notifyRemote: new Set<string>(),
      chromeCheck: false,
      codex: null,
      copilot: null
    }
    this.sessions.set(id, live)
    this.lastPublished.set(live, { status: stored.status, waitingKind: stored.waitingKind })
    live.events.push({ type: 'status', status: stored.status, waitingKind: stored.waitingKind, at: this.now().toISOString() })
    if (this.isCodexLive(live)) {
      // Slice 68: its history is Codex's, not a Claude transcript. Slice 68b (B8.4): read with `thread/resume` when the session is opened;
      // a session that never sent (no thread) opens empty.
      if (stored.codexThreadId && stored.started !== false) live.codexHistoryPending = true
      return live
    }
    if (this.isCopilotLive(live)) {
      // Slice 74a: its history is Copilot's, not a Claude transcript. Slice 74b (B8.1): read with `resumeSession` and `getEvents` when the
      // session is opened; a session that never sent (no Copilot session) opens empty.
      if (stored.copilotSessionId && stored.started !== false) live.copilotHistoryPending = true
      return live
    }
    if (this.deps.loadHistory) {
      // Slice 29, B4: the earlier conversation comes from the transcript (account first, then archive).
      if (stored.started === false) {
        // Decision 76: an empty session has nothing to show. A continuation (decision 90, B7) that has not sent yet shows its source.
        if (stored.continuedFromId) {
          const source = this.deps.repository.get(stored.continuedFromId)
          live.history = this.fillHistory(live, { id: stored.continuedFromId, projectPath: stored.projectPath, accountId: source?.accountId ?? null }, true)
        }
      } else {
        live.history = this.fillHistory(live, { id, projectPath: stored.projectPath, accountId: stored.accountId, continuedFromId: stored.continuedFromId }, false)
      }
      return live
    }
    if (stored.started === false) return live // decision 76: an empty session has no earlier messages to explain
    live.events.push({
      type: 'notice',
      level: 'info',
      text: stored.status === 'done' || stored.status === 'interrupted' ? 'This session is from an earlier run. Send a message to resume it.' : 'This session is from an earlier run; its earlier messages are not shown here.',
      at: this.now().toISOString()
    })
    return live
  }

  /**
   * Slice 29, B4: puts the history of `subject` in front of `live.events` without emitting anything (the renderer reads the
   * log through `loadEvents`). Never throws; runs once per `LiveSession`.
   */
  private fillHistory(live: LiveSession, subject: HistorySubject, continuation: boolean): Promise<void> {
    const loader = this.deps.loadHistory
    if (!loader) return Promise.resolve()
    const account = this.liveAccountOf(live.summary)
    let started: Promise<HistoryLoad>
    try {
      started = loader(subject, account)
    } catch (error) {
      started = Promise.reject(error)
    }
    const task = started
      .catch((error): HistoryLoad => ({ kind: 'failed', reason: error instanceof Error ? error.message : String(error) }))
      .then((load) => {
        if (load.kind === 'failed') log('warn', 'sessions', 'history load failed', { sessionId: live.summary.id, reason: load.reason })
        if (load.kind === 'loaded' && load.subagents?.failed) log('warn', 'sessions', 'subagent history failed', { sessionId: live.summary.id, reason: load.subagents.reason })
        const fromHistory = historyEvents(load, { continuation, at: this.now().toISOString(), local: isLocalAccount(account) })
        live.fromHistory = new Set(fromHistory)
        live.events = [...fromHistory, ...live.events]
      })
    return task
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }
}
