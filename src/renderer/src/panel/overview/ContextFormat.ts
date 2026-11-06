/** Shared by the Context and Tasks sections (slice 17c). `< 1000` → `n`; `< 1e6` → one decimal and `k` (`12.6k`); else one decimal and `M` (`1M` when whole). */
export function formatTokens(n: number): string {
  if (n < 1000) return String(Math.round(n))
  const thousands = (n / 1000).toFixed(1)
  if (n < 1e6 && thousands !== '1000.0') return `${thousands}k`
  const millions = (n / 1e6).toFixed(1)
  return millions.endsWith('.0') ? `${millions.slice(0, -2)}M` : `${millions}M`
}
