import type { LocalEndpoint, LocalModel } from '../../../shared/contracts'

/** Slice 186c (B9, B10): the rules of the Local model fields, as pure functions (renderer tests are tests of pure functions). */

export const DEFAULT_LOCAL_TOKEN = 'ollama'
export const DEFAULT_CONTEXT_WINDOW = 65536
export const CONTEXT_WINDOW_MIN = 4096
export const CONTEXT_WINDOW_MAX = 2000000

/** The text of the store (B2.2), so a typo is caught before the call. */
export const CONTEXT_WINDOW_ERROR = 'The context window must be between 4096 and 2000000 tokens.'

/** P19: a model without `tools` shows in the list, disabled. */
export const NO_TOOLS_TEXT = 'No tool support: Claude Code cannot use it.'

/** The hint under the Context window field: what Claude Code does with the value (docs/SDK-FACTS.md, "Context window on a custom endpoint"). */
export const CONTEXT_WINDOW_HINT = 'Claude Code starts summarizing at about 85 percent of this value; below about 20000 tokens it cannot summarize at all.'

export interface ModelRow {
  name: string
  tools: boolean
  checked: boolean
  disabled: boolean
  /** The reason a row is disabled, else null. */
  note: string | null
}

/** B9.3: one row per model in server order; a model without tools is disabled and never checked. */
export function modelRows(models: readonly LocalModel[], checked: readonly string[]): ModelRow[] {
  return models.map((model) => ({
    name: model.name,
    tools: model.tools,
    checked: model.tools && checked.includes(model.name),
    disabled: !model.tools,
    note: model.tools ? null : NO_TOOLS_TEXT
  }))
}

/** The checked names after a click on `name`, in server order. A model without tools or one the server does not list is ignored. */
export function toggleChecked(models: readonly LocalModel[], checked: readonly string[], name: string): string[] {
  const model = models.find((m) => m.name === name)
  if (!model || !model.tools) return models.filter((m) => m.tools && checked.includes(m.name)).map((m) => m.name)
  const next = checked.includes(name) ? checked.filter((n) => n !== name) : [...checked, name]
  return models.filter((m) => m.tools && next.includes(m.name)).map((m) => m.name)
}

/** B9.4: `Add 1 account`, `Add N accounts`; disabled with none checked. */
export function addButton(count: number): { text: string; disabled: boolean } {
  if (count <= 0) return { text: 'Add accounts', disabled: true }
  return { text: count === 1 ? 'Add 1 account' : `Add ${count} accounts`, disabled: false }
}

/** The context window as a number, or null when it is not an integer from 4096 to 2000000. */
export function parseContextWindow(text: string): number | null {
  const trimmed = text.trim()
  if (!/^\d+$/.test(trimmed)) return null
  const value = Number(trimmed)
  return Number.isSafeInteger(value) && value >= CONTEXT_WINDOW_MIN && value <= CONTEXT_WINDOW_MAX ? value : null
}

/** The Local fields sit inside the profile form in the inline add: Enter in a field must not submit that form. A button keeps its own Enter. */
export function enterBlocked(key: string, tagName: string): boolean {
  return key === 'Enter' && tagName !== 'BUTTON'
}

/** Get models needs an address and a token; main checks the address itself. */
export function canAskServer(address: string, token: string): boolean {
  return address.trim() !== '' && token !== ''
}

/**
 * B10.2: what an edit of the Endpoint card sends to `updateLocal`: only the fields that changed (the address trimmed). `{}` is nothing to save;
 * null is a context window that is not valid.
 */
export function localChanges(saved: LocalEndpoint, form: { address: string; token: string; contextWindow: string }): { baseUrl?: string; token?: string; contextWindow?: number } | null {
  const changes: { baseUrl?: string; token?: string; contextWindow?: number } = {}
  const address = form.address.trim()
  if (address !== saved.baseUrl) changes.baseUrl = address
  if (form.token !== saved.token) changes.token = form.token
  const windowText = form.contextWindow.trim()
  if (windowText !== String(saved.contextWindow)) {
    const value = parseContextWindow(windowText)
    if (value === null) return null
    if (value !== saved.contextWindow) changes.contextWindow = value
  }
  return changes
}
