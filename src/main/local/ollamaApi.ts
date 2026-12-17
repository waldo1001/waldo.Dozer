import type { LocalModel, LocalModelsResult } from '../../shared/contracts'
import { normalizeBaseUrl } from './endpoint'

/**
 * Slice 186a (B3, P1, P20): the two calls Claunes makes of an Ollama server, and only to the address the user typed or stored:
 * `GET <baseUrl>/api/tags` and `POST <baseUrl>/api/show`. 5 seconds each. A redirect is never followed (`redirect: 'error'`): the token must
 * not reach any other address, so a 3xx counts as no answer. The token goes in the `Authorization` header and nowhere else:
 * no message here, and no log line anywhere in `src/main/local`, holds it.
 */
export interface OllamaDeps {
  fetch?: typeof fetch
  timeoutMs?: number
}

type Failure = Extract<LocalModelsResult, { ok: false }>

const DEFAULT_TIMEOUT_MS = 5000
const SHOW_AT_ONCE = 4

const failure = (reason: Failure['reason'], message: string): Failure => ({ ok: false, reason, message })
const BAD_ADDRESS = (): Failure => failure('bad_address', 'The address must look like http://host:port.')

export async function fetchTags(baseUrl: string, token: string, deps: OllamaDeps = {}): Promise<{ ok: true; names: string[] } | Failure> {
  let base: string
  try {
    base = normalizeBaseUrl(baseUrl)
  } catch {
    return BAD_ADDRESS()
  }
  const doFetch = deps.fetch ?? fetch
  let response: Response
  try {
    response = await doFetch(`${base}/api/tags`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS), redirect: 'error' })
  } catch {
    return failure('unreachable', `No answer from ${base} within 5 seconds.`)
  }
  if (response.status === 403) {
    return failure('forbidden_host', 'The server refused this address (HTTP 403). Use the short name or the IP address, for example http://waldomacmini2:11434.')
  }
  const notOllama = failure('not_ollama', 'This address did not answer like an Ollama server (GET /api/tags).')
  if (!response.ok) return notOllama
  try {
    const body = (await response.json()) as { models?: unknown }
    if (!Array.isArray(body.models)) return notOllama
    const names = body.models.flatMap((m) => (typeof (m as { name?: unknown })?.name === 'string' ? [(m as { name: string }).name] : []))
    return { ok: true, names }
  } catch {
    return notOllama
  }
}

/** `{ capabilities }` of one model (absent = none), or null when the call failed. */
export async function showModel(baseUrl: string, token: string, name: string, deps: OllamaDeps = {}): Promise<{ capabilities: string[] } | null> {
  const doFetch = deps.fetch ?? fetch
  try {
    const response = await doFetch(`${normalizeBaseUrl(baseUrl)}/api/show`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: name }),
      signal: AbortSignal.timeout(deps.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      redirect: 'error'
    })
    if (!response.ok) return null
    const body = (await response.json()) as { capabilities?: unknown }
    return { capabilities: Array.isArray(body.capabilities) ? body.capabilities.filter((c): c is string => typeof c === 'string') : [] }
  } catch {
    return null
  }
}

/** B3.4: the names, then `show` for each at most 4 at a time; a model whose `show` fails counts as without tools. Server order is kept. */
export async function listLocalModels(input: { baseUrl: string; token: string }, deps: OllamaDeps = {}): Promise<LocalModelsResult> {
  const tags = await fetchTags(input.baseUrl, input.token, deps)
  if (!tags.ok) return tags
  const base = normalizeBaseUrl(input.baseUrl)
  const models: LocalModel[] = tags.names.map((name) => ({ name, tools: false }))
  let next = 0
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next++
      const model = models[index]
      if (!model) return
      const shown = await showModel(base, input.token, model.name, deps)
      model.tools = shown?.capabilities.includes('tools') ?? false
    }
  }
  await Promise.all(Array.from({ length: Math.min(SHOW_AT_ONCE, models.length) }, worker))
  return { ok: true, host: new URL(base).hostname, models }
}
