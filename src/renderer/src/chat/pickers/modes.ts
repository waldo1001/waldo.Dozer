import { PERMISSION_MODES, type PermissionMode } from '../../../../shared/contracts'

/** What the mode picker shows. `bypassPermissions` is deliberately absent (docs/SDK-FACTS.md: Claunes never offers it). */
export interface ModeOption {
  value: PermissionMode
  label: string
  hint: string
}

const LABELS: Record<PermissionMode, string> = {
  default: 'Ask',
  acceptEdits: 'Accept edits',
  plan: 'Plan',
  auto: 'Auto',
  dontAsk: "Don't ask",
  bypassPermissions: 'Bypass permissions'
}

const HINTS: Record<PermissionMode, string> = {
  default: 'Ask before edits and commands',
  acceptEdits: 'Accept file edits, ask for commands',
  plan: 'Plan first, change nothing until you approve the plan',
  auto: 'A classifier approves or denies each call, and asks when it cannot decide',
  dontAsk: "Don't ask: deny what is not already allowed",
  bypassPermissions: 'Not offered by Claunes'
}

export const MODE_OPTIONS: readonly ModeOption[] = (['default', 'acceptEdits', 'plan', 'auto', 'dontAsk'] as const).map((value) => ({
  value,
  label: LABELS[value],
  hint: HINTS[value]
}))

export function isOfferedMode(mode: PermissionMode): boolean {
  return MODE_OPTIONS.some((o) => o.value === mode)
}

export function modeLabel(mode: PermissionMode): string {
  return LABELS[mode]
}

export interface ModeMenuEntry extends ModeOption {
  disabled: boolean
}

/** The menu entries for a session in `current`. A mode that is not offered (an old session) stays visible, disabled. */
export function modeOptions(current: PermissionMode): ModeMenuEntry[] {
  const entries: ModeMenuEntry[] = MODE_OPTIONS.map((o) => ({ ...o, disabled: false }))
  if (!isOfferedMode(current) && (PERMISSION_MODES as readonly string[]).includes(current)) {
    entries.push({ value: current, label: LABELS[current], hint: HINTS[current], disabled: true })
  }
  return entries
}
