import { createContext, useContext } from 'react'

/** Slice 221 (P1): the name of the session's agent (`Claude`, `Codex` or `Copilot`; a Local model is `Claude`). Set by `ChatPane`. */
export const AgentNameContext = createContext<string>('Claude')

export const useAgentName = (): string => useContext(AgentNameContext)
