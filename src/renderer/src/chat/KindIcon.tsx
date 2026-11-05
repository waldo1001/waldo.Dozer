import type { AttachmentKind } from '../../../shared/contracts'

/** Small line icons for the kind of an attached file (and the paperclip). 16px, stroke follows the text colour. */
const PATHS: Record<AttachmentKind, React.JSX.Element> = {
  image: (
    <>
      <rect x="2.5" y="3" width="11" height="10" rx="1.8" />
      <circle cx="6" cy="6.5" r="1.1" />
      <path d="M3 11.5l3.2-3 2.3 2 1.7-1.5 3 2.5" />
    </>
  ),
  pdf: (
    <>
      <path d="M4 1.8h5l3 3v8.4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1z" />
      <path d="M9 1.8v3h3" />
      <path d="M5.5 9.5h5M5.5 11.5h3" />
    </>
  ),
  text: (
    <>
      <path d="M4 1.8h5l3 3v8.4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1z" />
      <path d="M9 1.8v3h3" />
      <path d="M5.5 7.5h5M5.5 9.5h5M5.5 11.5h3" />
    </>
  ),
  other: (
    <>
      <path d="M4 1.8h5l3 3v8.4a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1z" />
      <path d="M9 1.8v3h3" />
    </>
  )
}

export function KindIcon({ kind }: { kind: AttachmentKind }): React.JSX.Element {
  return (
    <svg className="kind-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[kind]}
    </svg>
  )
}

export function PaperclipIcon(): React.JSX.Element {
  return (
    <svg width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13 7.3l-4.9 4.9a3 3 0 0 1-4.2-4.2l5.2-5.2a2 2 0 0 1 2.8 2.8L6.7 10.7a1 1 0 0 1-1.4-1.4l4.6-4.6" />
    </svg>
  )
}
