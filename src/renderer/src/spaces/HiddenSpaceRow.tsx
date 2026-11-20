import { useEffect, useRef, useState } from 'react'
import type { Space, SpaceDeleteState, SpaceGitCheck } from '../../../shared/contracts'
import { api } from '../lib/api'
import { errorText } from '../panel/overview/ContextRefresh'
import { UiIcon } from '../icons/UiIcon'
import { gitWarning, openSessionsHint, trashQuestion } from './deleteModel'

type Mode = { kind: 'idle' } | { kind: 'remove' } | { kind: 'trash' } | { kind: 'working'; action: 'remove' | 'trash' } | { kind: 'error'; message: string }

interface HiddenSpaceRowProps {
  space: Space
  hint: string | null
  /** Null until the states are loaded: Remove and Trash are disabled meanwhile, with their label as the tooltip. */
  state: SpaceDeleteState | null
  /** The path of the row that is in a confirm; only one row is in a confirm at a time. */
  openPath: string | null
  onOpen(path: string | null): void
  onUnhide(): void
  onRemove(): Promise<void>
  onTrash(): Promise<{ failedHistoryFiles: number }>
  onTrashed(failedHistoryFiles: number): void
}

/** Slice 90 (B10): a row under Hidden spaces: Unhide, Remove and Trash, with the confirms inline in the row. */
export function HiddenSpaceRow({ space, hint, state, openPath, onOpen, onUnhide, onRemove, onTrash, onTrashed }: HiddenSpaceRowProps): React.JSX.Element {
  const [mode, setMode] = useState<Mode>({ kind: 'idle' })
  const [git, setGit] = useState<SpaceGitCheck | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // Another row opened its confirm: this one returns to idle (unless its own action is running).
  useEffect(() => {
    if (openPath !== space.path) setMode((m) => (m.kind === 'working' ? m : { kind: 'idle' }))
  }, [openPath, space.path])

  const waiting = mode.kind === 'remove' || mode.kind === 'trash' || mode.kind === 'error'
  const cancel = (): void => {
    setMode({ kind: 'idle' })
    onOpen(null)
  }
  const cancelRef = useRef(cancel)
  cancelRef.current = cancel
  useEffect(() => {
    if (!waiting) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') cancelRef.current()
    }
    const onDown = (e: MouseEvent): void => {
      if (ref.current !== null && e.target instanceof Node && !ref.current.contains(e.target)) cancelRef.current()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousedown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousedown', onDown)
    }
  }, [waiting])

  // The git line: asked when the Trash confirm opens, only while the folder exists.
  const askGit = mode.kind === 'trash' && state?.folderExists === true
  useEffect(() => {
    if (!askGit) {
      setGit(null)
      return
    }
    let live = true
    api.sessions.spaceGitCheck(space.path).then(
      (check) => live && setGit(check),
      () => live && setGit({ kind: 'failed' })
    )
    return () => {
      live = false
    }
  }, [askGit, space.path])

  const run = (action: 'remove' | 'trash'): void => {
    setMode({ kind: 'working', action })
    const done = action === 'remove' ? onRemove().then(() => 0) : onTrash().then((r) => r.failedHistoryFiles)
    done.then(
      (failed) => {
        onOpen(null)
        if (action === 'trash') onTrashed(failed)
      },
      (e: unknown) => {
        if (mounted.current) setMode({ kind: 'error', message: errorText(e) })
      }
    )
  }
  const open = (kind: 'remove' | 'trash'): void => {
    setMode({ kind })
    onOpen(space.path)
  }

  const name = space.name
  const openHint = openSessionsHint(space.active.length)
  const title = (
    <div className="sp-name">
      <span className="sp-title">{name}</span>
      {hint !== null && <span className="sp-hint">{hint}</span>}
      {openHint !== null && <span className="sp-hint sp-open">{openHint}</span>}
    </div>
  )

  if (mode.kind === 'idle') {
    const removeBlock = state?.removeBlock ?? null
    const trashBlock = state?.trashBlock ?? null
    return (
      <div className="sp-head hidden-row" title={space.path} ref={ref}>
        {title}
        <button className="sp-act icon" aria-label="Unhide" title="Unhide" onClick={onUnhide}>
          <UiIcon name="unhide" />
        </button>
        <button className="sp-act icon" aria-label="Remove" title={removeBlock ?? 'Remove from Claunes (folder stays)'} disabled={state === null || removeBlock !== null} onClick={() => open('remove')}>
          <UiIcon name="remove" />
        </button>
        <button className="sp-act icon" aria-label="Move to Trash" title={trashBlock ?? 'Move to Trash'} disabled={state === null || trashBlock !== null} onClick={() => open('trash')}>
          <UiIcon name="trash" />
        </button>
      </div>
    )
  }

  const working = mode.kind === 'working'
  const action: 'remove' | 'trash' = mode.kind === 'working' ? mode.action : mode.kind === 'remove' ? 'remove' : 'trash'
  const warning = action === 'trash' ? gitWarning(git) : null
  return (
    <div className="sp-head hidden-row sp-confirm" title={space.path} ref={ref}>
      {mode.kind === 'error' ? (
        <>
          <div className="sp-error" role="alert">
            {mode.message}
          </div>
          <div className="sp-confirm-buttons">
            <button className="sp-act text" onClick={cancel}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="sp-confirm-text">{action === 'remove' ? `Remove ${name} from Claunes? The folder and its history stay.` : trashQuestion(name, state ?? { sessions: 0, folderExists: true })}</div>
          {warning !== null && <div className="sp-warning">{warning}</div>}
          <div className="sp-confirm-buttons">
            <button className="sp-act text" disabled={working} onClick={() => run(action)}>
              {action === 'remove' ? 'Remove' : 'Move to Trash'}
            </button>
            <button className="sp-act text" disabled={working} onClick={cancel}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  )
}
