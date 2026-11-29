import { useCallback, useEffect, useState } from 'react'
import { draftStore } from '../drafts'
import { PICTURE_GONE, boxSize, captionOf, loadPicture, pictureActions, pictureDeps, pictureCache, pictureOffTitles, sizeLine, type PictureItem } from './pictureView'
import './picture.css'

/** Read when used, not at import: this file is rendered in tests and replays where the bridge does not exist (`window.claunes` is the same object as `api`). */
const sessions = (): Window['claunes']['sessions'] => window.claunes.sessions

export type PictureState = { kind: 'loading' } | { kind: 'ready'; dataUrl: string } | { kind: 'error' }

interface CardProps {
  item: PictureItem
  state: PictureState
  /** A short result line under the buttons (`Added to the next message.`, a problem), or null. */
  note: string | null
  onOpen: () => void
  onReveal: () => void
  onSave: () => void
  onUse: () => void
  /** Slice 77b: an archive replay has no next message to add the picture to: no "Use in next message". */
  replay?: boolean
  /** Slice 122e (P22): the tooltip that disables Reveal and Use while the window shows a host; null: enabled. */
  offTitle?: string | null
}

/** Slice 75b (B4.2, B4.3): the card as plain props, so a static render can show every state. */
export function PictureCard({ item, state, note, onOpen, onReveal, onSave, onUse, replay = false, offTitle = null }: CardProps): React.JSX.Element {
  const caption = captionOf(item.prompt)
  const box = boxSize(item.width, item.height)
  return (
    <figure className="codex-picture">
      {state.kind === 'ready' ? (
        <button type="button" className="codex-picture-open" onClick={onOpen} title="Show full size" aria-label="Show the picture full size">
          <img className="codex-picture-img" src={state.dataUrl} alt={item.prompt ?? `A picture ${item.maker ?? 'Codex'} made`} />
        </button>
      ) : state.kind === 'loading' ? (
        <div className="codex-picture-box" style={{ width: box.width, height: box.height }}>
          Loading picture...
        </div>
      ) : (
        <div className="codex-picture-gone">{PICTURE_GONE}</div>
      )}
      {caption && (
        <figcaption className="codex-picture-caption" title={caption.title}>
          {caption.text}
        </figcaption>
      )}
      <div className="codex-picture-meta">{sizeLine(item.width, item.height, item.bytes)}</div>
      <div className="codex-picture-actions">
        <button type="button" className="btn" onClick={onReveal} disabled={offTitle !== null} title={offTitle ?? undefined}>
          Reveal in Finder
        </button>
        <button type="button" className="btn" onClick={onSave}>
          Save as...
        </button>
        {!replay && (
          <button type="button" className="btn" onClick={onUse} disabled={offTitle !== null} title={offTitle ?? undefined}>
            Use in next message
          </button>
        )}
      </div>
      {note && <div className="codex-picture-note">{note}</div>}
    </figure>
  )
}

/** B4.4 (P7): the picture full size over the window; Escape, a click outside or Close shuts it. */
function Overlay({ dataUrl, alt, onClose }: { dataUrl: string; alt: string; onClose: () => void }): React.JSX.Element {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="codex-picture-overlay" role="dialog" aria-label="Picture" onClick={onClose}>
      <img className="codex-picture-full" src={dataUrl} alt={alt} onClick={(event) => event.stopPropagation()} />
      <button type="button" className="btn codex-picture-close" onClick={onClose}>
        Close
      </button>
    </div>
  )
}

/**
 * Slice 75b: a picture Codex made. `sessionId` is null where the session is not live (an archive replay, a fixture): the bytes cannot be
 * asked for there, so the card says the picture is gone and the buttons only report that.
 */
export function CodexPicture({ item, sessionId, replay = false }: { item: PictureItem; sessionId: string | null; replay?: boolean }): React.JSX.Element {
  const key = `${sessionId ?? ''}:${item.itemId}`
  const [state, setState] = useState<PictureState>(() => {
    const hit = sessionId === null ? undefined : pictureCache.get(key)
    return hit ? { kind: 'ready', dataUrl: hit.dataUrl } : sessionId === null ? { kind: 'error' } : { kind: 'loading' }
  })
  const [note, setNote] = useState<string | null>(null)
  const [enlarged, setEnlarged] = useState(false)
  // Slice 122e (P22): not `useRemote()`: that module needs the bridge at import, and this file is rendered where there is none. Read in an effect.
  const [off, setOff] = useState<string | null>(null)
  useEffect(() => {
    const bridge = (window as { claunes?: Window['claunes'] }).claunes
    if (!bridge) return
    let alive = true
    const show = (status: Parameters<typeof pictureOffTitles>[0]): void => {
      if (alive) setOff(pictureOffTitles(status).reveal)
    }
    void bridge.remote.status().then(show, () => undefined)
    const stop = bridge.on('remote:status', show)
    return () => {
      alive = false
      stop()
    }
  }, [])

  useEffect(() => {
    if (sessionId === null) return
    let alive = true
    loadPicture(pictureCache, key, () => sessions().picture(sessionId, item.itemId)).then(
      (data) => alive && setState({ kind: 'ready', dataUrl: data.dataUrl }),
      () => alive && setState({ kind: 'error' })
    )
    return () => {
      alive = false
    }
  }, [key, sessionId, item.itemId])

  const run = useCallback(
    (pick: (actions: ReturnType<typeof pictureActions>) => Promise<string | null>): void => {
      if (sessionId === null) {
        setNote(PICTURE_GONE)
        return
      }
      void pick(pictureActions(sessionId, item.itemId, pictureDeps(sessions, (key, incoming) => draftStore.addAttachments(key, incoming)))).then(setNote)
    },
    [sessionId, item.itemId]
  )
  const close = useCallback(() => setEnlarged(false), [])

  return (
    <>
      <PictureCard
        item={item}
        state={state}
        note={note}
        onOpen={() => setEnlarged(true)}
        onReveal={() => run((actions) => actions.reveal())}
        onSave={() => run((actions) => actions.save())}
        onUse={() => run((actions) => actions.use())}
        replay={replay}
        offTitle={off}
      />
      {enlarged && state.kind === 'ready' && <Overlay dataUrl={state.dataUrl} alt={item.prompt ?? `A picture ${item.maker ?? 'Codex'} made`} onClose={close} />}
    </>
  )
}
