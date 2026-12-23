import type { CopilotMode } from '../../../shared/contracts'
import { answerLinkCall, linkToolSpecs, type CodexLinks, type DynamicToolAnswer } from '../codex/linkTools'

/**
 * Slice 83a, B2 and B3.1 (decisions 640, 818 to 827; P1, P2, P3, P13): Dozer' session link tools for a Copilot session, as SDK `tools` of
 * `createSession` and `resumeSession` (`SessionConfigBase.tools`, SDK 1.0.34 types: `Tool { name, description, parameters, skipPermission, handler }`;
 * the SDK runs the handler in the main process when the runtime asks for the tool). [Not verified live: a call of a custom tool was never seen.]
 * Pure: the service behind it is the `CodexLinks` the manager builds (nothing in it is Codex specific) and the instruction text is Codex' too.
 */
export type CopilotLinks = CodexLinks

export type CopilotToolResult = { textResultForLlm: string; resultType: 'success' } | { textResultForLlm: string; resultType: 'failure'; error: string }

export interface CopilotTool {
  name: string
  description: string
  parameters: Record<string, unknown>
  skipPermission: true
  handler: (args: unknown, invocation: { signal?: AbortSignal }) => Promise<CopilotToolResult>
}

export const LINK_TOOLS_OFF_NOTICE = "Copilot could not load Dozer' session tools; links from this session are off."

/** B2.3: the answer of 78a's `answerToolCall` as the SDK's tool result. */
export function toToolResult(answer: DynamicToolAnswer): CopilotToolResult {
  const textResultForLlm = answer.contentItems.map((item) => item.text).join('\n')
  return answer.success ? { textResultForLlm, resultType: 'success' } : { textResultForLlm, resultType: 'failure', error: textResultForLlm }
}

/** B2.4 (P13): the call ends with the runner (Stop, close, the end of the runtime) and with the SDK's own signal. */
function signalOf(runner: AbortSignal, invocation: AbortSignal | undefined): AbortSignal {
  return invocation ? AbortSignal.any([runner, invocation]) : runner
}

/** B2.2: one tool per spec of 78a, with `skipPermission` (P2) and no `defer`: the SDK default, as decision 387. */
export function copilotLinkTools(links: CopilotLinks, runnerSignal: () => AbortSignal): CopilotTool[] {
  return linkToolSpecs({ nest: links.nest, message: links.message, ...(links.schedule ? { schedule: links.schedule } : {}), ...(links.extra ? { extra: links.extra } : {}), provider: 'copilot' }).map((spec) => ({
    name: spec.name,
    description: spec.description,
    parameters: spec.inputSchema as Record<string, unknown>,
    skipPermission: true as const,
    handler: async (args, invocation) => {
      const answer = await answerLinkCall({ tool: spec.name, arguments: args }, links, signalOf(runnerSignal(), invocation?.signal))
      return toToolResult(answer)
    }
  }))
}

/** The words of a Copilot mode in the start card (the labels of the mode menu; the main process cannot import the renderer's). */
export function copilotModeWords(mode: CopilotMode | null | undefined): string {
  switch (mode) {
    case 'acceptEdits':
      return 'Accept edits'
    case 'plan':
      return 'Plan'
    case 'autopilot':
      return 'Autopilot'
    default:
      return 'Ask before changes'
  }
}
