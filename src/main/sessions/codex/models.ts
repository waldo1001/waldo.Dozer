import type { Account, AccountId, ModelChoice, ModelList } from '../../../shared/contracts'
import type { CodexConnection } from '../../codex/connection'
import { codexHandshake, createRpcPeer } from '../../codex/rpc'
import { log } from '../../platform/log'
import type { ModelListResponse } from './translate'

/**
 * Slice 68b, B7.1 (P8): the models of a Codex account, with the efforts of each, from one short `codex app-server` (handshake, `model/list`,
 * stop), cached per account until the app quits. A session never refreshes the list.
 */
export const MODELS_TIMEOUT_MS = 20_000
export const MODELS_FALLBACK_NOTE = 'Codex default (the model list could not be read)'

/** `model/list` as the pickers need it: hidden models left out, the `isDefault` model first, the others in the order Codex gave. */
export function codexModelList(raw: ModelListResponse): ModelList {
  const rows = (raw.data ?? []).filter((model) => !model.hidden)
  const ordered = [...rows.filter((model) => model.isDefault), ...rows.filter((model) => !model.isDefault)]
  const models: ModelChoice[] = ordered.map((model) => ({
    value: model.id,
    displayName: model.displayName,
    description: model.description,
    efforts: (model.supportedReasoningEfforts ?? []).map((effort) => ({ value: effort.reasoningEffort, description: effort.description })),
    defaultEffort: model.defaultReasoningEffort
  }))
  return { models, source: 'sdk', note: '' }
}

export function codexModelsFallback(): ModelList {
  return { models: [], source: 'fallback', note: MODELS_FALLBACK_NOTE }
}

export interface CodexModelsDeps {
  connect: (account: Account) => CodexConnection
  /** The app version, sent as `clientInfo.version`. */
  version: string
}

export interface CodexModels {
  /** The list of the account; never throws. A failure gives the fallback and is not cached. */
  list(account: Account): Promise<ModelList>
}

export function createCodexModels(deps: CodexModelsDeps): CodexModels {
  const cache = new Map<AccountId, ModelList>()
  const inFlight = new Map<AccountId, Promise<ModelList>>()

  async function read(account: Account): Promise<ModelList> {
    let connection: CodexConnection | undefined
    try {
      connection = deps.connect(account)
      const peer = createRpcPeer(connection.transport, { defaultTimeoutMs: MODELS_TIMEOUT_MS })
      await codexHandshake(peer, { version: deps.version, experimentalApi: true })
      const raw = await peer.request<ModelListResponse>('model/list', {}, { timeoutMs: MODELS_TIMEOUT_MS })
      const list = codexModelList(raw)
      if (list.models.length === 0) return codexModelsFallback()
      cache.set(account.id, list)
      return list
    } catch (error) {
      log('warn', 'codex', 'the model list could not be read', { accountId: account.id, error: error instanceof Error ? error.message : String(error) })
      return codexModelsFallback()
    } finally {
      await connection?.stop().catch((error: unknown) => log('warn', 'codex', 'stopping the model-list app-server failed', { error: String(error) }))
    }
  }

  return {
    list(account) {
      const cached = cache.get(account.id)
      if (cached) return Promise.resolve(cached)
      const running = inFlight.get(account.id)
      if (running) return running
      const started = read(account).finally(() => inFlight.delete(account.id))
      inFlight.set(account.id, started)
      return started
    }
  }
}
