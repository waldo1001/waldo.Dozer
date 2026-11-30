import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'

// The IPC handlers of `sessions` run against the manager of the test and a spy for `recordStart`.
const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...args: unknown[]) => Promise<unknown>>(), manager: null as unknown, recordStart: null as unknown }))
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, fn: (event: unknown, ...args: unknown[]) => Promise<unknown>) => ipc.handlers.set(channel, (...args) => fn({}, ...args)) }, dialog: {} }))
vi.mock('../src/main/sessions/singleton', () => ({ sessionManager: () => ipc.manager }))
vi.mock('../src/main/spaces/instance', () => ({ spacesService: () => ({ recordStart: (...args: unknown[]) => (ipc.recordStart as (...a: unknown[]) => void)(...args) }) }))
vi.mock('../src/main/db', () => ({ projectsRepo: { recent: () => [] } }))

import type { HandoverCopyResult } from '../src/main/handover/copy'
import type { HandoverSource } from '../src/main/handover/source'
import { paths } from '../src/main/platform/paths'
import { CHAT_SYSTEM_PROMPT, CHAT_TOOLS, chatFolder } from '../src/main/sessions/chat'
import type { HandoverDeps } from '../src/main/sessions/manager'
import type { Account, ChatEvent, SessionSummary } from '../src/shared/contracts'
import { resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile, settingsOf } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

/** Slice 45c, B21-B23 (decisions 317-344): a chat continues on another account, never on a profile. */

const notices = (events: ChatEvent[]) => events.flatMap((e) => (e.type === 'notice' ? [e] : []))
const SOURCE: HandoverSource = { kind: 'account', files: [{ relPath: 'projects/-chat-cwd/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 2048 }], bytes: 2048 }
const COPIED: HandoverCopyResult = { from: 'account', files: 1, reused: 0, bytes: 2048 }

interface Options {
  accountB?: Partial<Account>
  locate?: HandoverSource | undefined
}

function setup(options: Options = {}) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chathandover-')))
  const chat = join(home, 'chat-cwd')
  mkdirSync(chat)
  const accounts = [
    makeAccount({ id: 'a1', label: 'Alpha' }),
    makeAccount({ id: 'b1', label: 'Beta', configDir: '/tmp/claunes-test/accounts/b1/claude', ...options.accountB }),
    makeAccount({ id: 'c1', label: 'Gamma', configDir: '/tmp/claunes-test/accounts/c1/claude' })
  ]
  const profiles = [makeProfile({ id: 'p1', name: 'On Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'On Beta', accountId: 'b1' })]
  const calls = { locate: 0, copy: 0, copiedTo: [] as string[] }
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => accounts,
    locate: async () => {
      calls.locate += 1
      return 'locate' in options ? options.locate : SOURCE
    },
    copy: async (_source, target) => {
      calls.copy += 1
      calls.copiedTo.push(target.id)
      return COPIED
    }
  }
  const h = createHarness(profiles, accounts, { handover, chatFolder: () => chat })
  return { ...h, handover, calls, chat, accounts }
}

/** A chat on Alpha that answered once, so it has a transcript. */
async function ranChat(h: ReturnType<typeof setup>, message = 'What is the capital of Peru?'): Promise<SessionSummary> {
  const s = await h.manager.startChat({ accountId: 'a1', firstMessage: message })
  const run = h.runs[0]!
  run.emit(systemInit(s.id))
  run.emit(resultSuccess(s.id))
  await flush()
  return s
}

const get = (h: { manager: ReturnType<typeof setup>['manager'] }, id: string): SessionSummary => h.manager.list().find((x) => x.id === id)!

describe('continueChatOnAccount (B22)', () => {
  it('copies the transcript to the account, creates the chat continuation with no profile in the chat folder, and marks the source Done', async () => {
    const h = setup()
    const s = await ranChat(h)
    const created = await h.manager.continueChatOnAccount(s.id, 'b1')

    expect(h.calls.copy).toBe(1)
    expect(h.calls.copiedTo).toEqual(['b1'])
    expect(created).toMatchObject({
      profileId: '', accountId: 'b1', projectPath: h.chat, title: 'What is the capital of Peru?', origin: 'claunes',
      status: 'idle', unread: false, needsMeSince: null, model: null, permissionMode: 'default', endedAt: null, turns: 0, started: false, continuedFromId: s.id, usageLimit: null
    })
    expect(created.id).not.toBe(s.id)
    expect(h.repository.get(created.id)).toMatchObject({ profileId: '', projectPath: h.chat, continuedFromId: s.id, started: false, accountId: 'b1' })
    expect(h.manager.isChat(created)).toBe(true)

    expect(get(h, s.id)).toMatchObject({ status: 'done', unread: false, needsMeSince: null })
    expect(get(h, s.id).endedAt).not.toBeNull()
    expect(notices(h.events(s.id)).map((n) => n.text)).toContain('Continued on Beta as a new chat.')
    expect(notices(h.events(s.id)).map((n) => n.text)).not.toContain('Continued on Beta as a new session.')
    expect(notices(h.events(created.id))[0]!.text).toMatch(/^Continued from “What is the capital of Peru\?” on Alpha\. The whole conversation was copied \(2\.0 KB, from the account\)\./)
    expect(h.runs).toHaveLength(1) // nothing was launched for the continuation yet
  })

  it('the first send of the continuation resumes the source id as a fork, on the new account, with the chat options and no profile setup', async () => {
    const h = setup()
    const s = await ranChat(h)
    const created = await h.manager.continueChatOnAccount(s.id, 'b1')
    await h.manager.send(created.id, 'and in Chile?')
    await flush()
    expect(h.runs).toHaveLength(2)
    const o = h.runs[1]!.options
    expect(o).toMatchObject({ resume: s.id, forkSession: true, sessionId: created.id, cwd: h.chat, permissionMode: 'default', settingSources: [] })
    expect(o.tools).toEqual([...CHAT_TOOLS])
    expect(o.allowedTools).toEqual([...CHAT_TOOLS])
    expect(o.systemPrompt).toBe(CHAT_SYSTEM_PROMPT)
    expect(o.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/b1/claude')
    expect(settingsOf(o)).toMatchObject({ disableAllHooks: true })
    expect(h.prepared).toEqual([]) // no profile setup is built for the continuation

    // later sends resume the new id
    h.runs[1]!.emit(systemInit(created.id))
    h.runs[1]!.emit(resultSuccess(created.id))
    await flush()
    h.runs[1]!.end()
    await flush()
    await h.manager.send(created.id, 'thanks')
    await flush()
    expect(h.runs[2]!.options).toMatchObject({ resume: created.id, cwd: h.chat })
    expect(h.runs[2]!.options.forkSession).toBeUndefined()
    expect(h.runs[2]!.options.tools).toEqual([...CHAT_TOOLS])
  })

  it('the account must be another one, live and logged in, and not ~/.claude: nothing is copied, no record is added, the source keeps running', async () => {
    const h = setup()
    const s = await ranChat(h)
    const before = h.manager.list().length
    await expect(h.manager.continueChatOnAccount(s.id, 'a1')).rejects.toThrow('Pick another account: the chat already runs on this one.')
    await expect(h.manager.continueChatOnAccount(s.id, 'nope')).rejects.toThrow('The account of this chat no longer exists.')
    expect(h.calls.copy).toBe(0)
    expect(h.manager.list()).toHaveLength(before)
    expect(h.runs[0]!.closed).toBe(false)
    expect(get(h, s.id).status).toBe('idle')

    const needs = setup({ accountB: { lastAuthState: 'needs_login' } })
    const n = await ranChat(needs)
    await expect(needs.manager.continueChatOnAccount(n.id, 'b1')).rejects.toThrow('Beta is not logged in. Log in to it first.')
    expect(needs.calls.copy).toBe(0)

    const src = setup({ accountB: { configDir: paths.defaultClaudeDir() } })
    const q = await ranChat(src)
    await expect(src.manager.continueChatOnAccount(q.id, 'b1')).rejects.toThrow(/~\/\.claude/)
    expect(src.calls.copy).toBe(0)
  })

  it('a session that is not a chat is refused: only a chat continues on an account directly', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'build it' })
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    await expect(h.manager.continueChatOnAccount(s.id, 'b1')).rejects.toThrow('Only a chat continues on an account directly.')
    expect(h.calls.copy).toBe(0)
    expect(h.manager.list()).toHaveLength(1)
    expect(h.runs[0]!.closed).toBe(false)
  })

  it('without a handover dependency it says so', async () => {
    const h = createHarness([makeProfile()], [makeAccount()], { chatFolder: () => '/nowhere/chat-cwd' })
    await expect(h.manager.continueChatOnAccount('x', 'a1')).rejects.toThrow('Continuing on another account is not available.')
  })
})

describe('continueOnAccount on a chat (B22): a chat has no profile', () => {
  it('rejects with "Pick an account", copies nothing, builds no continuation and leaves the chat running', async () => {
    const h = setup()
    const s = await ranChat(h)
    const before = h.manager.list().map((x) => x.id)
    await expect(h.manager.continueOnAccount(s.id, 'pb')).rejects.toThrow('Pick an account: a chat has no profile.')
    await expect(h.manager.continueOnAccount(s.id, 'p1')).rejects.toThrow('Pick an account: a chat has no profile.')
    expect(h.calls.copy).toBe(0)
    expect(h.calls.locate).toBe(0)
    expect(h.manager.list().map((x) => x.id)).toEqual(before)
    expect(h.runs[0]!.closed).toBe(false)
    expect(get(h, s.id).status).toBe('idle')
  })

  it('a regular session still continues on a profile with the old notice text', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'build it' })
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    const created = await h.manager.continueOnAccount(s.id, 'pb')
    expect(created).toMatchObject({ profileId: 'pb', accountId: 'b1', projectPath: '/tmp/project', continuedFromId: s.id })
    expect(h.calls.copiedTo).toEqual(['b1'])
    expect(notices(h.events(s.id)).map((n) => n.text)).toContain('Continued on Beta as a new session.')
    expect(notices(h.events(created.id))[0]!.text).toContain('Continued from “build it” on Alpha.')
  })
})

describe('the wording of a chat (B23)', () => {
  it('a chat that never ran', async () => {
    const h = setup()
    const s = await h.manager.startChat({ accountId: 'a1' })
    const text = 'This chat has no conversation yet. Start a new chat on the other account instead.'
    await expect(h.manager.handoverPreview(s.id)).resolves.toMatchObject({ blockedReason: text })
    await expect(h.manager.continueChatOnAccount(s.id, 'b1')).rejects.toThrow(text)
    expect(h.calls.copy).toBe(0)
  })

  it('a chat that is still working', async () => {
    const h = setup()
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'busy' })
    const text = 'Stop the chat first: it is still working.'
    await expect(h.manager.handoverPreview(s.id)).resolves.toMatchObject({ blockedReason: text })
    await expect(h.manager.continueChatOnAccount(s.id, 'b1')).rejects.toThrow(text)
    expect(h.runs[0]!.closed).toBe(false)
  })

  it('a transcript that is nowhere to be found', async () => {
    const h = setup({ locate: undefined })
    const s = await ranChat(h)
    const text = 'The transcript of this chat is gone from its account and the archive has no copy, so it cannot be continued elsewhere.'
    await expect(h.manager.handoverPreview(s.id)).resolves.toMatchObject({ blockedReason: text })
    await expect(h.manager.continueChatOnAccount(s.id, 'b1')).rejects.toThrow(text)
    expect(h.calls.copy).toBe(0)
  })
})

describe('the chat folder is unavailable: a chat still never continues on a profile (fail closed)', () => {
  const CHAT_ID = '77777777-7777-4777-8777-777777777777'
  function brokenSetup() {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-chathandover-broken-')))
    writeFileSync(join(home, 'chat-cwd'), 'not a folder') // the chat folder cannot be made
    const h = setup()
    const broken = createHarness(h.profiles, h.accounts, { handover: h.handover, chatFolder: () => chatFolder({ CLAUNES_HOME: home }), repository: h.repository })
    // A stored chat: no profile, in the folder the chat folder would be.
    h.repository.upsert(summary({ id: CHAT_ID, profileId: '', accountId: 'a1', projectPath: join(home, 'chat-cwd'), title: 'old chat', origin: 'claunes', status: 'idle', turns: 2, started: true }))
    return { ...broken, calls: h.calls }
  }

  it('continueOnAccount with a profile id rejects with "Pick an account", locates and copies nothing, builds no continuation', async () => {
    const h = brokenSetup()
    const before = h.repository.list().map((x) => x.id)
    await expect(h.manager.continueOnAccount(CHAT_ID, 'pb')).rejects.toThrow('Pick an account: a chat has no profile.')
    expect(h.calls.locate).toBe(0)
    expect(h.calls.copy).toBe(0)
    expect(h.repository.list().map((x) => x.id)).toEqual(before)
    expect(h.runs).toHaveLength(0)
  })

  it('continueChatOnAccount is refused too (nothing is a chat without the folder)', async () => {
    const h = brokenSetup()
    await expect(h.manager.continueChatOnAccount(CHAT_ID, 'b1')).rejects.toThrow('Only a chat continues on an account directly.')
    expect(h.calls.copy).toBe(0)
  })

  it('the preview offers no profile to a session without a profile, and says why', async () => {
    const h = brokenSetup()
    const preview = await h.manager.handoverPreview(CHAT_ID)
    expect(preview.targets).toEqual([])
    expect(preview.blockedReason).toBe('Chats are unavailable: the chat folder could not be made.')
  })
})

describe('the re-check after the stop wait (B23)', () => {
  /** The source is working again when its stream ended: the only way to reach the check "nothing may have revived the source". */
  async function revived(h: ReturnType<typeof setup>, id: string): Promise<void> {
    const live = (h.manager as unknown as { sessions: Map<string, { summary: SessionSummary; pumpDone?: Promise<void> }> }).sessions.get(id)!
    // A macrotask: the first check of the handover (microtasks only) has passed by then.
    live.pumpDone = new Promise<void>((resolve) =>
      setTimeout(() => {
        live.summary.status = 'working'
        resolve()
      }, 0)
    )
  }

  it('a chat says "Stop the chat first: it is still working."', async () => {
    const h = setup()
    const s = await ranChat(h)
    await revived(h, s.id)
    await expect(h.manager.continueChatOnAccount(s.id, 'b1')).rejects.toThrow('Stop the chat first: it is still working.')
    expect(h.calls.copy).toBe(0)
    expect(h.manager.list()).toHaveLength(1)
  })

  it('a regular session keeps "Stop the session first: it is still working."', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'x' })
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    await revived(h, s.id)
    await expect(h.manager.continueOnAccount(s.id, 'pb')).rejects.toThrow('Stop the session first: it is still working.')
    expect(h.calls.copy).toBe(0)
  })
})

describe('handoverPreview of a chat (B21)', () => {
  it('answers no profile targets and the logged-in accounts other than its own', async () => {
    const h = setup({ accountB: { lastAuthState: 'needs_login' } })
    const s = await ranChat(h)
    const preview = await h.manager.handoverPreview(s.id)
    expect(preview).toEqual({ targets: [], accountTargets: ['c1'], source: 'account', transcriptBytes: 2048, blockedReason: null })
    expect(h.calls.copy).toBe(0)
  })

  it('a regular session keeps its profile targets and gets no accountTargets', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'x' })
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    const preview = await h.manager.handoverPreview(s.id)
    expect(preview.targets).toEqual([{ profileId: 'pb', accountId: 'b1' }])
    expect(preview).not.toHaveProperty('accountTargets')
  })
})

describe('the IPC handlers (B22): recordStart is for sessions only', () => {
  // One registration for the describe: the shared api router (slice 122b) refuses a second registration of `sessions:*`,
  // and a fresh import per test timed out on a loaded Windows runner (slice 124). The handlers read ipc.manager at call time.
  beforeAll(async () => {
    const { registerSessions } = await import('../src/main/ipc/sessions')
    ipc.handlers.clear()
    registerSessions()
  })

  function handlers(h: ReturnType<typeof setup>) {
    ipc.manager = h.manager
    const recordStart = vi.fn()
    ipc.recordStart = recordStart
    const call = (name: string, ...args: unknown[]) => ipc.handlers.get(`sessions:${name}`)!(...args)
    return { call, recordStart }
  }

  it('continueChatOnAccount continues the chat and never records a project', async () => {
    const h = setup()
    const s = await ranChat(h)
    const { call, recordStart } = await handlers(h)
    const created = (await call('continueChatOnAccount', s.id, 'b1')) as SessionSummary
    expect(created).toMatchObject({ profileId: '', accountId: 'b1', projectPath: h.chat, continuedFromId: s.id })
    expect(recordStart).not.toHaveBeenCalled()
  })

  it('continueChatOnAccount validates its arguments before reaching the manager', async () => {
    const h = setup()
    const s = await ranChat(h)
    const { call } = await handlers(h)
    await expect(call('continueChatOnAccount', s.id, '')).rejects.toThrow()
    await expect(call('continueChatOnAccount', 7, 'b1')).rejects.toThrow()
    expect(h.calls.copy).toBe(0)
  })

  it('continueOnAccount on a chat rejects, records no project, and builds no continuation', async () => {
    const h = setup()
    const s = await ranChat(h)
    const { call, recordStart } = await handlers(h)
    await expect(call('continueOnAccount', s.id, 'pb')).rejects.toThrow('Pick an account: a chat has no profile.')
    expect(recordStart).not.toHaveBeenCalled()
    expect(h.manager.list()).toHaveLength(1)
    expect(h.calls.copy).toBe(0)
  })

  it('continueOnAccount on a regular session still records its project', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'x' })
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    const { call, recordStart } = await handlers(h)
    await call('continueOnAccount', s.id, 'pb')
    expect(recordStart).toHaveBeenCalledWith({ projectPath: '/tmp/project', profileId: 'pb' })
  })
})
