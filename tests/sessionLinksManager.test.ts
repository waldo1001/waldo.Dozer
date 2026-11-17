import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import { generateTitle } from '../src/main/overview/titles'
import { CHAT_TOOLS } from '../src/main/sessions/chat'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants, type LinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { LINK_SERVER, LINK_TOOLS } from '../src/main/sessionLinks/server'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { sessionLinkOf } from '../src/shared/sessionLinks'
import { createFakeSdk, resultSuccess, systemInit, toolResult } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-links-mgr-')))
  cdb = openDatabase(join(dir, 'claunes.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const notices = (events: ChatEvent[]) => events.flatMap((e) => (e.type === 'notice' ? [e] : []))

function setup(opts: { handover?: boolean } = {}) {
  const accounts = [makeAccount({ id: 'a1', label: 'Test-Alpha' }), makeAccount({ id: 'b1', label: 'Test-Beta', configDir: '/tmp/claunes-test/accounts/b1/claude' })]
  const profiles = [makeProfile({ id: 'p1', name: 'Test-On-Alpha', accountId: 'a1' }), makeProfile({ id: 'pa2', name: 'Test-Also-Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'Test-On-Beta', accountId: 'b1' })]
  const holder: { manager?: SessionManager } = {}
  const grants: LinkGrants = makeLinkGrants(cdb)
  const links = createSessionLinks({ grants, getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => accounts,
    locate: async () => ({ kind: 'account', files: [{ relPath: 'projects/-tmp-project/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 10 }], bytes: 10 }),
    copy: async () => ({ from: 'account', files: 1, reused: 0, bytes: 10 })
  }
  const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, ...(opts.handover ? { handover } : {}) })
  holder.manager = h.manager
  return { ...h, grants, links, chat }
}

/** A session that ran one turn and is idle again. */
async function idleSession(h: ReturnType<typeof setup>, profileId: string, firstMessage: string): Promise<SessionSummary> {
  const s = await h.manager.start({ profileId, projectPath: '/tmp/project', firstMessage })
  const run = h.runs.at(-1)!
  run.emit(systemInit(s.id))
  run.emit(resultSuccess(s.id))
  await flush()
  return s
}

const NOTICE = (title: string, label: string): string => `This session can now read "${title}" on ${label} (Claude). What it reads goes to this session's subscription.`

describe('recording links (B2-B4)', () => {
  it('a typed link to a session on another account adds the grant and one notice with the exact text', async () => {
    const h = setup()
    const a = await idleSession(h, 'p1', 'hello from A')
    const b = await idleSession(h, 'pb', 'hi')
    await h.manager.send(b.id, `look at ${sessionLinkOf(a.id)} please`)
    expect(h.grants.has(b.id, a.id)).toBe(true)
    const made = notices(h.events(b.id)).filter((n) => n.text.startsWith('This session can now read'))
    expect(made).toHaveLength(1)
    expect(made[0]).toMatchObject({ level: 'info', text: NOTICE('hello from A', 'Test-Alpha') })
  })

  it('a second send with the same link adds no second notice', async () => {
    const h = setup()
    const a = await idleSession(h, 'p1', 'hello from A')
    const b = await idleSession(h, 'pb', 'hi')
    await h.manager.send(b.id, `look at ${sessionLinkOf(a.id)}`)
    h.runs.at(-1)!.emit(resultSuccess(b.id))
    await flush()
    await h.manager.send(b.id, `again ${sessionLinkOf(a.id)}`)
    expect(notices(h.events(b.id)).filter((n) => n.text.startsWith('This session can now read'))).toHaveLength(1)
  })

  it('a link in the first message of a session counts too', async () => {
    const h = setup()
    const a = await idleSession(h, 'p1', 'hello from A')
    const b = await h.manager.start({ profileId: 'pb', projectPath: '/tmp/project', firstMessage: `see ${sessionLinkOf(a.id)}` })
    expect(h.grants.has(b.id, a.id)).toBe(true)
  })

  it('the user_message is in the log before the notice, and the notice is not in what Claude is sent', async () => {
    const h = setup()
    const a = await idleSession(h, 'p1', 'hello from A')
    const b = await idleSession(h, 'pb', 'hi')
    await h.manager.send(b.id, `look at ${sessionLinkOf(a.id)}`)
    const log = await h.manager.loadEvents(b.id)
    const user = log.findIndex((e) => e.type === 'user_message' && e.text.includes('look at'))
    const note = log.findIndex((e) => e.type === 'notice' && e.text.startsWith('This session can now read'))
    expect(user).toBeGreaterThan(-1)
    expect(note).toBeGreaterThan(user)
    const sent = JSON.stringify(h.runs.at(-1)!.sentPrompts)
    expect(sent).not.toContain('This session can now read')
  })

  it('same account: the grant, no notice', async () => {
    const h = setup()
    const a = await idleSession(h, 'p1', 'hello from A')
    const b = await idleSession(h, 'pa2', 'hi')
    await h.manager.send(b.id, `look at ${sessionLinkOf(a.id)}`)
    expect(h.grants.has(b.id, a.id)).toBe(true)
    expect(notices(h.events(b.id)).filter((n) => n.text.startsWith('This session can now read'))).toHaveLength(0)
  })

  it('no grant for its own link, an unknown id or an imported session', async () => {
    const h = setup()
    const b = await idleSession(h, 'pb', 'hi')
    const imported = '99999999-9999-4999-8999-999999999999'
    h.repository.upsert(summary({ id: imported, origin: 'import', accountId: 'a1' }))
    const unknown = '88888888-8888-4888-8888-888888888888'
    await h.manager.send(b.id, `${sessionLinkOf(b.id)} ${sessionLinkOf(unknown)} ${sessionLinkOf(imported)}`)
    expect(h.grants.has(b.id, b.id)).toBe(false)
    expect(h.grants.has(b.id, unknown)).toBe(false)
    expect(h.grants.has(b.id, imported)).toBe(false)
    expect(notices(h.events(b.id)).filter((n) => n.text.startsWith('This session can now read'))).toHaveLength(0)
  })

  it('a link in a tool result of the run adds no grant', async () => {
    const h = setup()
    const a = await idleSession(h, 'p1', 'hello from A')
    const b = await h.manager.start({ profileId: 'pb', projectPath: '/tmp/project', firstMessage: 'read the file' })
    const run = h.runs.at(-1)!
    run.emit(systemInit(b.id))
    run.emit(toolResult(b.id, 'tool1', `the file says ${sessionLinkOf(a.id)}`))
    run.emit(resultSuccess(b.id))
    await flush()
    expect(h.grants.has(b.id, a.id)).toBe(false)
  })
})

describe('the launch (B15-B19)', () => {
  it('a session launch has the server and the two tool names in allowedTools', async () => {
    const h = setup()
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[LINK_SERVER]).toBeDefined()
    expect(options.allowedTools).toEqual(expect.arrayContaining([...LINK_TOOLS]))
  })

  it('a chat has CHAT_TOOLS plus LINK_TOOLS in allowedTools, and the tools list stays the chat tools', async () => {
    const h = setup()
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const options = h.runs[0]!.options
    expect(options.allowedTools).toEqual([...CHAT_TOOLS, ...LINK_TOOLS])
    expect(options.tools).toEqual([...CHAT_TOOLS])
    expect(options.mcpServers?.[LINK_SERVER]).toBeDefined()
  })

  it('every launch gets a new server', async () => {
    const h = setup()
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi again' })
    expect(h.runs[0]!.options.mcpServers?.[LINK_SERVER]).not.toBe(h.runs[1]!.options.mcpServers?.[LINK_SERVER])
  })

  it('without the port a launch is unchanged', async () => {
    const h = createHarness([makeProfile()], [makeAccount()])
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    expect(h.runs[0]!.options.mcpServers?.[LINK_SERVER]).toBeUndefined()
    expect(JSON.stringify(h.runs[0]!.options.allowedTools ?? [])).not.toContain('claunes-links')
  })

  it('a title run has no such server', async () => {
    const { client, runs } = createFakeSdk()
    const pending = generateTitle({ sdk: client, profile: makeProfile(), account: makeAccount(), claudePath: '/opt/claude', projectPath: '/work/p', loginShellPath: async () => '/usr/bin' }, 'Fix', 'Done.')
    await flush()
    await flush()
    expect(runs).toHaveLength(1)
    expect(runs[0]!.options.mcpServers).toBeUndefined()
    runs[0]!.end()
    await pending.catch(() => undefined)
  })

  for (const mode of ['default', 'plan'] as const) {
    it(`canUseTool allows a link tool in ${mode} mode with no card`, async () => {
      const h = setup()
      const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi', permissionMode: mode })
      const input = { link: 'claunes://session/x' }
      const out = await h.runs[0]!.requestPermission(LINK_TOOLS[0], input)
      expect(out).toEqual({ behavior: 'allow', updatedInput: input })
      const out2 = await h.runs[0]!.requestPermission(LINK_TOOLS[1], input)
      expect(out2).toEqual({ behavior: 'allow', updatedInput: input })
      expect(h.requests(s.id)).toHaveLength(0)
      expect(h.manager.list().find((x) => x.id === s.id)!.status).not.toBe('waiting')
    })
  }

  it('canUseTool still asks for other tools', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    void h.runs[0]!.requestPermission('Bash', { command: 'ls' })
    await flush()
    expect(h.requests(s.id)).toHaveLength(1)
  })
})

describe('reading changes nothing (B14)', () => {
  it('linkSubject and loadEvents of a stored session leave its summary equal and start no run', async () => {
    const h = setup()
    const a = summary({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', accountId: 'a1', origin: 'claunes', status: 'done', title: 'Old work', turns: 3, endedAt: '2026-11-06T10:00:00.000Z', unread: true, needsMeSince: '2026-11-06T10:00:00.000Z' })
    h.repository.upsert(a)
    const before = structuredClone(h.repository.get(a.id))
    const subject = h.manager.linkSubject(a.id)
    await h.manager.loadEvents(a.id)
    expect(subject).toMatchObject({ accountLabel: 'Test-Alpha', pending: [], runningSubagents: 0, continuedAs: null })
    expect(subject?.summary).toMatchObject({ id: a.id, title: 'Old work', status: 'done' })
    expect(h.repository.get(a.id)).toEqual(before)
    expect(h.runs).toHaveLength(0)
  })

  it('linkSubject is undefined for an unknown or imported session, and names a continuation', async () => {
    const h = setup()
    expect(h.manager.linkSubject('nope')).toBeUndefined()
    h.repository.upsert(summary({ id: 'imp', origin: 'import' }))
    expect(h.manager.linkSubject('imp')).toBeUndefined()
    h.repository.upsert(summary({ id: 'src', origin: 'claunes', accountId: 'a1' }))
    h.repository.upsert(summary({ id: 'cont', origin: 'claunes', accountId: 'b1', continuedFromId: 'src' }))
    expect(h.manager.linkSubject('src')?.continuedAs).toBe('cont')
  })

  it('shows what a waiting session asks and how many subagents run', async () => {
    const h = setup()
    const a = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hi' })
    void h.runs[0]!.requestPermission('Bash', { command: 'git push' })
    await flush()
    const subject = h.manager.linkSubject(a.id)!
    expect(subject.summary.status).toBe('waiting')
    expect(subject.pending.map((p) => p.toolName)).toEqual(['Bash'])
  })
})

describe('handovers (B12, B13)', () => {
  it('after a handover of the reader, the continuation has its grants', async () => {
    const h = setup({ handover: true })
    const a = await idleSession(h, 'p1', 'hello from A')
    const b = await idleSession(h, 'pb', 'hi')
    await h.manager.send(b.id, `look at ${sessionLinkOf(a.id)}`)
    h.runs.at(-1)!.emit(resultSuccess(b.id))
    await flush()
    const b2 = await h.manager.continueOnAccount(b.id, 'p1')
    expect(h.grants.has(b2.id, a.id)).toBe(true)
  })

  it('after a handover of the target, the reader can read the continuation with no new paste', async () => {
    const h = setup({ handover: true })
    const a = await idleSession(h, 'p1', 'hello from A')
    const b = await idleSession(h, 'pb', 'hi')
    await h.manager.send(b.id, `look at ${sessionLinkOf(a.id)}`)
    const a2 = await h.manager.continueOnAccount(a.id, 'pb')
    expect(h.grants.has(b.id, a2.id)).toBe(false)
    const out = await h.links.service.read(b.id, { link: sessionLinkOf(a2.id) })
    expect(out.isError).toBe(false)
    expect(out.text).toContain(`Link: claunes://session/${a2.id}`)
    const original = await h.links.service.read(b.id, { link: sessionLinkOf(a.id) })
    expect(original.text).toContain(`Continued as: claunes://session/${a2.id}`)
  })
})
