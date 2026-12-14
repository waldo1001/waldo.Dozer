/** Slice 169 B6.2: the number formats the lenses share. */

/** Local `HH:MM`, 24 hours, zero-padded. */
export function clock(ms: number): string {
  const d = new Date(ms)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** Whole minutes rounded: `41m` under an hour, else `2h 05m`. */
export function duration(ms: number): string {
  const minutes = Math.max(0, Math.round(ms / 60_000))
  if (minutes < 60) return `${minutes}m`
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

/** `<n>k` in whole thousands, `<1k` below 1,000, `n/a` when the count is unknown. */
export function shortTokens(tokens: number | null): string {
  if (tokens === null || !Number.isFinite(tokens)) return 'n/a'
  return tokens < 1000 ? '<1k' : `${Math.round(tokens / 1000)}k`
}
