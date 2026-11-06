import { createContext } from 'react'
import type { ChatItem } from './model'

/**
 * Slice 17c (T7-T13): a request from the Tasks section to show one tool card of this pane's chat. It travels by context because the
 * memoized `AssistantMessage` would ignore a new prop. `path` runs from the outermost ancestor down to the target; `seq` tells a new
 * request from an old one; `onArrived` clears the request once the target has scrolled itself into view.
 */
export interface ToolJump {
  path: readonly string[]
  seq: number
  onArrived: () => void
}

/** `null` for replay and fixtures, so nothing changes there. */
export const ToolJumpContext = createContext<ToolJump | null>(null)

/** The tool ids from the outermost ancestor down to `toolUseId`, or `null` when no card has it (T8). Depth-first over the assistant items and their tool blocks' children. */
export function findToolPath(items: ChatItem[], toolUseId: string): string[] | null {
  for (const item of items) {
    if (item.kind !== 'assistant') continue
    for (const block of item.blocks) {
      if (block.type !== 'tool') continue
      if (block.id === toolUseId) return [block.id]
      const inner = findToolPath(block.children, toolUseId)
      if (inner) return [block.id, ...inner]
    }
  }
  return null
}

/** `target` = the last of `path`, `ancestor` = any other in `path`, else `none`; `none` for a null jump. */
export function jumpRole(jump: ToolJump | null, blockId: string): 'none' | 'ancestor' | 'target' {
  if (!jump) return 'none'
  const index = jump.path.indexOf(blockId)
  if (index < 0) return 'none'
  return index === jump.path.length - 1 ? 'target' : 'ancestor'
}
