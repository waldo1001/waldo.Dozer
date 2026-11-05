/** "0.4s", "12s", "2m 05s". */
export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, ms / 1000).toFixed(1)}s`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`
}

/** Dollars with cents, "<$0.01" for tiny amounts, "" for zero. */
export function formatCost(usd: number): string {
  if (usd <= 0) return ''
  return usd < 0.01 ? '<$0.01' : '$' + usd.toFixed(2)
}

/** "812 B", "3.4 KB", "1.2 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
