import { createContext, useContext } from 'react'

/**
 * Slice 128b (rule 8, decision 1510): set by `ChatPane` while the session open inline is not connected to its Mac. The value is the tooltip
 * (`Not connected to <name>.`); null means connected, and every chat outside an inline view stays null. Send, Stop and the answer buttons
 * of the cards read it; the draft is untouched.
 */
export const OfflineContext = createContext<string | null>(null)

export const useOffline = (): string | null => useContext(OfflineContext)
