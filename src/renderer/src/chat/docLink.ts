import { createContext } from 'react'
import { parseLinkTarget } from '../../../shared/chatPaths'
import type { PathRef } from '../../../shared/chatPaths'

/**
 * Slice 91b (B6, P6): set by the Files tab around its Markdown preview, so a link inside a previewed file opens in the same panel.
 * `fileDir` is the folder of the previewed file; relative targets are taken against it.
 */
export const DocLinkContext = createContext<{ fileDir: string; open: (ref: PathRef) => void } | null>(null)

/** The path a chat link target names: `parseLinkTarget`, the same rule `mentionedPaths` grants by (decision 1067, amended 2026-11-23). */
export function pathRefOfHref(href: string): PathRef | null {
  return parseLinkTarget(href)
}
