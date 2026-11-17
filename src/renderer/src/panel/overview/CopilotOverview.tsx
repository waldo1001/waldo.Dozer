import type { CopilotMode } from '../../../../shared/contracts'
import { COPILOT_MODE_OPTIONS } from '../../chat/copilot/copilotModes'

/**
 * Slice 81b (B5.1, P11): what the Overview of a Copilot session adds to the Environment block. Context and Connectors are the Claude components
 * (Connectors without Reconnect, as for Codex); the rest of the block is the Claude one.
 *
 * `Model <model> · <effort or 'default effort'> · <Copilot mode label>`; no model chosen reads `Copilot default` (Copilot picks its own); a session
 * without a stored mode is in `ask`, as the mode menu shows it.
 */
export function copilotModelLine(model: string | null | undefined, effort: string | null | undefined, mode: CopilotMode | null | undefined): string {
  const value = mode ?? 'ask'
  const label = COPILOT_MODE_OPTIONS.find((option) => option.value === value)?.label ?? value
  return `Model ${model ?? 'Copilot default'} · ${effort ?? 'default effort'} · ${label}`
}

export function CopilotModelLine({ model, effort, mode }: { model: string | null | undefined; effort: string | null | undefined; mode: CopilotMode | null | undefined }): React.JSX.Element {
  return <p className="po-model-line">{copilotModelLine(model, effort, mode)}</p>
}

/** Slice 81b (B5.1, P9): the foot line of the Context section; the AI credits the session used (`session.usage_checkpoint`), in credits. */
export function creditsLine(credits: number): string {
  const n = credits === 0 ? '0' : credits < 0.01 ? 'under 0.01' : credits.toFixed(2)
  return `AI credits used in this session: ${n}`
}
