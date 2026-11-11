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

/**
 * Slice 64 (B1, B2, decisions 618-622): what the model of a real session is told in the `claunes-links` server instructions when it has no Chrome
 * tools. `off`: the profile's switch is off; `skipped`: it is on, but this copy is not the installed app (slice 63, B4).
 */
export type ChromeNote = 'off' | 'skipped'

export const CHROME_OFF_NOTE =
  'Claude in Chrome is off for the profile of this session, so it has no mcp__claude-in-chrome__* browser tools. When a task needs the browser, tell the user that the switch Claude in Chrome in the profile form turns it on for sessions started after that, nested sessions included. Do not start claude --chrome or another browser bridge from Bash on your own: it runs outside the approval cards of Claunes. Do it only when the user asks for it.'

export const CHROME_SKIPPED_NOTE =
  'Claude in Chrome is on for the profile of this session, but this copy of Claunes is not the app in /Applications and started the session without it, so it has no mcp__claude-in-chrome__* browser tools. When a task needs the browser, tell the user. Do not start claude --chrome or another browser bridge from Bash on your own: it runs outside the approval cards of Claunes. Do it only when the user asks for it.'

/** B1: a chat gets no note, and neither does a session with Chrome on. */
export function chromeNote(chat: boolean, launch: ChromeLaunch): ChromeNote | undefined {
  return chat || launch === 'on' ? undefined : launch
}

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

/** B5 (P10, decision 616): the chat notice. No account is named: the M1 probe showed a second account also got working Chrome tools. */
export function chromeNotConnectedText(): string {
  return 'Claude in Chrome is on for this profile, but Chrome is not connected to this session. Open Chrome with the Claude extension. Connectors in the right panel shows its state.'
}
