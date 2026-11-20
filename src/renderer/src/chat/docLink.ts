import { createContext } from 'react'
import { parsePathRef } from '../../../shared/chatPaths'
import type { PathRef } from '../../../shared/chatPaths'

/**
 * Slice 91b (B6, P6): set by the Files tab around its Markdown preview, so a link inside a previewed file opens in the same panel.
 * `fileDir` is the folder of the previewed file; relative targets are taken against it.
 */
export const DocLinkContext = createContext<{ fileDir: string; open: (ref: PathRef) => void } | null>(null)

export function safeDecode(href: string): string {
  try {
    return decodeURI(href)
  } catch {
    return href
  }
}

/**
 * The path a chat link target names. A `file:` href goes to `parsePathRef` raw, because `parseFileUrl` decodes it itself and a second
 * decode would turn `%2520` into a space (B6.4); every other target is decoded once, as before.
 */
export function pathRefOfHref(href: string): PathRef | null {
  return parsePathRef(/^file:/i.test(href) ? href : safeDecode(href))
}
