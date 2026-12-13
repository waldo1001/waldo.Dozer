import './icons.css'

export type UiIconName = 'unhide' | 'remove' | 'trash' | 'back' | 'open' | 'reveal' | 'source' | 'refresh' | 'vscode' | 'edit' | 'done' | 'handover' | 'panel' | 'sidebar' | 'forward'

const SHAPES: Record<UiIconName, React.JSX.Element> = {
  unhide: (
    <>
      <path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  remove: <path d="M4 4l8 8M12 4l-8 8" />,
  trash: <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.8 6.5v4.5M9.2 6.5v4.5" />,
  back: <path d="M13 8H3M7.5 3.5L3 8l4.5 4.5" />,
  forward: <path d="M3 8h10M8.5 3.5L13 8l-4.5 4.5" />,
  open: <path d="M12.5 9v3.5a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1H7M10 2.5h3.5V6M13.5 2.5L8 8" />,
  reveal: (
    <>
      <path d="M1.5 12V4a1 1 0 0 1 1-1h3.5l1.5 1.5h6a1 1 0 0 1 1 1V7" />
      <path d="M1.5 12a1 1 0 0 0 1 1h4.5" />
      <circle cx="11" cy="11" r="2.3" />
      <path d="M12.7 12.7l1.8 1.8" />
    </>
  ),
  source: <path d="M5 4.5L1.5 8 5 11.5M11 4.5L14.5 8 11 11.5M9.2 3l-2.4 10" />,
  refresh: (
    <>
      <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9" />
      <path d="M12.5 1.5v3h-3" />
    </>
  ),
  done: (
    <>
      <circle cx="8" cy="8" r="6" />
      <path d="M5.3 8.2l1.9 1.9 3.6-3.8" />
    </>
  ),
  handover: <path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13" />,
  panel: (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
      <path d="M10 2.5v11" />
    </>
  ),
  sidebar: (
    <>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1.5" />
      <path d="M6 2.5v11" />
    </>
  ),
  edit: <path d="M10.5 2.5l3 3L5.5 13.5h-3v-3l8-8zM9 4l3 3" />,
  vscode: (
    <>
      <path d="M11 1.8l3 1.4v9.6l-3 1.4L4.2 8 11 1.8z" />
      <path d="M11 1.8v12.4" />
      <path d="M2 5.6l9 7.6M2 10.4l9-7.6" />
    </>
  )
}

/** Slice 93a: line icons for text buttons (hidden space rows, the right panel, Refresh). Inline SVG like ActionIcon; the button carries the label and tooltip. */
export function UiIcon({ name, spin }: { name: UiIconName; spin?: boolean }): React.JSX.Element {
  return (
    <svg className={spin === true ? 'ui-icon ui-icon-spin' : 'ui-icon'} width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {SHAPES[name]}
    </svg>
  )
}
