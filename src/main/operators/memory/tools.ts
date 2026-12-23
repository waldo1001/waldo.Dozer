import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { dayOf, MEMORY_SERVER } from '../../../shared/operatorMemory'
import type { MemoryStore } from './store'

/** Slice 211 (B5.2, B5.3, P4, P10): the nine memory tools. They write only inside the memory folder, through the functions the user's calls share, and never raise a card. */
export interface MemoryToolResult {
  text: string
  isError: boolean
}
type Handler = (input: unknown) => Promise<MemoryToolResult>

const handlersByConfig = new WeakMap<object, Record<string, Handler>>()

const ok = (text: string): MemoryToolResult => ({ text, isError: false })
const bad = (text: string): MemoryToolResult => ({ text, isError: true })
const str = (value: unknown): string => (typeof value === 'string' ? value : '')

const DESCRIPTIONS = {
  save_note: 'Create a note, or replace the text of the note with this title. One topic per note, with a clear title of at most 60 characters; the text is at most 20,000 characters. Link related notes as [title](file.md).',
  rename_note: 'Give a note another title. Links in your other notes keep pointing at it.',
  read_note: 'Read the text of one note by its title. Use it for a note that is listed as not loaded.',
  list_notes: 'List your notes: title, file, size and the day each last changed.',
  remove_note: 'Remove a note you no longer need. It is moved aside, never deleted; the user can bring it back.',
  add_log: 'Add one dated line to your log, after finishing something worth knowing later (at most 500 characters).',
  list_inbox: 'List what waits in your inbox: name and size of each item.',
  read_inbox_item: 'Read one inbox item by its name. A text item comes back as text; for any other file you get the path to open with your Read tool.',
  file_inbox_item: 'Mark an inbox item as filed, after you put what matters into notes. It is moved aside, never deleted.'
} as const

/** The handlers behind the tools; `onChanged` runs once after each tool that changed something. */
function handlersOf(store: MemoryStore, onChanged: () => void): Record<string, Handler> {
  const changed = (result: MemoryToolResult): MemoryToolResult => {
    if (!result.isError) onChanged()
    return result
  }
  const noNote = (title: string): MemoryToolResult => bad(`No note is called ${title}.`)
  return {
    async save_note(input) {
      const { title, text } = (input ?? {}) as Record<string, unknown>
      const saved = store.saveNote({ title: str(title), text: str(text) })
      if (!saved.ok) return bad('error' in saved ? saved.error : 'The note changed meanwhile. Read it again.')
      return changed(ok(`Saved ${saved.title} (${saved.file}).`))
    },
    async rename_note(input) {
      const { title, new_title } = (input ?? {}) as Record<string, unknown>
      const note = store.noteOfTitle(str(title))
      if (!note) return noNote(str(title))
      const saved = store.saveNote({ title: str(new_title), text: note.text, file: note.file })
      if (!saved.ok) return bad('error' in saved ? saved.error : 'The note changed meanwhile. Read it again.')
      return changed(ok(`Renamed to ${saved.title} (${saved.file}).`))
    },
    async read_note(input) {
      const title = str((input as Record<string, unknown> | undefined)?.['title'])
      const note = store.noteOfTitle(title)
      return note ? ok(note.text) : noNote(title)
    },
    async list_notes() {
      const notes = store.notes()
      return ok(notes.length === 0 ? 'No notes yet.' : notes.map((n) => `${n.title} (${n.file}), ${n.chars} characters, changed ${dayOf(n.changedAt)}`).join('\n'))
    },
    async remove_note(input) {
      const title = str((input as Record<string, unknown> | undefined)?.['title'])
      const note = store.noteOfTitle(title)
      if (!note) return noNote(title)
      const removed = store.removeNote(note.file)
      if (!removed.ok) return bad('error' in removed ? removed.error : 'The note changed meanwhile.')
      return changed(ok(`Removed ${note.title}. The user can bring it back.`))
    },
    async add_log(input) {
      const added = store.addLog(str((input as Record<string, unknown> | undefined)?.['text']))
      if (!added.ok) return bad('error' in added ? added.error : 'Could not log.')
      return changed(ok('Logged.'))
    },
    async list_inbox() {
      const items = store.inbox()
      return ok(items.length === 0 ? 'Nothing waiting.' : items.map((i) => `${i.name}, ${i.size} bytes`).join('\n'))
    },
    async read_inbox_item(input) {
      const name = str((input as Record<string, unknown> | undefined)?.['name'])
      const read = store.readInboxForOperator(name)
      if (!read.ok) return bad('error' in read ? read.error : 'No such inbox item.')
      return read.kind === 'text' ? ok(read.text) : ok(`${name} is not text. Open it with your Read tool at ${store.inboxPath(name)}.`)
    },
    async file_inbox_item(input) {
      const name = str((input as Record<string, unknown> | undefined)?.['name'])
      const filed = store.fileInboxItem(name)
      if (!filed.ok) return bad('error' in filed ? filed.error : 'No such inbox item.')
      return changed(ok(`Filed ${name}.`))
    }
  }
}

const asContent = (result: MemoryToolResult) => ({ content: [{ type: 'text' as const, text: result.text }], ...(result.isError ? { isError: true } : {}) })

/** One server per launch, bound to one operator's store. No tool input can name a path. */
export function memoryServer(store: MemoryStore, onChanged: () => void): McpSdkServerConfigWithInstance {
  const handlers = handlersOf(store, onChanged)
  const run = (name: string) => async (args: unknown) => asContent(await handlers[name]!(args))
  const config = createSdkMcpServer({
    name: MEMORY_SERVER,
    instructions: 'These tools keep your memory: notes, a log and an inbox. They never ask the user.',
    tools: [
      tool('save_note', DESCRIPTIONS.save_note, { title: z.string(), text: z.string() }, run('save_note'), { searchHint: 'dozer memory note save write remember' }),
      tool('rename_note', DESCRIPTIONS.rename_note, { title: z.string(), new_title: z.string() }, run('rename_note'), { searchHint: 'dozer memory note rename' }),
      tool('read_note', DESCRIPTIONS.read_note, { title: z.string() }, run('read_note'), { annotations: { readOnlyHint: true }, searchHint: 'dozer memory note read' }),
      tool('list_notes', DESCRIPTIONS.list_notes, {}, run('list_notes'), { annotations: { readOnlyHint: true }, searchHint: 'dozer memory notes list' }),
      tool('remove_note', DESCRIPTIONS.remove_note, { title: z.string() }, run('remove_note'), { searchHint: 'dozer memory note remove' }),
      tool('add_log', DESCRIPTIONS.add_log, { text: z.string() }, run('add_log'), { searchHint: 'dozer memory log add' }),
      tool('list_inbox', DESCRIPTIONS.list_inbox, {}, run('list_inbox'), { annotations: { readOnlyHint: true }, searchHint: 'dozer memory inbox list' }),
      tool('read_inbox_item', DESCRIPTIONS.read_inbox_item, { name: z.string() }, run('read_inbox_item'), { annotations: { readOnlyHint: true }, searchHint: 'dozer memory inbox read' }),
      tool('file_inbox_item', DESCRIPTIONS.file_inbox_item, { name: z.string() }, run('file_inbox_item'), { searchHint: 'dozer memory inbox file done' })
    ]
  })
  handlersByConfig.set(config, handlers)
  return config
}

/** The handlers of a server built by `memoryServer`, for the dev fake SDK and tests. */
export function memoryHandlersOf(config: unknown): Record<string, Handler> | undefined {
  return typeof config === 'object' && config !== null ? handlersByConfig.get(config) : undefined
}
