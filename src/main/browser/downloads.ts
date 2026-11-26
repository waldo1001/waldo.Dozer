/** Slice 112 (B6): the file name rules of a download. Pure. */

const MAX_NAME = 200
const MAX_EXTENSION = 20

/** Where the extension starts: the last dot, unless the name starts with it. */
const dotOf = (name: string): number => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? dot : name.length
}

/** B6.4: the base name; `/`, `\`, `:` and control characters become `_`; a leading `.` becomes `_`; empty gives `download`; cut at 200 characters keeping the extension. */
export function safeFileName(name: string): string {
  let base = (name.split(/[\\/]/).pop() ?? '').replace(/[:\u0000-\u001f\u007f]/g, '_')
  if (base.startsWith('.')) base = `_${base.slice(1)}`
  if (base === '') return 'download'
  if (base.length <= MAX_NAME) return base
  const dot = dotOf(base)
  const extension = base.length - dot <= MAX_EXTENSION ? base.slice(dot) : ''
  return `${base.slice(0, MAX_NAME - extension.length)}${extension}`
}

/** B6.4: the name, else `<stem> (2)<ext>`, `(3)` and so on up to `(999)`; null after that. */
export function uniqueName(name: string, exists: (name: string) => boolean): string | null {
  if (!exists(name)) return name
  const dot = dotOf(name)
  const stem = name.slice(0, dot)
  const extension = name.slice(dot)
  for (let n = 2; n <= 999; n++) {
    const candidate = `${stem} (${n})${extension}`
    if (!exists(candidate)) return candidate
  }
  return null
}
