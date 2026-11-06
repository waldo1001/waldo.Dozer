/** Slice 17b, Files tab: the pure parts. */

/** The path as the preview header shows it: relative to the project when inside it, else absolute and flagged. */
export function displayPath(path: string, projectPath: string, outsideProject: boolean): { text: string; outside: boolean } {
  const root = projectPath.endsWith('/') ? projectPath : projectPath + '/'
  if (!outsideProject && path.startsWith(root)) return { text: path.slice(root.length), outside: false }
  return { text: path, outside: outsideProject }
}

/** The trailing row of a cut listing. */
export function hiddenCountText(shown: number, total: number): string {
  return `${(total - shown).toLocaleString('en-US')} more not shown`
}

export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path)
}

const TAG = /<(\/?)span\b[^>]*>/g

/**
 * highlight.js returns one HTML string whose spans can cross a newline (a block comment). One element per line needs every line to be
 * balanced, so a span still open at a newline is closed there and reopened on the next line. A final newline gives no empty last line.
 */
export function splitHighlightedLines(html: string): string[] {
  const lines: string[] = []
  const open: string[] = []
  let current = ''
  let index = 0
  const flush = (): void => {
    lines.push(current + '</span>'.repeat(open.length))
    current = open.join('')
  }
  const feed = (text: string): void => {
    const parts = text.split('\n')
    parts.forEach((part, i) => {
      if (i > 0) flush()
      current += part
    })
  }
  for (const match of html.matchAll(TAG)) {
    feed(html.slice(index, match.index))
    index = match.index + match[0].length
    if (match[1] === '/') open.pop()
    else open.push(match[0])
    current += match[0]
  }
  feed(html.slice(index))
  lines.push(current)
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}
