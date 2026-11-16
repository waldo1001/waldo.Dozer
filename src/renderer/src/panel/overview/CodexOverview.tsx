import type { CodexMode } from '../../../../shared/contracts'
import { codexModeLabel } from '../../chat/codex/codexModes'

/**
 * Slice 76b (B4.2, P8): what the Overview of a Codex session adds to the Environment block. Context and Connectors are the Claude components
 * (Connectors without Reconnect, see `ConnectorsModel`); the rest of the block is the Claude one.
 *
 * `Model <model> · <effort or 'default effort'> · <Codex mode label>`; no model chosen reads `default model` (Codex picks its own); a session
 * without a stored mode is in `workspace`, as the mode menu shows it.
 */
export function codexModelLine(model: string | null | undefined, effort: string | null | undefined, mode: CodexMode | null | undefined): string {
  return `Model ${model ?? 'default model'} · ${effort ?? 'default effort'} · ${codexModeLabel(mode ?? 'workspace')}`
}

export function CodexModelLine({ model, effort, mode }: { model: string | null | undefined; effort: string | null | undefined; mode: CodexMode | null | undefined }): React.JSX.Element {
  return <p className="po-model-line">{codexModelLine(model, effort, mode)}</p>
}
