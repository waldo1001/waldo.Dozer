import { needsAuthHint, type NeedsAuthHint } from '../../accounts/extensions'
import type { ConnectorView } from '../../../../shared/contracts'

/** Rows shown before "Show more". */
export const CONNECTOR_ROWS_SHOWN = 5

const ORDER: Readonly<Record<ConnectorView['state'], number>> = { 'needs-auth': 0, failed: 1, pending: 2, connected: 3, disabled: 4, not_started: 5 }

/** `needs-auth`, `failed`, `pending`, `connected`, `disabled` (then `not_started`), each by name. Returns a new array. */
export function sortConnectors(rows: readonly ConnectorView[]): ConnectorView[] {
  return [...rows].sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** P24: what a `needs-auth` server from `~/.claude` or a profile gets (not a claude.ai connector). Decision 113: no working login command exists for it. */
export const NEEDS_AUTH_FALLBACK =
  'This server asks for a login. Claunes cannot log in to it yet. A server from ~/.claude or a profile has no working login command.'

/** Slice 76b: what a `needs-auth` row of a Codex session gets: no claude.ai page and no `claude mcp` command applies to it. */
export const NEEDS_AUTH_CODEX = 'This server asks for a login. Claunes cannot log in to it yet.'

/** A claude.ai connector: its login lives on claude.ai, not on this Mac, so the browser does it. Only http(s) leaves the app (externalUrl.ts). */
export const CLAUDE_AI_CONNECTORS_URL = 'https://claude.ai/settings/connectors'

/** A `needs-auth` row of a claude.ai connector (the SDK's source `claudeai`): the row offers "Open claude.ai" next to Reconnect. */
export const isClaudeAiLogin = (row: ConnectorView): boolean => row.state === 'needs-auth' && row.source === 'claudeai'

/** The browser decides which claude.ai account it is signed in as (decision 17), so the hint names the profile's account. */
export function claudeAiHint(account: string | null): string {
  const who = account ?? "this profile's account"
  return `This claude.ai connector asks for a login. Its login lives on claude.ai: click Open claude.ai, connect it there signed in as ${who}, then click Reconnect.`
}

/**
 * The hint under a `needs-auth` row: a claude.ai connector gets `claudeAiHint`; a server added to the account gets the commands of
 * `needsAuthHint` (the text is not copied, 19c reads the same function) when the config dir is known; any other source gets the fixed text.
 * `null` for every other state. There is no Authenticate button (decision 196): claude.ai does the login, Claunes only opens the page.
 */
export function connectorHint(row: ConnectorView, configDir: string | null, account: string | null = null, codex = false): NeedsAuthHint | string | null {
  if (row.state !== 'needs-auth') return null
  if (codex) return NEEDS_AUTH_CODEX
  if (row.source === 'claudeai') return claudeAiHint(account)
  return row.source === 'this account' && configDir !== null ? needsAuthHint(configDir, row.name) : NEEDS_AUTH_FALLBACK
}

export const STATE_LABEL: Readonly<Record<ConnectorView['state'], string>> = {
  connected: 'Connected',
  failed: 'Failed',
  'needs-auth': 'Needs login',
  pending: 'Connecting',
  disabled: 'Disabled',
  not_started: 'Not started'
}

/** Reconnect is offered where the SDK can do something about it (P-4: nothing else, no Authenticate). Slice 76b (P7): never for a Codex session (no verified call). */
export const canReconnect = (row: ConnectorView, codex = false): boolean => !codex && (row.state === 'failed' || row.state === 'needs-auth')

/** Polling while a row is `pending`: every 5 s, at most 12 times. */
export const POLL_INTERVAL_MS = 5000
export const POLL_MAX = 12
