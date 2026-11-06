import { createContext } from 'react'
import type { PathRef } from '../../../shared/chatPaths'

/**
 * Slice 17b: set by `ChatPane` only for a live session (`onOpenPath`), so a tool card or a path in the markdown is clickable there and
 * nowhere else (replay, fixtures, a Done session: null). A context, because the memoized `AssistantMessage` ignores new props.
 */
export const OpenPathContext = createContext<((ref: PathRef) => void) | null>(null)
