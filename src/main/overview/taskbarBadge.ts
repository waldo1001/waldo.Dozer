import type { SessionSummary } from '../../shared/contracts'
import { waitingCount } from './dockBadge'

/** Slice 119b (B6, B8): the Windows taskbar overlay. Electron objects come in as arguments so tests run without Electron. */
const PNG_PREFIX = 'data:image/png;base64,'
const MAX_BADGE_LENGTH = 65536
const MAX_DESCRIPTION = 100

export interface TaskbarBadgeDeps {
  platform: NodeJS.Platform
  window: { setOverlayIcon(image: unknown, description: string): void } | undefined
  createFromDataURL(url: string): unknown
}

/** B8: `null` clears the overlay; a PNG data URL becomes it. Does nothing off Windows. */
export function setTaskbarBadge(png: string | null, description: string, deps: TaskbarBadgeDeps): void {
  if (deps.platform !== 'win32') return
  if (png === null) {
    deps.window?.setOverlayIcon(null, '')
    return
  }
  if (typeof png !== 'string' || !png.startsWith(PNG_PREFIX) || png.length > MAX_BADGE_LENGTH) throw new Error('Bad badge image')
  const image = deps.createFromDataURL(png)
  deps.window?.setOverlayIcon(image, String(description).slice(0, MAX_DESCRIPTION))
}

/** B6: on win32, tells the renderer the waiting count when it changed; `resend` repeats it (a window that finished loading). */
export function createWaitingCountNotifier(
  platform: NodeJS.Platform,
  emit: (count: number) => void
): { refresh(summaries: readonly SessionSummary[]): void; resend(): void } {
  let last: number | null = null
  return {
    refresh(summaries) {
      if (platform !== 'win32') return
      const count = waitingCount(summaries)
      if (count === last) return
      last = count
      emit(count)
    },
    resend() {
      if (platform !== 'win32' || last === null) return
      emit(last)
    }
  }
}
