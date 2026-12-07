import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type ClaunesDb } from '../src/main/db/database'
import type { HandoverDeps, SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { registeredBrowserTools, type BrowserPort } from '../src/main/browser/server'
import type { BrowserMode, PermissionRequest } from '../src/shared/contracts'
import { BROWSER_SERVER, browserToolName } from '../src/shared/browser'
import { LINK_SERVER } from '../src/main/sessionLinks/server'
import { rateLimitEvent, resultError, resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile, type FakeRun } from './fakes/sessionsHarness'

// Slice 112a, B5: the manager gives a session the browser server and its read tools, asks for the action tools, and closes the page when a session ends.

let dir: string
let cdb: ClaunesDb
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-browser-mgr-')))
  cdb = openDatabase(join(dir, 'claunes.db'))
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

const READ_NAMES = registeredBrowserTools('read').map(browserToolName)
const ACTION_NAMES = registeredBrowserTools('action').map(browserToolName)
const CLICK = browserToolName('click')

function stubPort() {
  const config = { type: 'sdk', name: BROWSER_SERVER, instance: {} }
  const port = { serverFor: vi.fn(() => config as never), close: vi.fn() } satisfies BrowserPort
  return { port, config }
}

function setup(opts: { browserMode?: BrowserMode; chromeEnabled?: boolean; chromeAllowed?: boolean; withBrowser?: boolean; accountOver?: Parameters<typeof makeAccount>[0]; handover?: HandoverDeps } = {}) {
  const accounts = [makeAccount({ id: 'a1', label: 'Dynex', ...(opts.accountOver ?? {}) }), makeAccount({ id: 'b1', label: 'Beta', configDir: '/tmp/claunes-test/accounts/b1/claude' })]
  const profiles = [
    makeProfile({ id: 'p1', accountId: 'a1', ...(opts.browserMode === undefined ? {} : { browserMode: opts.browserMode }), chromeEnabled: opts.chromeEnabled ?? false }),
    makeProfile({ id: 'pb', name: 'On Beta', accountId: 'b1' })
  ]
  const holder: { manager?: SessionManager } = {}
  const real = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const linkServerFor = vi.fn(real.serverFor.bind(real))
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const { port, config } = stubPort()
  const h = createHarness(profiles, accounts, {
    sessionLinks: { ...real, serverFor: linkServerFor },
    chatFolder: () => chat,
    ...(opts.chromeAllowed ? { chromeAllowed: true } : {}),
    ...(opts.withBrowser === false ? {} : { browser: port }),
    ...(opts.handover ? { handover: opts.handover } : {})
  })
  holder.manager = h.manager
  return { ...h, port, config, linkServerFor }
}
type H = ReturnType<typeof setup>

const startSession = (h: H) => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'go' })
const lastRun = (h: H): FakeRun => h.runs[h.runs.length - 1]!

function ask(run: FakeRun, toolName: string, input: Record<string, unknown> = { x: 1, y: 1 }): Promise<PermissionResult | null> {
  return run.options.canUseTool!(toolName, input, { signal: new AbortController().signal, toolUseID: `toolu_${Math.random().toString(36).slice(2)}`, suggestions: [] } as unknown as Parameters<NonNullable<typeof run.options.canUseTool>>[2]) as Promise<PermissionResult | null>
}
const pending = (h: H, id: string): PermissionRequest[] => (h.manager as unknown as { broker: { pending(id: string): PermissionRequest[] } }).broker.pending(id)

describe('the server at launch (T31)', () => {
  it('a profile without the field gets the browser server and the three read tools allowed, and not the nine action tools', async () => {
    const h = setup()
    const s = await startSession(h)
    const options = h.runs[0]!.options
    expect(Object.keys(options.mcpServers ?? {}).sort()).toEqual([BROWSER_SERVER, LINK_SERVER].sort())
    expect(options.mcpServers![BROWSER_SERVER]).toBe(h.config)
    expect(h.port.serverFor).toHaveBeenCalledWith(s.id, { chat: false, chrome: false })
    for (const name of READ_NAMES) expect(options.allowedTools).toContain(name)
    for (const name of ACTION_NAMES) expect(options.allowedTools).not.toContain(name)
    expect(options.allowedTools).toContain('mcp__claunes-links__read_session')
  })

  it('T5: read_page, wait_for and read_table are allowed at launch', async () => {
    const h = setup()
    await startSession(h)
    const allowed = h.runs[0]!.options.allowedTools
    expect(allowed).toContain('mcp__claunes-browser__read_page')
    expect(allowed).toContain('mcp__claunes-browser__wait_for')
    expect(allowed).toContain('mcp__claunes-browser__read_table')
  })

  it('T8: browserMode no gives neither the server nor the tools', async () => {
    const h = setup({ browserMode: 'no' })
    await startSession(h)
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[BROWSER_SERVER]).toBeUndefined()
    expect(h.port.serverFor).not.toHaveBeenCalled()
    for (const name of READ_NAMES) expect(options.allowedTools).not.toContain(name)
  })

  it('T8: standard, dark and the field absent each give the server and the tools', async () => {
    for (const browserMode of ['standard', 'dark', undefined] as const) {
      const h = setup(browserMode === undefined ? {} : { browserMode })
      await startSession(h)
      expect(h.runs[0]!.options.mcpServers?.[BROWSER_SERVER]).toBe(h.config)
      for (const name of READ_NAMES) expect(h.runs[0]!.options.allowedTools).toContain(name)
    }
  })

  it('a chat has both whatever any profile says, and is told it is a chat', async () => {
    const h = setup({ browserMode: 'no' })
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    const options = h.runs[0]!.options
    expect(options.mcpServers?.[BROWSER_SERVER]).toBe(h.config)
    expect(h.port.serverFor).toHaveBeenCalledWith(s.id, { chat: true, chrome: false })
    for (const name of READ_NAMES) expect(options.allowedTools).toContain(name)
    expect(options.allowedTools).toContain('WebSearch') // the chat tools stay
  })

  it('without a port nothing changes', async () => {
    const h = setup({ withBrowser: false })
    await startSession(h)
    expect(Object.keys(h.runs[0]!.options.mcpServers ?? {})).toEqual([LINK_SERVER])
    for (const name of READ_NAMES) expect(h.runs[0]!.options.allowedTools).not.toContain(name)
  })

  it('tells the server whether Claude in Chrome is on', async () => {
    const h = setup({ chromeEnabled: true, chromeAllowed: true })
    const s = await startSession(h)
    expect(h.port.serverFor).toHaveBeenCalledWith(s.id, { chat: false, chrome: true })
  })
})

describe('asking for the action tools (T32)', () => {
  it('a read tool is in allowedTools, so the CLI never asks canUseTool for it', async () => {
    const h = setup()
    await startSession(h)
    expect(h.runs[0]!.options.allowedTools).toEqual(expect.arrayContaining(READ_NAMES))
  })

  it('a click raises a card with the session button and no always-allow; allow_session holds for the next click; allow_always throws', async () => {
    const h = setup()
    const s = await startSession(h)
    const run = lastRun(h)
    const first = ask(run, CLICK)
    await flush()
    const [card] = h.requests(s.id)
    expect(card).toMatchObject({ toolName: CLICK, offersSession: true })
    expect(card!.alwaysOn).toBeUndefined()
    await expect(h.manager.answer(s.id, card!.id, { kind: 'allow_always' })).rejects.toThrow('Always allow is only offered for connector tools.')
    expect(pending(h, s.id)).toHaveLength(1)
    await h.manager.answer(s.id, card!.id, { kind: 'allow_session' })
    await expect(first).resolves.toMatchObject({ behavior: 'allow' })
    await expect(ask(run, CLICK, { x: 5, y: 6 })).resolves.toEqual({ behavior: 'allow', updatedInput: { x: 5, y: 6 } })
    expect(h.requests(s.id)).toHaveLength(1)
  })

  it('a grant of one tool is not a grant of another', async () => {
    const h = setup()
    const s = await startSession(h)
    const run = lastRun(h)
    const first = ask(run, CLICK)
    await flush()
    await h.manager.answer(s.id, h.requests(s.id)[0]!.id, { kind: 'allow_session' })
    await first
    void ask(run, browserToolName('type'), { text: 'x' })
    await flush()
    expect(h.requests(s.id)).toHaveLength(2)
  })

  it('the always-allowed list of the account is never read for a browser tool', async () => {
    const h = setup({ accountOver: { alwaysAllowedTools: [CLICK] } })
    const s = await startSession(h)
    void ask(lastRun(h), CLICK)
    await flush()
    expect(h.requests(s.id)).toHaveLength(1)
  })

  it('a chat asks too', async () => {
    const h = setup()
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    void ask(lastRun(h), browserToolName('navigate'), { url: 'example.com' })
    await flush()
    expect(h.requests(s.id)[0]).toMatchObject({ toolName: browserToolName('navigate'), offersSession: true })
    expect(h.requests(s.id)[0]!.alwaysOn).toBeUndefined()
  })

  it('the link tools still ask nothing', async () => {
    const h = setup()
    const s = await startSession(h)
    await expect(ask(lastRun(h), 'mcp__claunes-links__read_session', { link: 'x' })).resolves.toMatchObject({ behavior: 'allow' })
    expect(h.requests(s.id)).toHaveLength(0)
  })
})

describe('the Chrome note (T33)', () => {
  it('with the browser on, the link server is built without a chrome note', async () => {
    const h = setup({ chromeEnabled: false })
    const s = await startSession(h)
    expect(h.linkServerFor).toHaveBeenCalledTimes(1)
    const opts = h.linkServerFor.mock.calls[0]![1] as object
    expect('chrome' in opts).toBe(false)
    expect(h.linkServerFor.mock.calls[0]![0]).toBe(s.id)
  })

  it('with browserMode no the note is back: chrome off', async () => {
    const h = setup({ chromeEnabled: false, browserMode: 'no' })
    await startSession(h)
    expect(h.linkServerFor.mock.calls[0]![1]).toMatchObject({ chrome: 'off' })
  })

  it('without a browser port the note is as before the slice', async () => {
    const h = setup({ chromeEnabled: false, withBrowser: false })
    await startSession(h)
    expect(h.linkServerFor.mock.calls[0]![1]).toMatchObject({ chrome: 'off' })
  })
})

describe('closing the page (T34)', () => {
  it('markDone closes the page of that session', async () => {
    const h = setup()
    const s = await startSession(h)
    lastRun(h).emit(systemInit(s.id))
    lastRun(h).emit(resultSuccess(s.id))
    await flush()
    await h.manager.markDone(s.id)
    expect(h.port.close).toHaveBeenCalledWith(s.id)
  })

  it('a handover closes the page of the source and not of the continuation', async () => {
    const accounts = [makeAccount({ id: 'a1', label: 'Dynex' }), makeAccount({ id: 'b1', label: 'Beta', configDir: '/tmp/claunes-test/accounts/b1/claude' })]
    const handover: HandoverDeps = {
      listProfiles: () => [makeProfile({ id: 'p1', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'On Beta', accountId: 'b1' })],
      listAccounts: () => accounts,
      locate: async () => ({ kind: 'account', files: [{ relPath: 'projects/-tmp-project/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 10 }], bytes: 10 }),
      copy: async () => ({ from: 'account', files: 1, reused: 0, bytes: 10 })
    }
    const h = setup({ handover })
    const s = await startSession(h)
    const run = lastRun(h)
    run.emit(systemInit(s.id))
    run.emit(rateLimitEvent(s.id, { status: 'rejected', resetsAt: 1762333500, rateLimitType: 'five_hour' }))
    run.emit(resultError(s.id, ['Usage limit reached']))
    await flush()
    const created = await h.manager.continueOnAccount(s.id, 'pb')
    expect(h.port.close).toHaveBeenCalledTimes(1)
    expect(h.port.close).toHaveBeenCalledWith(s.id)
    expect(h.port.close).not.toHaveBeenCalledWith(created.id)
  })

  it('a handover that is refused closes nothing', async () => {
    const h = setup()
    const s = await startSession(h)
    await expect(h.manager.continueOnAccount(s.id, 'pb')).rejects.toThrow()
    expect(h.port.close).not.toHaveBeenCalled()
  })
})
