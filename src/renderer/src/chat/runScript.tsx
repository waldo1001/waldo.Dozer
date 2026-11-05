import { createContext } from 'react'
import type { TerminalRunResult } from '../../../shared/contracts'

/** Provided by `ChatPane` when the chat can run a block (live sessions only); `null` hides every Run button. */
export const RunScriptContext = createContext<((text: string) => Promise<TerminalRunResult>) | null>(null)
/** True while the assistant message that holds the block is still streaming. */
export const StreamingContext = createContext<boolean>(false)

interface HastNode {
  type?: string
  tagName?: string
  value?: string
  properties?: { className?: unknown }
  children?: HastNode[]
}

function textOf(node: HastNode): string {
  if (node.type === 'text') return node.value ?? ''
  return (node.children ?? []).map(textOf).join('')
}

/**
 * Reads a `pre` node of react-markdown after rehype-highlight: the first child is `code` whose className holds `language-<lang>`
 * (an unlabelled block has none). Returns the lowercased language (null when unlabelled) and the source text, or null when the
 * node is not a code block.
 */
export function codeBlockOf(node: unknown): { lang: string | null; text: string } | null {
  const pre = node as HastNode | null | undefined
  const code = pre?.children?.find((child) => child.type === 'element' && child.tagName === 'code')
  if (!code) return null
  const classes = code.properties?.className
  const list = Array.isArray(classes) ? classes : typeof classes === 'string' ? classes.split(/\s+/) : []
  const entry = list.find((c): c is string => typeof c === 'string' && c.startsWith('language-'))
  return { lang: entry ? entry.slice('language-'.length).toLowerCase() : null, text: textOf(code) }
}
