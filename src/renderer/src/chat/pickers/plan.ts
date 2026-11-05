import type { PermissionAnswer, PermissionRequest } from '../../../../shared/contracts'
import type { ChatItem } from '../model'

export const KEEP_PLANNING_NOTE = 'The plan is not approved. Keep planning and revise it.'

/**
 * `ExitPlanModeInput` (sdk-tools.d.ts:839) declares only the deprecated `allowedPrompts` and an index signature, so a
 * plan text in the input is not guaranteed. Read `plan` when it is there (docs/SDK-FACTS.md, ExitPlanMode).
 */
export function planTextOf(input: Record<string, unknown>): string | null {
  const plan = input['plan']
  return typeof plan === 'string' && plan.trim().length > 0 ? plan : null
}

/** Approve: allow with a copy of the original input (nothing added or dropped). */
export function buildPlanApproval(input: Record<string, unknown>): PermissionAnswer {
  return { kind: 'answer', updatedInput: structuredClone(input) }
}

/** Keep planning: deny, so the model sees the note and stays in plan mode. */
export function buildKeepPlanning(feedback: string): PermissionAnswer {
  const extra = feedback.trim()
  return { kind: 'deny', note: extra ? `${KEEP_PLANNING_NOTE} Feedback: ${extra}` : KEEP_PLANNING_NOTE }
}

const PLAN_FILE = /(^|\/)plans\/[^/]+\.md$/

/**
 * The text to show on the plan card: the request's own plan, else the newest plan file Claude wrote before the
 * request (a `Write` into a `plans/` folder), else the last text of the assistant before it. Null when none.
 */
export function findPlanText(items: ChatItem[], request: PermissionRequest): string | null {
  const own = planTextOf(request.input)
  if (own !== null) return own
  const at = items.findIndex((item) => item.kind === 'permission' && item.request.id === request.id)
  const before = at >= 0 ? items.slice(0, at) : items
  let lastText: string | null = null
  for (let i = before.length - 1; i >= 0; i--) {
    const item = before[i]!
    if (item.kind !== 'assistant') continue
    for (let b = item.blocks.length - 1; b >= 0; b--) {
      const block = item.blocks[b]!
      if (block.type === 'tool' && block.name === 'Write') {
        const path = block.input['file_path']
        const content = block.input['content']
        if (typeof path === 'string' && PLAN_FILE.test(path) && typeof content === 'string' && content.trim().length > 0) return content
      }
      if (lastText === null && block.type === 'text' && block.text.trim().length > 0) lastText = block.text
    }
  }
  return lastText
}
