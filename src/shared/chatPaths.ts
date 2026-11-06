import type { ChatEvent } from './contracts'

/**
 * Slice 17b (decisions 133-135, 150-151, 154): which strings in the chat are file paths, and what they point at. Pure, no node imports,
 * because the renderer (clicks) and main (the grant list of decision 134) use the same rules.
 */

export interface PathRef {
  path: string
  line: number | null
}

const MAX_PATH_CHARS = 512
const FILE_TOOLS: ReadonlySet<string> = new Set(['Read', 'Edit', 'Write', 'MultiEdit'])

/** Read/Edit/Write/MultiEdit → input.file_path; NotebookEdit → input.notebook_path; else null. */
export function pathFromToolInput(name: string, input: Record<string, unknown>): string | null {
  const value = FILE_TOOLS.has(name) ? input['file_path'] : name === 'NotebookEdit' ? input['notebook_path'] : undefined
  return typeof value === 'string' && value.length > 0 ? value : null
}

/** `scheme:` at the start (http, https, mailto, file, javascript ...): never a path. */
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/
const LINE_SUFFIX = /:(\d+)$/

/**
 * A path-like string: starts with `/`, `~/`, `./` or `../`, or is relative with at least one `/`; no whitespace or backtick;
 * ≤ 512 chars; optional `:<digits>` suffix. `http(s)://`, `mailto:` etc. are never paths.
 */
export function parsePathRef(text: string): PathRef | null {
  if (text.length === 0 || text.length > MAX_PATH_CHARS) return null
  if (/[\s`]/.test(text)) return null
  if (SCHEME.test(text)) return null
  const suffix = LINE_SUFFIX.exec(text)
  const path = suffix ? text.slice(0, suffix.index) : text
  const line = suffix ? Number.parseInt(suffix[1] as string, 10) : null
  if (line !== null && !Number.isSafeInteger(line)) return null
  const anchored = path.startsWith('/') || path.startsWith('~/') || path.startsWith('./') || path.startsWith('../')
  if (anchored) {
    const rest = path.startsWith('/') ? path.slice(1) : path.slice(path.indexOf('/') + 1)
    if (rest.length === 0) return null
  } else if (!path.includes('/')) {
    return null
  }
  return { path, line }
}

/** Normalizes `.`, `..` and repeated slashes of an absolute posix path; `..` never climbs above `/`. */
function normalizeAbsolute(path: string): string {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }
  return '/' + out.join('/')
}

/** `~/` → home, relative → projectPath; returns an absolute, normalized path. */
export function resolvePathRef(ref: PathRef, projectPath: string, home: string): string {
  const { path } = ref
  if (path.startsWith('/')) return normalizeAbsolute(path)
  if (path.startsWith('~/')) return normalizeAbsolute(`${home}/${path.slice(2)}`)
  return normalizeAbsolute(`${projectPath}/${path}`)
}

const CODE_SPAN = /`([^`\n]+)`/g
const LINK_TARGET = /\]\(([^)\s]+)/g

/**
 * Candidates from one event: tool_use inputs via pathFromToolInput, plus `code` spans and `](...)` link targets of assistant text blocks.
 * The strings are unresolved (`./x`, `src/a.ts:12` loses its `:12`); the caller resolves them with `resolvePathRef`.
 */
export function mentionedPaths(event: ChatEvent): string[] {
  if (event.type !== 'assistant_message') return []
  const found = new Set<string>()
  for (const block of event.blocks) {
    if (block.type === 'tool_use') {
      const path = pathFromToolInput(block.name, block.input)
      if (path !== null) found.add(path)
    } else if (block.type === 'text') {
      for (const match of block.text.matchAll(CODE_SPAN)) {
        const ref = parsePathRef(match[1] as string)
        if (ref) found.add(ref.path)
      }
      for (const match of block.text.matchAll(LINK_TARGET)) {
        const ref = parsePathRef(match[1] as string)
        if (ref) found.add(ref.path)
      }
    }
  }
  return [...found]
}
