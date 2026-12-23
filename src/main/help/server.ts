import { createSdkMcpServer, tool, type McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { HELP_SERVER, QUERY_MAX, READ_MAX } from '../../shared/help'
import { whatsNewText } from './changelog'
import type { Guide, GuidePage } from './guide'
import { searchGuide } from './search'

/** Slice 152b (B5, B6): the in-process `dozer-help` server with three read-only tools. One per launch, shaped like the link server. */

export type HelpResult = { text: string; isError: boolean }
export interface HelpHandlers {
  search(input: unknown): HelpResult
  read(input: unknown): HelpResult
  whatsNew(input: unknown): HelpResult
}
/** `SessionManagerDeps.help`: the server of one launch, or `undefined` when the guide has no pages and no changelog (then nothing is added). */
export interface HelpPort {
  serverFor(opts: { assistant: boolean }): McpSdkServerConfigWithInstance | undefined
}

const NO_GUIDE: HelpResult = { text: 'The Dozer guide is not part of this build.', isError: true }
const INTRODUCTION = '(introduction)'

const BASE_INSTRUCTIONS =
  'For a question about the Dozer app itself (this app: sessions, chats, spaces, schedules, links between sessions, accounts, profiles, settings), call search_docs and read_doc and answer from them. whats_new lists what changed between versions. If the guide does not cover it, say so.'
const PROJECT_SENTENCE = ' A session works in its own folder; Dozer, the built-in operator at the top of the Operators section, can start sessions and schedules in any space, and your own operators in the spaces on their list.'

export function helpInstructions(assistant: boolean): string {
  return assistant ? BASE_INSTRUCTIONS : `${BASE_INSTRUCTIONS}${PROJECT_SENTENCE}`
}

const SEARCH_DESCRIPTION = 'Search the Dozer user guide by keywords. Returns the best matching sections with a short excerpt; then read one with read_doc.'
const READ_DESCRIPTION = 'Read a page of the Dozer user guide, or one section of it. Page ids come from search_docs; "changelog" is the list of what is new.'
const WHATS_NEW_DESCRIPTION = 'List what changed in Dozer between versions. Without sinceVersion: what is new since the version that ran before this one.'
const SEARCH_HINT = 'dozer app help guide documentation how to what is new'

const pageIds = (guide: Guide): string[] => [...guide.pages.map((p) => p.id), ...(guide.changelog ? [guide.changelog.id] : [])]
const stringOf = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)

function search(guide: Guide, input: unknown): HelpResult {
  if (guide.pages.length === 0) return NO_GUIDE
  const query = (stringOf((input as { query?: unknown } | null)?.query) ?? '').trim()
  if (query.length < 1 || query.length > QUERY_MAX) return { text: 'Give a query of 1 to 200 characters.', isError: true }
  const hits = searchGuide(guide, query)
  if (hits.length === 0) return { text: `Nothing in the Dozer guide matches "${query}". Pages: ${pageIds(guide).join(', ')}.`, isError: false }
  const blocks = hits.map((h, i) => `${i + 1}. ${h.page} > ${h.heading === '' ? INTRODUCTION : h.heading}\n   ${h.excerpt}`)
  return { text: `${blocks.join('\n\n')}\n\nRead more with read_doc(page, section).`, isError: false }
}

function read(guide: Guide, input: unknown): HelpResult {
  if (guide.pages.length === 0) return NO_GUIDE
  const args = (input ?? {}) as { page?: unknown; section?: unknown }
  const wanted = (stringOf(args.page) ?? '').trim().toLowerCase()
  const pages: GuidePage[] = [...guide.pages, ...(guide.changelog ? [guide.changelog] : [])]
  const page = pages.find((p) => p.id.toLowerCase() === wanted)
  if (!page) return { text: `No page "${stringOf(args.page) ?? ''}". Pages: ${pageIds(guide).join(', ')}.`, isError: true }
  const sectionName = stringOf(args.section)
  let text = page.raw
  if (sectionName !== undefined && sectionName.trim() !== '') {
    const key = sectionName.trim().toLowerCase()
    const section = page.sections.find((s) => (s.heading === '' ? INTRODUCTION : s.heading.toLowerCase()) === key || (s.heading !== '' && s.heading.toLowerCase() === key))
    if (!section) return { text: `No section "${sectionName}" in ${page.id}. Sections: ${page.sections.filter((s) => s.heading !== '').map((s) => s.heading).join(' | ')}.`, isError: true }
    text = section.heading === '' ? section.text : `## ${section.heading}\n\n${section.text}`
  }
  if (text.length > READ_MAX) text = `${text.slice(0, READ_MAX)}\n[Cut at 20,000 characters. Read one section with read_doc(page, section).]`
  return { text, isError: false }
}

function whatsNew(guide: Guide, versions: { current: string; previous: string | null }, input: unknown): HelpResult {
  if (!guide.changelog) return { text: 'The list of what is new is not part of this build.', isError: true }
  return whatsNewText(guide.changelog, versions, (input as { sinceVersion?: unknown } | null | undefined)?.sinceVersion)
}

const handlersByConfig = new WeakMap<object, HelpHandlers>()

const asContent = (result: HelpResult) => ({ content: [{ type: 'text' as const, text: result.text }], ...(result.isError ? { isError: true } : {}) })

export function helpServer(guide: Guide, versions: { current: string; previous: string | null }, opts: { assistant: boolean }): McpSdkServerConfigWithInstance {
  const handlers: HelpHandlers = {
    search: (input) => search(guide, input),
    read: (input) => read(guide, input),
    whatsNew: (input) => whatsNew(guide, versions, input)
  }
  const common = { annotations: { readOnlyHint: true }, searchHint: SEARCH_HINT }
  const config = createSdkMcpServer({
    name: HELP_SERVER,
    instructions: helpInstructions(opts.assistant),
    tools: [
      tool('search_docs', SEARCH_DESCRIPTION, { query: z.string() }, async (args) => asContent(handlers.search(args)), common),
      tool('read_doc', READ_DESCRIPTION, { page: z.string(), section: z.string().optional() }, async (args) => asContent(handlers.read(args)), common),
      tool('whats_new', WHATS_NEW_DESCRIPTION, { sinceVersion: z.string().optional() }, async (args) => asContent(handlers.whatsNew(args)), common)
    ]
  })
  handlersByConfig.set(config, handlers)
  return config
}

/** The handlers of a server built by `helpServer`, for the dev fake SDK and tests. */
export function helpHandlersOf(config: unknown): HelpHandlers | undefined {
  return typeof config === 'object' && config !== null ? handlersByConfig.get(config) : undefined
}
