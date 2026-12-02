/**
 * Slice 134a (P7, decision 1557): a git remote URL as a comparable key, `host/path` in lowercase, without scheme, user, password, port,
 * a trailing `.git` or `/`. `null` for a local path, a `file:` URL, an empty or malformed value. The raw URL (it can hold a token) is never kept.
 */
export function normalizeOrigin(url: string | null): string | null {
  if (url === null) return null
  const s = url.trim()
  if (s === '') return null
  let host: string
  let path: string
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    try {
      const parsed = new URL(s)
      if (parsed.protocol === 'file:') return null
      host = parsed.hostname
      path = parsed.pathname
    } catch {
      return null
    }
  } else {
    const scp = /^(?:[^@/\s]+@)?([^:/\s]{2,}):(.+)$/.exec(s)
    if (scp === null) return null
    host = scp[1] as string
    path = scp[2] as string
  }
  path = path.replace(/^\/+/, '').replace(/\/+$/, '').replace(/\.git$/, '').replace(/\/+$/, '')
  if (host === '' || path === '') return null
  return `${host}/${path}`.toLowerCase()
}
