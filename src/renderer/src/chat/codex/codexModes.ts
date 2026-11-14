import type { CodexMode } from '../../../../shared/contracts'

/** Slice 68c, B12.2 (P17): what the mode menu of a Codex session shows. The hints say what the mode allows; commands never reach the network (P2). */
export interface CodexModeOption {
  value: CodexMode
  label: string
  hint: string
}

export const CODEX_MODE_OPTIONS: readonly CodexModeOption[] = [
  { value: 'workspace', label: 'Edit in folder', hint: 'Edits files in the project, asks for anything else. Commands have no network.' },
  { value: 'readOnly', label: 'Ask before every change', hint: 'Read only: asks before any change. Commands have no network.' },
  { value: 'plan', label: 'Plan', hint: 'Plans without changing anything; Codex may ask you questions.' }
]

export function codexModeLabel(mode: CodexMode): string {
  return CODEX_MODE_OPTIONS.find((o) => o.value === mode)?.label ?? mode
}

/** The entries of the menu, in the shape `ModePicker` takes (`ModeMenuEntry`): none is ever disabled. */
export function codexModeMenu(): (CodexModeOption & { disabled: boolean })[] {
  return CODEX_MODE_OPTIONS.map((o) => ({ ...o, disabled: false }))
}
