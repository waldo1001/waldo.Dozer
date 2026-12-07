/** Slice 155 (B5.5): the way from a saved profile to the open pages, without importing Electron or making the browser module. */

let refresher: (() => Promise<void>) | null = null

/** `instance.ts` sets it when it creates the pages; null removes it. */
export function setAppearanceRefresher(fn: (() => Promise<void>) | null): void {
  refresher = fn
}

/** Asks the open pages to take the appearance of their profile now. Never rejects; resolves at once when no page module exists. */
export async function refreshBrowserAppearance(): Promise<void> {
  if (refresher === null) return
  try {
    await refresher()
  } catch {
    // a failed refresh is not the caller's problem; the next one tries again
  }
}
