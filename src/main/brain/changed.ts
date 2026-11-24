/**
 * Slice 97a (B3.2): `brain:changed` is coalesced: the first change opens a window, every change inside it is absorbed, and the window's
 * end sends one event (trailing). Also used per session for the token emit of the manager (B1.3).
 */
export interface BrainChangeNotifier {
  notify(): void
  /** Drops a pending send (tests, shutdown). */
  cancel(): void
}

export function createBrainChangeNotifier(send: () => void, windowMs = 1000): BrainChangeNotifier {
  let timer: ReturnType<typeof setTimeout> | undefined
  return {
    notify() {
      if (timer !== undefined) return
      timer = setTimeout(() => {
        timer = undefined
        send()
      }, windowMs)
      timer.unref?.()
    },
    cancel() {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
    }
  }
}
