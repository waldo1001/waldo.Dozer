/** Slice 129 (P5): a drive path (C:\, c:/) or a UNC path (\\server). Only these split on backslashes too. */
export function isWindowsPath(path: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')
}

/** Slice 129: the last segment of a folder path, as Finder shows it. A drive root or '/' comes back unchanged (P6). */
export function folderName(path: string): string {
  const windows = isWindowsPath(path)
  const parts = path.split(windows ? /[\\/]/ : '/').filter((part) => part.length > 0)
  if (parts.length === 0) return path
  // A drive root (C:\, c:/) has the drive as its only segment: keep the path as stored.
  if (windows && parts.length === 1 && /^[A-Za-z]:$/.test(parts[0]!)) return path
  return parts[parts.length - 1]!
}
