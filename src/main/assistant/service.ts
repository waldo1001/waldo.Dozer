import type { Account, AccountId, AssistantStatus, NewChatRequest, OpenAssistantRequest, OpenAssistantResult, SessionId, SessionSummary } from '../../shared/contracts'
import { isCodexAccount, isCopilotAccount } from '../../shared/provider'

/** Slice 152c (C5): which account the Assistant runs on, and which Assistant chat is the open one. */

/** The part of the session manager the service uses; the manager is reached lazily (it is built after the services). */
export interface AssistantManagerPort {
  list(): SessionSummary[]
  send(id: SessionId, text: string): Promise<void>
  startChat(request: NewChatRequest, opts: { assistant: true }): Promise<SessionSummary>
}

export interface AssistantServiceDeps {
  manager(): AssistantManagerPort
  getAccount(id: AccountId): Account | undefined
  readAccountId(): AccountId | null
  writeAccountId(id: AccountId): void
}

export interface AssistantService {
  status(): AssistantStatus
  setAccount(accountId: AccountId): AssistantStatus
  open(request: OpenAssistantRequest): Promise<OpenAssistantResult>
}

const NOT_CLAUDE = 'The Assistant runs on a Claude account.'

const activity = (s: SessionSummary): string => (s.endedAt !== null && s.endedAt > s.startedAt ? s.endedAt : s.startedAt)

export function createAssistantService(deps: AssistantServiceDeps): AssistantService {
  const usable = (id: AccountId): Account | undefined => {
    const account = deps.getAccount(id)
    return account && account.deletedAt === null && !isCodexAccount(account) && !isCopilotAccount(account) ? account : undefined
  }

  /** The open Assistant chat with the newest activity; ties by id ascending. */
  const openChat = (): SessionSummary | undefined =>
    deps
      .manager()
      .list()
      .filter((s) => s.assistant === true && s.origin === 'claunes' && s.status !== 'done')
      .sort((a, b) => (activity(a) < activity(b) ? 1 : activity(a) > activity(b) ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0]

  const status = (): AssistantStatus => {
    const stored = deps.readAccountId()
    return { accountId: stored !== null && usable(stored) ? stored : null, openId: openChat()?.id ?? null }
  }

  const setAccount = (accountId: AccountId): AssistantStatus => {
    const account = deps.getAccount(accountId)
    if (!account || account.deletedAt !== null) throw new Error('Unknown account.')
    if (isCodexAccount(account) || isCopilotAccount(account)) throw new Error(NOT_CLAUDE)
    deps.writeAccountId(accountId)
    return status()
  }

  return {
    status,
    setAccount,
    async open(request) {
      if (request.accountId !== undefined) setAccount(request.accountId)
      const existing = openChat()
      if (existing) {
        if (request.firstMessage !== undefined && existing.status === 'idle') {
          await deps.manager().send(existing.id, request.firstMessage)
          const after = deps.manager().list().find((s) => s.id === existing.id)
          return { summary: after ?? existing, sent: true }
        }
        return { summary: existing, sent: false }
      }
      const accountId = status().accountId
      if (accountId === null) throw new Error('Pick an account for the Assistant first.')
      const summary = await deps.manager().startChat({ accountId, ...(request.firstMessage !== undefined ? { firstMessage: request.firstMessage } : {}) }, { assistant: true })
      return { summary, sent: request.firstMessage !== undefined }
    }
  }
}

/** C6: `accountId` and `firstMessage` are strings when present, `firstMessage` 1 to 20,000 characters; anything else is `Invalid request.` */
export function parseOpenAssistantRequest(value: unknown): OpenAssistantRequest {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid request.')
  const v = value as Record<string, unknown>
  const request: OpenAssistantRequest = {}
  if (v['accountId'] !== undefined) {
    if (typeof v['accountId'] !== 'string') throw new Error('Invalid request.')
    request.accountId = v['accountId']
  }
  if (v['firstMessage'] !== undefined) {
    if (typeof v['firstMessage'] !== 'string' || v['firstMessage'].length < 1 || v['firstMessage'].length > 20_000) throw new Error('Invalid request.')
    request.firstMessage = v['firstMessage']
  }
  return request
}
