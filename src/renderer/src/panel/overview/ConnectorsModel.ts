import type { ConnectorView } from '../../../../shared/contracts'
import { COPY_LOGIN_PANEL_TEXT } from '../../accounts/copyLogin'
import { isWindowsRenderer } from '../../lib/platformKeys'

/** Rows shown before "Show more". */
export const CONNECTOR_ROWS_SHOWN = 5

const ORDER: Readonly<Record<ConnectorView['state'], number>> = { 'needs-auth': 0, failed: 1, pending: 2, connected: 3, disabled: 4, not_started: 5 }

/** `needs-auth`, `failed`, `pending`, `connected`, `disabled` (then `not_started`), each by name. Returns a new array. */
export function sortConnectors(rows: readonly ConnectorView[]): ConnectorView[] {
  return [...rows].sort((a, b) => ORDER[a.state] - ORDER[b.state] || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** Slice 96 (P11): what any other `needs-auth` row gets (source `user`, none, unknown): no sign-in route exists for it. Decision 113 still holds for a Claunes-run `mcp login`. */
export const NEEDS_AUTH_FALLBACK = 'This server asks for a login. Claunes cannot sign in to it yet.'

/** Slice 96 (P10): what a `needs-auth` plugin row gets. */
export const NEEDS_AUTH_PLUGIN = 'This server comes from a plugin. Claunes cannot sign in to it yet.'

/** Slice 96 (P7): the hint of a `needs-auth` row of this folder (source `project` or `local`), which has a Sign in button. */
export function signInHint(name: string): string {
  return `This server asks for a login. Click Sign in: the Terminal tab starts claude on this account in this folder. Type /mcp, choose ${name}, then Authenticate and finish in the browser. Type /exit, then click Reconnect.`
}

/** Slice 96 (P1): Sign in is offered on a `needs-auth` row of this folder (source `project` or `local`), never in a Codex session. */
export const canSignIn = (row: ConnectorView, codex = false): boolean => !codex && row.state === 'needs-auth' && (row.source === 'project' || row.source === 'local')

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

/** Slice 154b: the hint of a server added to the account or of the profile: the text, and under it the Copy login commands button. */
export interface CopyLoginHint {
  kind: 'copy-login'
  text: string
}

/**
 * The hint under a `needs-auth` row (slice 96, B5; slice 154b): a claude.ai connector gets `claudeAiHint`; a server of this folder (`project`, `local`) gets
 * `signInHint`; a server added to the account or of the profile (`this account`, `dynamic`) gets the Copy login commands hint on Mac, whatever the config
 * dir is (main builds the block), and `NEEDS_AUTH_FALLBACK` on Windows (part 154c); a plugin gets `NEEDS_AUTH_PLUGIN`; any other source the fixed text.
 * `null` for every other state. There is no Claunes-driven Authenticate (decision 196): the Sign in button only types `claude` in the Terminal tab.
 */
export function connectorHint(
  row: ConnectorView,
  _configDir: string | null,
  account: string | null = null,
  codex = false,
  windows: boolean = isWindowsRenderer()
): CopyLoginHint | string | null {
  if (row.state !== 'needs-auth') return null
  if (codex) return NEEDS_AUTH_CODEX
  if (row.source === 'claudeai') return claudeAiHint(account)
  if (row.source === 'project' || row.source === 'local') return signInHint(row.name)
  if (row.source === 'this account' || row.source === 'dynamic') return windows ? NEEDS_AUTH_FALLBACK : { kind: 'copy-login', text: COPY_LOGIN_PANEL_TEXT }
  if (row.source === 'plugin') return NEEDS_AUTH_PLUGIN
  return NEEDS_AUTH_FALLBACK
}

export const STATE_LABEL: Readonly<Record<ConnectorView['state'], string>> = {
  connected: 'Connected',
  failed: 'Failed',
  'needs-auth': 'Needs login',
  pending: 'Connecting',
  disabled: 'Disabled',
  not_started: 'Not started'
}

/** Reconnect is offered where the SDK can do something about it (P-4: nothing else, no Authenticate; the sign-in itself is slice 96's Sign in button). Slice 76b (P7): never for a Codex session (no verified call). */
export const canReconnect = (row: ConnectorView, codex = false): boolean => !codex && (row.state === 'failed' || row.state === 'needs-auth')

/** Polling while a row is `pending`: every 5 s, at most 12 times. */
export const POLL_INTERVAL_MS = 5000
export const POLL_MAX = 12
