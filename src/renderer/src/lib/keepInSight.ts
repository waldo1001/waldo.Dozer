/** 257 (B2.1): scrolls the first match of `selector` in `root` into sight, as little as possible. */
export function scrollIntoSight(root: HTMLElement | null, selector: string): void {
  root?.querySelector(selector)?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/** 257 (B2.1): does that every time `root` gets a size; returns the clean-up. */
export function keepInSight(root: HTMLElement | null, selector: string, Observer: typeof ResizeObserver = ResizeObserver): () => void {
  if (!root) return () => undefined
  const observer = new Observer(() => {
    if (root.clientWidth > 0) scrollIntoSight(root, selector)
  })
  observer.observe(root)
  return () => observer.disconnect()
}
