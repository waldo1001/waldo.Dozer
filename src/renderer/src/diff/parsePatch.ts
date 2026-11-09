/** Slice 57b (B15): a file's patch as numbered lines, and the side-by-side pairing. The view never parses in JSX. */
export interface DiffLine {
  kind: 'hunk' | 'ctx' | 'add' | 'del'
  /** The line without its leading marker (`+`, `-`, space); the whole `@@ … @@` line for a hunk. */
  text: string
  old: number | null
  new: number | null
}

/** Lines of the patch from its first `@@` line. `\ No newline at end of file` markers are dropped. */
export function parsePatch(patch: string): DiffLine[] {
  const lines: DiffLine[] = []
  let oldNo = 0
  let newNo = 0
  let inHunk = false
  const raw = patch.split('\n')
  if (raw[raw.length - 1] === '') raw.pop()
  for (const line of raw) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (header) {
      inHunk = true
      oldNo = Number(header[1])
      newNo = Number(header[2])
      lines.push({ kind: 'hunk', text: line, old: null, new: null })
    } else if (!inHunk || line.startsWith('\\')) {
      continue
    } else if (line.startsWith('+')) {
      lines.push({ kind: 'add', text: line.slice(1), old: null, new: newNo++ })
    } else if (line.startsWith('-')) {
      lines.push({ kind: 'del', text: line.slice(1), old: oldNo++, new: null })
    } else {
      lines.push({ kind: 'ctx', text: line.slice(1), old: oldNo++, new: newNo++ })
    }
  }
  return lines
}

/** Side by side: per hunk, context lines pair with themselves; the k-th del pairs with the k-th add; the shorter side gets null. A hunk row pairs with itself. */
export function pairRows(lines: DiffLine[]): Array<[DiffLine | null, DiffLine | null]> {
  const rows: Array<[DiffLine | null, DiffLine | null]> = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i] as DiffLine
    if (line.kind === 'hunk' || line.kind === 'ctx') {
      rows.push([line, line])
      i++
      continue
    }
    const dels: DiffLine[] = []
    const adds: DiffLine[] = []
    while (i < lines.length && (lines[i] as DiffLine).kind === 'del') dels.push(lines[i++] as DiffLine)
    while (i < lines.length && (lines[i] as DiffLine).kind === 'add') adds.push(lines[i++] as DiffLine)
    for (let k = 0; k < Math.max(dels.length, adds.length); k++) rows.push([dels[k] ?? null, adds[k] ?? null])
  }
  return rows
}
