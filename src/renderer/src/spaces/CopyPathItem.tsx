import { useEffect, useRef, useState } from 'react'
import { createCopyLinkController, type CopyLinkController, type CopyLinkState } from '../sessionLinks/CopyLinkItem'

export function copyPathLabel(state: CopyLinkState): string {
  return state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : 'Copy path'
}

/** Slice 54: the first item of the space menu. Writes the space's absolute path on a click, never on render. */
export function CopyPathItem({ path, onDone, write }: { path: string; onDone(): void; write?: (text: string) => Promise<void> }): React.JSX.Element {
  const [state, setState] = useState<CopyLinkState>('idle')
  const onDoneRef = useRef(onDone)
  onDoneRef.current = onDone
  const writeRef = useRef(write)
  writeRef.current = write
  const controller = useRef<CopyLinkController | null>(null)
  if (controller.current === null) {
    controller.current = createCopyLinkController({
      link: path,
      write: (text) => (writeRef.current ?? ((t: string) => navigator.clipboard.writeText(t)))(text),
      onState: setState,
      onDone: () => onDoneRef.current()
    })
  }
  useEffect(() => {
    const current = controller.current
    return () => current?.dispose()
  }, [])
  return (
    <button type="button" role="menuitem" onClick={() => void controller.current?.copy()}>
      {copyPathLabel(state)}
    </button>
  )
}
