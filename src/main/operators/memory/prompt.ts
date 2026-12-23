import { LOG_LOADED } from '../../../shared/operatorMemory'
import type { MemorySnapshot } from './store'

/** Slice 211 (B3.1, P12): the rules of the operator's memory, literal. */
const RULES = `# Your memory

You have a memory that lasts across conversations. Use the memory tools; they never ask the user.
1. Your notes are below. They are yours to keep current.
2. One topic per note, with a clear title. Link related notes as [title](file.md).
3. When you learn something lasting about the user or your work, write it to a note right away, without asking.
4. After finishing something worth knowing later, add one line to the log.
5. File every waiting inbox item: read it, put what matters into notes, then mark it filed.
6. Never delete a note or an inbox item. Remove a note you no longer need with the remove tool.
7. Never put passwords, keys or tokens in memory.
A note can be 20,000 characters at most and a title 60.`

const NONE = '(none)'

/** B3: what a conversation is told about its memory. Notes arrive newest first, the log newest first; both are used as given. */
export function memoryAppend(snapshot: MemorySnapshot): string {
  const loaded = snapshot.notes.filter((n) => n.loaded)
  const skipped = snapshot.notes.filter((n) => !n.loaded)
  const parts = [
    RULES,
    loaded.length === 0 ? `## Notes\n${NONE}` : `## Notes\n\n${loaded.map((n) => `### ${n.title} (${n.file})\n${n.text.replace(/\s+$/, '')}`).join('\n\n')}`
  ]
  if (skipped.length > 0) parts.push(`## Notes not loaded (read them with read_note)\n${skipped.map((n) => `- ${n.title} (${n.file})`).join('\n')}`)
  const log = snapshot.log.slice(0, LOG_LOADED)
  parts.push(`## Log, newest first\n${log.length === 0 ? NONE : log.join('\n')}`)
  parts.push(`## Inbox, waiting\n${snapshot.inbox.length === 0 ? NONE : snapshot.inbox.map((name) => `- ${name}`).join('\n')}`)
  return parts.join('\n\n')
}
