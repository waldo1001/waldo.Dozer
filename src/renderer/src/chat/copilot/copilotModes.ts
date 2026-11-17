import type { CopilotMode } from '../../../../shared/contracts'

/** Slice 74c, B12.2: what the mode menu of a Copilot session shows. A Copilot chat has no mode menu (it is read-only by the handler rules). */
export interface CopilotModeOption {
  value: CopilotMode
  label: string
  hint: string
}

export const COPILOT_MODE_OPTIONS: readonly CopilotModeOption[] = [
  { value: 'ask', label: 'Ask before changes', hint: 'Asks before every change and command. Reads in the folder are free.' },
  { value: 'acceptEdits', label: 'Accept edits', hint: 'Changes files in the folder without asking; asks for commands and anything outside.' },
  { value: 'plan', label: 'Plan', hint: 'Plans without changing anything; you approve the plan.' },
  { value: 'autopilot', label: 'Autopilot', hint: 'Works on its own in the folder; asks for anything outside it.' }
]

export function copilotModeLabel(mode: CopilotMode): string {
  return COPILOT_MODE_OPTIONS.find((o) => o.value === mode)?.label ?? mode
}

/** The entries of the menu, in the shape `ModePicker` takes (`ModeMenuEntry`): none is ever disabled. */
export function copilotModeMenu(): (CopilotModeOption & { disabled: boolean })[] {
  return COPILOT_MODE_OPTIONS.map((o) => ({ ...o, disabled: false }))
}
