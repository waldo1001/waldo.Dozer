import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { migrate } from '../src/main/db/migrate'
import { ALL_MIGRATIONS } from '../src/main/db/migrations'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { DONE_TOOL, linkHandlersOf, linkInstructions, linkServer } from '../src/main/sessionLinks/server'
import { LinkService, type LinkResult, type LinkServiceDeps } from '../src/main/sessionLinks/service'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 232a (B1, B2.1): the mark_session_done tool on the link server, the service and the launch. Fake SDK, temp folders.

const DESCRIPTION =
  'Mark a Dozer session Done, given by its dozer://session/ link: only a nested or linked session this session started. Use it when that session\'s work is finished and you no longer need it. A working or waiting session is refused. Done only hides it; it stays in the archive.'
const SENTENCE = 'Use mark_session_done on a nested or linked session you started once its work is finished.'

type Registered = Record<string, { description?: string; inputSchema?: unknown; _meta?: Record<string, unknown>; annotations?: unknown }>
const registered = (service: LinkService, opts: Parameters<typeof linkServer>[2]): Registered => (linkServer(service, 'r', opts) as unknown as { instance: { _registeredTools: Registered } }).instance._registeredTools

describe('the tool on the server (B1)', () => {
  it('is there with nest, with its description and search hint, and not without nest', () => {
    const service = {} as unknown as LinkService
    const tool = registered(service, { nest: true }).mark_session_done!
    expect(DONE_TOOL).toBe('mcp__dozer-links__mark_session_done')
    expect(tool.description).toBe(DESCRIPTION)
    expect(tool._meta?.['anthropic/searchHint']).toBe('dozer mark session done close nested linked')
    expect(tool.annotations).toBeUndefined()
    expect(registered(service, { nest: false }).mark_session_done).toBeUndefined()
    expect(linkHandlersOf(linkServer(service, 'r', { nest: false }))!.markDone).toBeUndefined()
  })

  it('the instructions carry the sentence only with nest, after the message sentence and before the Chrome note', () => {
    expect(linkInstructions({ nest: false })).not.toContain(SENTENCE)
    const text = linkInstructions({ nest: true, message: true, chrome: 'off' })
    expect(text).toContain(`send one a message. ${SENTENCE} `)
  })

  it('the handler passes the reader of the build and the link to the service', async () => {
    const calls: unknown[] = []
    const service = { markDone: async (reader: string, input: unknown): Promise<LinkResult> => (calls.push([reader, input]), { text: 'ok', isError: false }) } as unknown as LinkService
    const handlers = linkHandlersOf(linkServer(service, 'r', { nest: true }))!
    await handlers.markDone!({ link: 'L', reader: 'other' })
    expect(calls).toEqual([['r', { link: 'L' }]])
  })
})

describe('LinkService.markDone (B2.1)', () => {
  const r = '11111111-1111-4111-8111-111111111111'
  const t = '22222222-2222-4222-8222-222222222222'

  it('refuses a bad link and the own link, and says so without the dep', async () => {
    const service = new LinkService({} as unknown as LinkServiceDeps)
    expect(await service.markDone(r, { link: 'nope' })).toEqual({ text: 'That is not a session link. A link looks like dozer://session/<id>.', isError: true })
    expect(await service.markDone(r, { link: sessionLinkOf(r) })).toEqual({ text: 'That link is this session itself.', isError: true })
    expect(await service.markDone(r, { link: sessionLinkOf(t) })).toEqual({ text: 'Marking sessions done is not available.', isError: true })
  })

  it('passes the reader and the target id to the dep', async () => {
    const calls: string[][] = []
    const service = new LinkService({ markStartedDone: async (a: string, b: string) => (calls.push([a, b]), { text: 'ok', isError: false }) } as unknown as LinkServiceDeps)
    expect(await service.markDone(r, { link: sessionLinkOf(t) })).toEqual({ text: 'ok', isError: false })
    expect(calls).toEqual([[r, t]])
  })
})

describe('the launch (B1.5)', () => {
  let dir: string
  let cdb: DozerDb
  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-mark-done-srv-')))
    cdb = openDatabase(join(dir, 'dozer.db'))
    migrate(cdb.db, ALL_MIGRATIONS)
  })
  afterEach(() => {
    cdb.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('a project session may call it without a card; a plain chat does not have it', async () => {
    const holder: { manager?: SessionManager } = {}
    const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager! })
    const chat = join(dir, 'chat-cwd')
    mkdirSync(chat, { recursive: true })
    const h = createHarness([makeProfile({ id: 'p1', name: 'Test-One', accountId: 'a1' })], [makeAccount({ id: 'a1' })], { sessionLinks: links, chatFolder: () => chat })
    holder.manager = h.manager
    const session = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'go' })
    const run = h.runs.find((x) => x.options.sessionId === session.id)!
    expect(run.options.allowedTools).toContain(DONE_TOOL)
    expect(await run.requestPermission(DONE_TOOL, { link: sessionLinkOf(session.id) })).toMatchObject({ behavior: 'allow' })
    for (let i = 0; i < 6; i++) await flush()
    expect(h.requests(session.id)).toHaveLength(0)

    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    expect(h.runs.at(-1)!.options.allowedTools).not.toContain(DONE_TOOL)
  })
})
