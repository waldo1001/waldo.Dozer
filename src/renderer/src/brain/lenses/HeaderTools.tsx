import { createPortal } from 'react-dom'

/** Slice 176 B5: the header's controls of a tab (Needs me only, the zoom, 2D and 3D, the grouping) drawn into the header's own slot, or in place without one. */
export function HeaderTools({ toolsEl, children }: { toolsEl: HTMLElement | null; children: React.ReactNode }): React.JSX.Element {
  return toolsEl ? createPortal(children, toolsEl) : <>{children}</>
}
