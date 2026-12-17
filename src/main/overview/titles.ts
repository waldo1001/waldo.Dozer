import { randomUUID } from 'node:crypto'
import type { Options } from '@anthropic-ai/claude-agent-sdk'
import type { Account, AccountId, Profile, ProfileId, SessionId, SessionSummary } from '../../shared/contracts'
import { isCodexAccount, isCopilotAccount, isLocalAccount } from '../../shared/provider'
import { log } from '../platform/log'
import { SDK_DELIVERY } from '../setups/argv'
import { sessionSetupOptions } from '../setups/options'
import { defaultRunFiles, type RunFiles } from '../setups/runFiles'
import { PromptQueue, userMessage } from '../sessions/input'
import type { TurnFinishedInfo } from '../sessions/manager'
import type { SdkClient } from '../sessions/sdkClient'

/** Decision 25. The instruction is fixed by the slice spec. */
export const TITLE_INSTRUCTION = 'Reply with a 3 to 6 word title for this conversation, no quotes'
export const DEFAULT_TITLE_MODEL = 'claude-haiku-5-5'
const EXCERPT_LENGTH = 1000
const MAX_TITLE_LENGTH = 80
const TIMEOUT_MS = 60_000

const excerpt = (text: string): string => (text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH)}…` : text)

export function buildTitlePrompt(firstMessage: string, firstReply: string): string {
  return `${TITLE_INSTRUCTION}\n\nFirst message:\n${excerpt(firstMessage)}\n\nFirst reply:\n${excerpt(firstReply)}`
}

/** Decision 25: a generated title only ever replaces the first-message title; a manual rename always wins. */
export function shouldGenerateTitle(summary: Pick<SessionSummary, 'titleSource'>): boolean {
  return summary.titleSource === 'first_message'
}

/** First line of the reply without quotes, a "Title:" prefix or a trailing full stop; null when nothing is left. */
export function cleanTitle(raw: string): string | null {
  const firstLine = raw.split('\n').map((line) => line.trim()).find((line) => line.length > 0) ?? ''
  const cleaned = firstLine
    .replace(/^title\s*:\s*/i, '')
    .replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, '')
    .replace(/[.。]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned.length === 0) return null
  return cleaned.length > MAX_TITLE_LENGTH ? cleaned.slice(0, MAX_TITLE_LENGTH).trim() : cleaned
}

export interface GenerateTitleDeps {
  sdk: SdkClient
  /** What the title run reads of a profile. A chat (slice 45) has none and passes the empty form. */
  profile: Pick<Profile, 'id' | 'sharedItems' | 'telemetryEnabled' | 'defaultModel'>
  /** Decision 62: the account the title query runs under (its login and config dir). */
  account: Account
  claudePath: string
  projectPath: string
  loginShellPath?: () => Promise<string | undefined>
  timeoutMs?: number
  /** Decision 80: where the settings file of the run is written. Default: `<CLAUNES_HOME>/run`. */
  runFiles?: RunFiles
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

/** Slice 45, B8: the profile of a title run for a chat, which has none. */
const CHAT_PROFILE = { id: '', sharedItems: [], telemetryEnabled: false, defaultModel: null } as const satisfies Pick<Profile, 'id' | 'sharedItems' | 'telemetryEnabled' | 'defaultModel'>

/**
 * One SDK query under the session's own profile: a single turn, no tools, nothing persisted, so it neither shows up in
 * the profile's transcripts nor can it do anything. Never throws; failures are logged and give null.
 */
export async function generateTitle(deps: GenerateTitleDeps, firstMessage: string, firstReply: string): Promise<string | null> {
  const queue = new PromptQueue()
  let run: ReturnType<SdkClient['start']> | undefined
  let timer: NodeJS.Timeout | undefined
  const sessionId = randomUUID()
  const runFiles = deps.runFiles ?? defaultRunFiles()
  try {
    let loginShellPath: string | undefined
    try {
      loginShellPath = await deps.loginShellPath?.()
    } catch {
      loginShellPath = undefined
    }
    const options: Options = {
      cwd: deps.projectPath,
      // Decision 63: the account's env and the telemetry override only; no setup, plugin or server starts for a title.
      ...sessionSetupOptions({
        profile: deps.profile,
        account: deps.account,
        sourceDir: '',
        setupDir: '',
        base: process.env,
        loginShellPath,
        readJson: () => undefined,
        mcpConfigs: () => ({}),
        purpose: 'title',
        sessionId,
        runFiles
      }),
      pathToClaudeCodeExecutable: deps.claudePath,
      ...SDK_DELIVERY,
      maxTurns: 1,
      permissionMode: 'dontAsk',
      tools: [],
      model: deps.profile.defaultModel ?? DEFAULT_TITLE_MODEL,
      persistSession: false,
      sessionId
    }
    queue.push(userMessage(sessionId, buildTitlePrompt(firstMessage, firstReply)))
    const started = deps.sdk.start({ prompt: queue, options })
    run = started
    const collect = async (): Promise<string | null> => {
      let text = ''
      for await (const message of started.messages) {
        const m = message as unknown
        if (!isObject(m)) continue
        if (m['type'] === 'assistant' && m['parent_tool_use_id'] == null && isObject(m['message']) && Array.isArray(m['message']['content'])) {
          for (const block of m['message']['content']) {
            if (isObject(block) && block['type'] === 'text' && typeof block['text'] === 'string') text += block['text']
          }
        } else if (m['type'] === 'result') {
          return m['subtype'] === 'success' && m['is_error'] !== true ? cleanTitle(text) : null
        }
      }
      return null
    }
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), deps.timeoutMs ?? TIMEOUT_MS)
    })
    return await Promise.race([collect(), timeout])
  } catch (error) {
    log('warn', 'overview', 'title generation failed', { error: error instanceof Error ? error.message : String(error) })
    return null
  } finally {
    if (timer) clearTimeout(timer)
    queue.close()
    try {
      run?.close()
    } catch {
      // already closed
    }
    runFiles.remove(sessionId) // decision 80: the settings file of the run goes with the process
  }
}

export interface TitleServiceDeps {
  /** A function, so the dev fake SDK can be swapped in before the first session. */
  sdk(): SdkClient
  getProfile(id: ProfileId): Profile
  getAccount(id: AccountId): Account | undefined
  claudePath: string
  loginShellPath?: () => Promise<string | undefined>
  apply(id: SessionId, title: string): void
}

/** Decision 25: after the first successful turn, replace the first-message title with a generated one. */
export class TitleService {
  private readonly inFlight = new Set<SessionId>()

  constructor(private readonly deps: TitleServiceDeps) {}

  onTurnFinished(info: TurnFinishedInfo): void {
    const { summary } = info
    if (!shouldGenerateTitle(summary) || this.inFlight.has(summary.id)) return
    this.inFlight.add(summary.id)
    void (async () => {
      try {
        // Slice 45, B8: a chat (`profileId ''`) runs on its account alone, with the empty profile.
        const stored = summary.profileId === '' ? undefined : this.deps.getProfile(summary.profileId)
        const profile = stored ?? CHAT_PROFILE
        const account = this.deps.getAccount(summary.accountId ?? stored?.accountId ?? '')
        if (!account || account.deletedAt) return // no login to run the title query under: keep the first-message title
        if (isCopilotAccount(account)) return // slice 70 (B7.7), slice 74a (B9.1): no extra model call for Copilot; its own title arrives through the runner (`host.setTitle`)
        if (isLocalAccount(account)) return // slice 186b (B7.3, P14): no extra model call on a local server; the first-message title stays
        if (isCodexAccount(account)) return // slice 68 (B9.1, decision 637): no extra model call for Codex; the title stays the first message
        const title = await generateTitle(
          { sdk: this.deps.sdk(), profile, account, claudePath: this.deps.claudePath, projectPath: summary.projectPath, loginShellPath: this.deps.loginShellPath },
          info.firstMessage,
          info.firstReply
        )
        if (title) this.deps.apply(summary.id, title)
      } catch (error) {
        log('warn', 'overview', 'title service failed', { sessionId: summary.id, error: error instanceof Error ? error.message : String(error) })
      } finally {
        this.inFlight.delete(summary.id)
      }
    })()
  }
}
