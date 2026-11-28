import { useEffect } from 'react'
import { api } from '../lib/api'
import { isWindowsRenderer } from '../lib/platformKeys'
import { badgeDescription, drawBadge } from './badgeImage'

/** Slice 119b (B7): on Windows, turns the waiting count from main into the taskbar overlay. Renders nothing. */
export function TaskbarBadge(): null {
  useEffect(() => {
    if (!isWindowsRenderer()) return undefined
    return api.on('overview:waiting-count', ({ count }) => {
      void api.settings.setTaskbarBadge(count > 0 ? drawBadge(count, window.devicePixelRatio || 1) : null, badgeDescription(count)).catch(() => undefined)
    })
  }, [])
  return null
}
