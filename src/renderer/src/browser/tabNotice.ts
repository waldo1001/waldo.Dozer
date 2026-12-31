import { useEffect, useRef, useState } from 'react'
import { TAB_LIMIT } from '../../../shared/browser'

/** 255 (B1.1): fewer tabs than before and below the limit: what `+` was refused for is over. */
export function noticeOutdated(previous: number, current: number): boolean {
  return current < previous && current < TAB_LIMIT
}

/** 255 (B1.2): the notice of the tab strip of one view; it clears itself when a tab closed, whoever closed it. */
export function useTabNotice(count: number): [string | null, (message: string | null) => void] {
  const [notice, setNotice] = useState<string | null>(null)
  const previous = useRef(count)
  useEffect(() => {
    if (noticeOutdated(previous.current, count)) setNotice(null)
    previous.current = count
  }, [count])
  return [notice, setNotice]
}
