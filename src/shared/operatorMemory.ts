/** Slice 211 (B1 to B3, P1 to P10): what every side shares about the memory of an operator. Pure. */
export const MEMORY_SERVER = 'dozer-memory'
export const NOTES_CAP = 40_000
/** Slice 214a (B2.3, P4): the notes loaded at the start of a conversation on a Codex or a Copilot profile. */
export const NOTES_CAP_SMALL = 20_000
export const NOTE_MAX = 20_000
export const NOTE_TITLE_MAX = 60
export const LOG_LOADED = 30
export const LOG_SHOWN = 1000
export const LOG_LINE_MAX = 500
export const INBOX_MAX = 20
export const INBOX_FILE_MAX = 5 * 1024 * 1024
export const FILED_SHOWN = 50
export const MEMORY_TOOLS = ['save_note', 'rename_note', 'read_note', 'list_notes', 'remove_note', 'add_log', 'list_inbox', 'read_inbox_item', 'file_inbox_item'] as const

const FILE_STEM_MAX = 60

/**
 * B1.3: the file of a note. Lower case, every run of characters outside `a-z0-9` becomes `-`, trimmed of `-`, cut to 60, `note` when empty,
 * `.md` appended; a name in `taken` gets `-2`, `-3`, ... before `.md`.
 */
export function fileOfTitle(title: string, taken: ReadonlySet<string>): string {
  const stem = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, FILE_STEM_MAX)
  const base = stem === '' ? 'note' : stem
  let file = `${base}.md`
  for (let n = 2; taken.has(file); n++) file = `${base}-${n}.md`
  return file
}

/** B1.3: the title of a note file: its first line `# <title>`, else the file name without `.md`. */
export function titleOfNote(file: string, content: string): string {
  const first = content.split('\n', 1)[0] ?? ''
  const match = /^# (.*)$/.exec(first.replace(/\r$/, ''))
  const title = match?.[1]?.trim()
  return title ? title : file.replace(/\.md$/i, '')
}

/** B2.9 (P9): the target of a markdown link without a leading `./` and without a `#fragment`. */
export function linkTarget(raw: string): string {
  const noFragment = raw.split('#', 1)[0] ?? ''
  return noFragment.replace(/^\.\//, '')
}

const LINK = /\[[^\]]*\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g

/** B2.9: the file names of other notes this text links to, each once, in order of appearance. */
export function linksOf(text: string, files: ReadonlySet<string>): string[] {
  const out: string[] = []
  for (const match of text.matchAll(LINK)) {
    const target = linkTarget(match[1] as string)
    if (files.has(target) && !out.includes(target)) out.push(target)
  }
  return out
}

/**
 * B3.2 (P2): which notes go into the prompt whole. Newest first; a note goes in while the sum so far plus its own stays within `cap`; one that
 * does not fit is skipped and the next, smaller or older one may still fit.
 */
export function loadedNotes<T extends { file: string; chars: number }>(newestFirst: readonly T[], cap: number = NOTES_CAP): Set<string> {
  const loaded = new Set<string>()
  let sum = 0
  for (const note of newestFirst) {
    if (sum + note.chars > cap) continue
    sum += note.chars
    loaded.add(note.file)
  }
  return loaded
}

const two = (n: number): string => String(n).padStart(2, '0')

/** `YYYY-MM-DD` in local time. */
export function dayOf(date: Date): string {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`
}

/** `YYYYMMDD-HHmmss` in local time (names of inbox items and removed notes). */
export function stampOf(date: Date): string {
  return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`
}

/** The text of a log line: trimmed, line breaks become spaces. */
export function logText(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').trim()
}

/** B1.4: `- <YYYY-MM-DD> <HH:mm> <text>` in local time. */
export function logLine(text: string, now: Date): string {
  return `- ${dayOf(now)} ${two(now.getHours())}:${two(now.getMinutes())} ${logText(text)}`
}
