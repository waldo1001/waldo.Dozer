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

/** Windows only (main process): `C:\x` and `C:/x` are paths, not a `C:` scheme. Elsewhere they stay refused, as before. */
const DRIVE_PATH = /^[A-Za-z]:[\\/]/
const isWindows = (): boolean => typeof process !== 'undefined' && process.platform === 'win32'

/** `scheme:` at the start (http, https, mailto, file, javascript ...): never a path. */
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/
const LINE_SUFFIX = /:(\d+)$/
const FILE_URL = /^file:\/\//i
const MAX_URL_CHARS = 4096
/** `#L<n>` or `#L<n>-L<m>`: the first number is the line. */
const LINE_FRAGMENT = /^#L(\d+)(?:-L\d+)?$/
/** A decoded path that can never be a path: every C0 control and DEL, a bidi override or isolate, a backtick (spaces are allowed, P11; decision 1114). */
const BAD_DECODED = /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069`]/

/**
 * A path-like string: starts with `/`, `~/`, `./` or `../`, or is relative with at least one `/`; no whitespace or backtick;
 * ≤ 512 chars; optional `:<digits>` suffix. `http(s)://`, `mailto:` etc. are never paths.
 */
export function parsePathRef(text: string): PathRef | null {
  if (FILE_URL.test(text)) return parseFileUrl(text)
  if (/[\s`]/.test(text)) return null
  return shapePathRef(text)
}

/** The shape rules of `parsePathRef` without its whitespace test: length, scheme, anchoring, a `:<digits>` suffix. */
function shapePathRef(text: string): PathRef | null {
  if (text.length === 0 || text.length > MAX_PATH_CHARS) return null
  const drivePath = isWindows() && DRIVE_PATH.test(text)
  if (!drivePath && SCHEME.test(text)) return null
  const suffix = LINE_SUFFIX.exec(text)
  const path = suffix ? text.slice(0, suffix.index) : text
  const line = suffix ? Number.parseInt(suffix[1] as string, 10) : null
  if (line !== null && !Number.isSafeInteger(line)) return null
  const anchored = drivePath || path.startsWith('/') || path.startsWith('~/') || path.startsWith('./') || path.startsWith('../')
  if (anchored) {
    const rest = drivePath ? path.slice(3) : path.startsWith('/') ? path.slice(1) : path.slice(path.indexOf('/') + 1)
    if (rest.length === 0) return null
  } else if (!path.includes('/')) {
    return null
  }
  return { path, line }
}

/**
 * Slice 91 (P8, P11, P13): `file:///abs/x` and `file://localhost/abs/x` are the path `/abs/x`, decoded (spaces allowed); `#L<n>` and `#L<n>-L<m>` give the
 * line, any other fragment and every query are dropped. A host other than empty or `localhost` (WHATWG URL drops `localhost`), a bad escape, a control
 * character or a backtick in the path, more than 512 characters, or `/` alone: `null`.
 */
export function parseFileUrl(text: string): PathRef | null {
  if (text.length > MAX_URL_CHARS) return null
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'file:' || url.hostname !== '') return null
  let line: number | null = null
  const fragment = LINE_FRAGMENT.exec(url.hash)
  if (fragment) {
    line = Number.parseInt(fragment[1] as string, 10)
    if (!Number.isSafeInteger(line)) return null
  }
  let path: string
  try {
    path = decodeURIComponent(url.pathname)
  } catch {
    return null
  }
  if (BAD_DECODED.test(path) || path.length > MAX_PATH_CHARS || path === '/') return null
  return { path, line }
}

/** A `%` not followed by two letters or digits: the same test micromark's normalizeUri uses. */
const LONE_PERCENT = /%(?![0-9A-Za-z]{2})/g

/**
 * A markdown link target in the chat (decision 1067, amended 2026-11-23): `file://` as `parseFileUrl`; otherwise the query and fragment are cut
 * off (`#L<n>` and `#L<n>-L<m>` give the line, as decision 1064), the rest is decoded once with `decodeURIComponent` and must have the shape of
 * `parsePathRef`. A lone `%` is a literal percent. Spaces are allowed after decoding; a bad escape, a control character, a bidi override or a backtick is `null`. Used by the renderer (clicks) and
 * `mentionedPaths` (grants), so both sides agree on the path.
 */
export function parseLinkTarget(href: string): PathRef | null {
  if (FILE_URL.test(href)) return parseFileUrl(href)
  if (href.length === 0 || href.length > MAX_URL_CHARS || href.startsWith('#') || SCHEME.test(href)) return null
  const cut = href.search(/[?#]/)
  // A lone `%` is a literal percent, as micromark's normalizeUri encodes it in the href the click side gets; the raw text of the grant side still has it.
  const rest = (cut < 0 ? href : href.slice(0, cut)).replace(LONE_PERCENT, '%25')
  let fragmentLine: number | null = null
  const hashAt = href.indexOf('#')
  if (hashAt >= 0) {
    const fragment = LINE_FRAGMENT.exec(href.slice(hashAt))
    if (fragment) {
      fragmentLine = Number.parseInt(fragment[1] as string, 10)
      if (!Number.isSafeInteger(fragmentLine)) return null
    }
  }
  let decoded: string
  try {
    decoded = decodeURIComponent(rest)
  } catch {
    return null
  }
  if (BAD_DECODED.test(decoded)) return null
  const ref = shapePathRef(decoded)
  if (!ref || ref.path === '/') return null
  return fragmentLine === null ? ref : { path: ref.path, line: fragmentLine }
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

/**
 * Slice 91 (B2, P6): a link target inside a previewed Markdown file, made into a path the main process can resolve. `file://` as `parseFileUrl`;
 * another scheme, an empty target or an anchor: `null`. `/x` and `~/x` stay as they are; `./x`, `../x` and a bare `x` are taken against `fileDir`.
 */
export function resolveDocLink(href: string, fileDir: string): PathRef | null {
  if (FILE_URL.test(href)) return parseFileUrl(href)
  if (href.length === 0 || href.startsWith('#') || SCHEME.test(href)) return null
  const cut = href.search(/[?#]/)
  const rest = cut < 0 ? href : href.slice(0, cut)
  let line: number | null = null
  const hashAt = href.indexOf('#')
  if (hashAt >= 0) {
    const fragment = LINE_FRAGMENT.exec(href.slice(hashAt))
    if (fragment) {
      line = Number.parseInt(fragment[1] as string, 10)
      if (!Number.isSafeInteger(line)) return null
    }
  }
  let decoded: string
  try {
    decoded = decodeURIComponent(rest)
  } catch {
    return null
  }
  if (decoded.length === 0 || decoded.length > MAX_PATH_CHARS || /[\s`]/.test(decoded)) return null
  if (decoded.startsWith('/') || decoded.startsWith('~/')) return { path: decoded, line }
  return { path: normalizeAbsolute(`${fileDir}/${decoded}`), line }
}

const CODE_SPAN = /`([^`\n]+)`/g
/** `](target` or `](<target with spaces>`: CommonMark's two forms of a link destination. */
const LINK_TARGET = /\]\((?:<([^>\n]+)>|([^)\s]+))/g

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
        const ref = parseLinkTarget((match[1] ?? match[2]) as string)
        if (ref) found.add(ref.path)
      }
    }
  }
  return [...found]
}
