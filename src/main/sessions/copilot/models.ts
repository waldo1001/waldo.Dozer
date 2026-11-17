import type { Account, AccountId, ModelChoice, ModelList } from '../../../shared/contracts'
import { stopCopilotClient } from '../../copilot/client'
import type { CopilotAccountClient } from '../../copilot/connection'
import { log } from '../../platform/log'

/**
 * Slice 74b, B10 (P3, decision 714): the models of a Copilot account, with one cost word per model, from one short client (`start`,
 * `listModels`, stop), cached per account until the app quits. A running session never refreshes the list (B10.3).
 */
export const COPILOT_MODELS_TIMEOUT_MS = 20_000
export const COPILOT_MODELS_FALLBACK_NOTE = 'Copilot default (the model list could not be read)'

type CostWord = NonNullable<ModelChoice['costWord']>

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

/** Copilot's own category as the model carries it (`very_high` is `very high`); anything else is not a category. */
function categoryWord(category: unknown): CostWord | undefined {
  switch (category) {
    case 'low':
      return 'low'
    case 'medium':
      return 'medium'
    case 'high':
      return 'high'
    case 'very_high':
      return 'very high'
    default:
      return undefined
  }
}

/** The output price per billing batch. The SDK types spell it `billing.tokenPrices.outputPrice`; the runtime's wire form is `billing.token_prices.default.output_price`. */
function outputPriceOf(model: Record<string, unknown>): number | undefined {
  const billing = isObject(model['billing']) ? model['billing'] : undefined
  if (!billing) return undefined
  const prices = isObject(billing['tokenPrices']) ? billing['tokenPrices'] : isObject(billing['token_prices']) ? billing['token_prices'] : undefined
  if (!prices) return undefined
  const tier = isObject(prices['default']) ? prices['default'] : prices
  const price = tier['outputPrice'] ?? tier['output_price']
  return typeof price === 'number' && Number.isFinite(price) ? price : undefined
}

/**
 * B10.2 (P3): `auto` varies; Copilot's own category when the model has one; else the fixed bands of the output price (up to 500 low, up to 1500
 * medium, up to 3000 high, above very high), which agree with every category the probe saw; no price, no word.
 */
export function costWordOf(model: unknown): CostWord | undefined {
  if (!isObject(model)) return undefined
  if (model['id'] === 'auto') return 'varies'
  const own = categoryWord(model['modelPickerPriceCategory'] ?? model['model_picker_price_category'])
  if (own) return own
  const output = outputPriceOf(model)
  if (output === undefined) return undefined
  if (output <= 500) return 'low'
  if (output <= 1500) return 'medium'
  if (output <= 3000) return 'high'
  return 'very high'
}

const isDisabled = (model: Record<string, unknown>): boolean => isObject(model['policy']) && model['policy']['state'] === 'disabled'

function choiceOf(model: Record<string, unknown>): ModelChoice {
  const efforts = Array.isArray(model['supportedReasoningEfforts']) ? model['supportedReasoningEfforts'].filter((e): e is string => typeof e === 'string') : []
  const defaultEffort = str(model['defaultReasoningEffort'])
  const costWord = costWordOf(model)
  return {
    value: str(model['id']),
    displayName: str(model['name']) || str(model['id']),
    description: '',
    ...(efforts.length > 0 ? { efforts: efforts.map((value) => ({ value, description: '' })) } : {}),
    ...(defaultEffort !== '' ? { defaultEffort } : {}),
    ...(costWord ? { costWord } : {})
  }
}

/** `auto` first, then by name; disabled models left out. */
export function copilotModelList(raw: unknown[]): { list: ModelList; rows: Map<string, Record<string, unknown>> } {
  const rows = raw.filter(isObject).filter((model) => str(model['id']) !== '' && !isDisabled(model))
  const choices = rows.map((model): [ModelChoice, Record<string, unknown>] => [choiceOf(model), model])
  choices.sort(([a], [b]) => (a.value === 'auto' ? -1 : b.value === 'auto' ? 1 : a.displayName.localeCompare(b.displayName)))
  return { list: { models: choices.map(([choice]) => choice), source: 'sdk', note: '' }, rows: new Map(choices.map(([choice, model]) => [choice.value, model])) }
}

export function copilotModelsFallback(): ModelList {
  return { models: [], source: 'fallback', note: COPILOT_MODELS_FALLBACK_NOTE }
}

export interface CopilotModelsDeps {
  open: (account: Account) => CopilotAccountClient
}

export interface CopilotModels {
  /** The list of the account; never throws. A failure gives the fallback and is not cached. */
  list(account: Account): Promise<ModelList>
  /** B11.2: whether the model reads pictures. Only a model the list names with `vision: false` does not; an unknown model, no model or an unreadable list is `true`. */
  supportsVision(account: Account, model: string | null | undefined): Promise<boolean>
}

interface Cached {
  list: ModelList
  rows: Map<string, Record<string, unknown>>
}

export function createCopilotModels(deps: CopilotModelsDeps): CopilotModels {
  const cache = new Map<AccountId, Cached>()
  const inFlight = new Map<AccountId, Promise<Cached | null>>()

  async function read(account: Account): Promise<Cached | null> {
    let client: CopilotAccountClient | undefined
    try {
      client = deps.open(account)
      const opened = client
      let timer: ReturnType<typeof setTimeout> | undefined
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('The model list timed out')), COPILOT_MODELS_TIMEOUT_MS)
      })
      let raw: unknown[]
      try {
        // One cap for the whole read: a runtime that never starts is as bad as one that never answers.
        raw = (await Promise.race([opened.start().then(() => opened.listModels()), timeout])) as unknown[]
      } finally {
        clearTimeout(timer)
      }
      const built = copilotModelList(Array.isArray(raw) ? raw : [])
      if (built.list.models.length === 0) return null
      cache.set(account.id, built)
      return built
    } catch (error) {
      log('warn', 'copilot', 'the model list could not be read', { accountId: account.id, error: error instanceof Error ? error.message : String(error) })
      return null
    } finally {
      if (client) await stopCopilotClient(client)
    }
  }

  function load(account: Account): Promise<Cached | null> {
    const cached = cache.get(account.id)
    if (cached) return Promise.resolve(cached)
    const running = inFlight.get(account.id)
    if (running) return running
    const started = read(account).finally(() => inFlight.delete(account.id))
    inFlight.set(account.id, started)
    return started
  }

  return {
    async list(account) {
      return (await load(account))?.list ?? copilotModelsFallback()
    },
    async supportsVision(account, model) {
      if (!model) return true
      const row = (await load(account))?.rows.get(model)
      const capabilities = row && isObject(row['capabilities']) ? row['capabilities'] : undefined
      const supports = capabilities && isObject(capabilities['supports']) ? capabilities['supports'] : undefined
      return supports?.['vision'] !== false
    }
  }
}
