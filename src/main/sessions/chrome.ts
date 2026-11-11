import type { McpServerStatus } from '@anthropic-ai/claude-agent-sdk'

/**
 * Slice 63 (decisions 606-615): Claude in Chrome for the sessions of a profile. Pure helpers; `manager.ts` `launch()` and `onTurnResult`
 * use them. The flag is the CLI's own `--chrome` (docs/SDK-FACTS.md, "Claude in Chrome"): the SDK has no option for it, so it goes in
 * `extraArgs` as a bare flag. It carries no secret (decision 80).
 */

/** The MCP server the CLI registers for the extension's tools (`mcp__claude-in-chrome__*`). */
export const CHROME_SERVER = 'claude-in-chrome'

/** B4 (P5, P10): shown once per launch when the switch is on and this copy is not the app in /Applications. */
export const CHROME_SKIPPED_TEXT = 'Claude in Chrome is on for this profile, but only the app in /Applications starts sessions with it. This copy left it off.'

export type ChromeLaunch = 'off' | 'on' | 'skipped'

/** B2, B4: a chat never gets `--chrome`; a real session gets it when its profile has the switch on and this is the installed app. */
export function chromeLaunch(input: { chat: boolean; chromeEnabled: boolean; allowed: boolean }): ChromeLaunch {
  if (input.chat || !input.chromeEnabled) return 'off'
  return input.allowed ? 'on' : 'skipped'
}

/** B1: `--chrome` next to what is already in `extraArgs` (the `mcp-config` path stays, the order of the keys stays). Never changes its input. */
export function withChrome(extraArgs: Record<string, string | null> | undefined): Record<string, string | null> {
  return { ...(extraArgs ?? {}), chrome: null }
}

/** B5 (P9): true when the extension's server is missing or anything but `connected` (`failed`, `needs-auth`, `pending`, `disabled`). */
export function chromeNotConnected(statuses: readonly McpServerStatus[]): boolean {
  const entry = statuses.find((s) => s.name === CHROME_SERVER)
  return entry === undefined || entry.status !== 'connected'
}

/** B5 (P10): the chat notice; `email` is the account's last known email, `this account` when none is known. */
export function chromeNotConnectedText(email: string | null): string {
  return `Claude in Chrome is on for this profile, but Chrome is not connected to this session. Open Chrome with the Claude extension signed in to ${email ?? 'this account'}. Connectors in the right panel shows its state.`
}
