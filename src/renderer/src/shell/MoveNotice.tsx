import { useEffect, useMemo, useState } from 'react'
import { api } from '../lib/api'
import { isWindowsRenderer } from '../lib/platformKeys'
import { useRemote } from '../remote/useRemote'
import { MoveNoticeView, moveNoticeActions } from './MoveNoticeView'

/** Slice 190e (P9): asks `app.moveNotice()` once at mount and shows the notice while `moved.json` says it was not dismissed. */
export function MoveNotice(): React.JSX.Element | null {
  const { status: remote } = useRemote()
  const [show, setShow] = useState(false)
  useEffect(() => {
    let current = true
    api.app
      .moveNotice()
      .then((answer) => {
        if (current) setShow(answer.show)
      })
      .catch((e: unknown) => console.error('app.moveNotice failed', e))
    return () => {
      current = false
    }
  }, [])
  const actions = useMemo(() => moveNoticeActions({ hide: () => setShow(false), log: (e) => console.error('move notice', e) }), [])
  return <MoveNoticeView show={show} windows={isWindowsRenderer()} showsHost={remote.showsHost} onDismiss={() => void actions.dismiss()} />
}
