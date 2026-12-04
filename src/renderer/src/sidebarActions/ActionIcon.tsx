import './sidebarActions.css'

export type ActionIconKind = 'session' | 'chat' | 'assistant'

/** Slice 51: line icons for New session (terminal window, `>_`, plus badge) and New chat (speech bubble, plus); slice 152e: the Claunes Assistant (the speech bubble with a question mark). Inline SVG like KindIcon. */
export function ActionIcon({ kind }: { kind: ActionIconKind }): React.JSX.Element {
  return (
    <svg className="action-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {kind === 'session' ? (
        <>
          <rect x="1.5" y="2.5" width="10" height="9" rx="1.5" />
          <path d="M4 5.5l2 1.5-2 1.5" />
          <path d="M7 9h2" />
          <path d="M13 9.5v5M10.5 12h5" />
        </>
      ) : kind === 'assistant' ? (
        <>
          <path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H7.5L4.5 13.5V11H4a1.5 1.5 0 0 1-1.5-1.5z" />
          <path d="M6.6 5.6a1.5 1.5 0 1 1 2.2 1.3c-.5.3-.8.6-.8 1.1" />
          <path d="M8 9.6v.1" />
        </>
      ) : (
        <>
          <path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H7.5L4.5 13.5V11H4a1.5 1.5 0 0 1-1.5-1.5z" />
          <path d="M8 4.5v4M6 6.5h4" />
        </>
      )}
    </svg>
  )
}
