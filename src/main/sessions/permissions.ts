import { randomUUID } from 'node:crypto'
import type { PermissionResult, PermissionUpdate } from '@anthropic-ai/claude-agent-sdk'
import type { PermissionAnswer, PermissionRequest, SessionId } from '../../shared/contracts'
import { isGrantableTool } from './toolGrants'

/** The part of the SDK's canUseTool options the broker reads. */
export interface AskOptions {
  signal: AbortSignal
  suggestions?: PermissionUpdate[]
  blockedPath?: string
  decisionReason?: string
  /** Slice 100 (B4): the card offers "Allow for this session" (the nested start card). */
  offersSession?: boolean
  /** Slice 111 (B4): the account label; the card offers "Always allow on <label>". Set by the manager for a connector tool on a Claude account. */
  alwaysOn?: string
  /** Slice 201: the card offers "Allow everything for this session" (a Local model account in Auto, an action Auto cannot check). */
  offersEverything?: boolean
  /** Slice 212 (B4.2): the card of an operator's start offers "Always allow for this space"; the space's name. Copied only when non-empty. */
  alwaysSpace?: string
}

/**
 * Pure. Turns the user's answer into the SDK result.
 * Decision 21: "allow for this session" forwards only suggestions whose destination is `session`;
 * nothing is ever written to user, project or local settings.
 */
export function toResult(answer: PermissionAnswer, input: Record<string, unknown>, options: { suggestions?: PermissionUpdate[] }): PermissionResult {
  switch (answer.kind) {
    case 'allow_once':
    case 'allow_space': // slice 212: the manager reads the raw answer; the CLI is told to allow this call only
    case 'allow_everything': // slice 201: the grant is Dozer's own (the manager); the CLI is told to allow this call only
      return { behavior: 'allow', updatedInput: input }
    case 'allow_session': {
      const sessionOnly = (options.suggestions ?? []).filter((update) => update.destination === 'session')
      return sessionOnly.length > 0 ? { behavior: 'allow', updatedInput: input, updatedPermissions: sessionOnly } : { behavior: 'allow', updatedInput: input }
    }
    case 'allow_always': // slice 111 (B8): the grant is Dozer's own; nothing goes to the CLI's settings
      return { behavior: 'allow', updatedInput: input }
    case 'deny':
      return { behavior: 'deny', message: answer.note ?? 'Denied by the user' }
    case 'answer':
      return { behavior: 'allow', updatedInput: answer.updatedInput }
    case 'stop': // slice 68: a Codex card's Stop; the manager reads the raw answer, this only ends the broker's wait
      return { behavior: 'deny', message: 'Stopped by the user', interrupt: true }
  }
}

interface Pending {
  request: PermissionRequest
  input: Record<string, unknown>
  suggestions: PermissionUpdate[] | undefined
  resolve(result: PermissionResult): void
  detach(): void
}

export interface PermissionBrokerHooks {
  /** A new request is waiting for the user. */
  onRequested(request: PermissionRequest): void
  /** A request went away without an answer from the user (the SDK aborted it). */
  onAborted(request: PermissionRequest): void
  now?: () => Date
}

/** Holds the permission requests and questions of all sessions until the UI answers them. */
export class PermissionBroker {
  private readonly pendingById = new Map<string, Pending>()

  constructor(private readonly hooks: PermissionBrokerHooks) {}

  ask(sessionId: SessionId, toolName: string, input: Record<string, unknown>, options: AskOptions): Promise<PermissionResult> {
    if (options.signal.aborted) return Promise.resolve({ behavior: 'deny', message: 'Cancelled' })
    const request: PermissionRequest = {
      id: randomUUID(),
      sessionId,
      toolName,
      input,
      hasSuggestions: (options.suggestions?.length ?? 0) > 0,
      blockedPath: options.blockedPath ?? null,
      decisionReason: options.decisionReason ?? null,
      createdAt: (this.hooks.now?.() ?? new Date()).toISOString(),
      ...(options.offersSession || (options.suggestions ?? []).some((u) => u.destination === 'session') || isGrantableTool(toolName) ? { offersSession: true } : {}),
      ...(options.alwaysOn ? { alwaysOn: options.alwaysOn } : {}),
      ...(options.offersEverything ? { offersEverything: true } : {}),
      ...(typeof options.alwaysSpace === 'string' && options.alwaysSpace !== '' ? { alwaysSpace: options.alwaysSpace } : {})
    }
    return new Promise<PermissionResult>((resolve) => {
      const onAbort = (): void => {
        if (!this.pendingById.delete(request.id)) return
        resolve({ behavior: 'deny', message: 'Cancelled' })
        this.hooks.onAborted(request)
      }
      options.signal.addEventListener('abort', onAbort, { once: true })
      this.pendingById.set(request.id, {
        request,
        input,
        suggestions: options.suggestions,
        resolve,
        detach: () => options.signal.removeEventListener('abort', onAbort)
      })
      this.hooks.onRequested(request)
    })
  }

  /** Resolves the SDK's pending call with the user's answer. Throws for an unknown or already answered id. */
  answer(requestId: string, answer: PermissionAnswer): PermissionRequest {
    const pending = this.pendingById.get(requestId)
    if (!pending) throw new Error(`Unknown permission request ${requestId}`)
    this.pendingById.delete(requestId)
    pending.detach()
    pending.resolve(toResult(answer, pending.input, { suggestions: pending.suggestions }))
    return pending.request
  }

  get(requestId: string): PermissionRequest | undefined {
    return this.pendingById.get(requestId)?.request
  }

  /** Pending requests of one session, oldest first. */
  pending(sessionId: SessionId): PermissionRequest[] {
    return [...this.pendingById.values()].map((p) => p.request).filter((r) => r.sessionId === sessionId)
  }

  /** Denies every pending request of a session (stop, quit, turn ended). Returns what it cancelled. */
  cancelAll(sessionId: SessionId, message: string): PermissionRequest[] {
    const cancelled: PermissionRequest[] = []
    for (const [id, pending] of [...this.pendingById]) {
      if (pending.request.sessionId !== sessionId) continue
      this.pendingById.delete(id)
      pending.detach()
      pending.resolve({ behavior: 'deny', message, interrupt: true })
      cancelled.push(pending.request)
    }
    return cancelled
  }
}
