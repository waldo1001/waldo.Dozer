import { useEffect } from 'react'

/** A modal sheet: dimmed backdrop, Escape and a backdrop click close it. Content decides its own buttons. */
export function Sheet({ title, onClose, children, wide }: { title: string; onClose(): void; children: React.ReactNode; wide?: boolean }): React.JSX.Element {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="sheet-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className={wide ? 'sheet wide' : 'sheet'} role="dialog" aria-modal="true" aria-label={title}>
        <h2 className="sheet-title">{title}</h2>
        {children}
      </div>
    </div>
  )
}
