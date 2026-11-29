import { useEffect, useRef, useState } from 'react'
import { errorText } from '../panel/overview/ContextRefresh'

export type FolderActionState = { kind: 'idle' } | { kind: 'pending' } | { kind: 'failed'; message: string }

export function folderActionLabel(label: string, state: FolderActionState): string {
  return state.kind === 'failed' ? state.message : label
}

/** Slice 89: one folder action in the space menu; closes the menu on success, shows main's text on failure. */
/** Slice 122e (P22): `disabledTitle` (not null) disables the item and becomes its tooltip: the action is not available while the window shows a host. */
export function FolderActionItem({ label, run, onDone, disabledTitle = null }: { label: string; run(): Promise<void>; onDone(): void; disabledTitle?: string | null }): React.JSX.Element {
  const [state, setState] = useState<FolderActionState>({ kind: 'idle' })
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const click = (): void => {
    if (state.kind === 'pending') return
    setState({ kind: 'pending' })
    run()
      .then(() => onDoneRef.current())
      .catch((e: unknown) => {
        if (mounted.current) setState({ kind: 'failed', message: errorText(e) })
      })
  }
  return (
    <button type="button" role="menuitem" onClick={click} disabled={disabledTitle !== null} title={disabledTitle ?? undefined}>
      {folderActionLabel(label, state)}
    </button>
  )
}
