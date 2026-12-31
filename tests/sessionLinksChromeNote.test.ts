import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { mcpSignInNote } from '../src/main/sessions/mcpSignInNote'
import { CHROME_OFF_NOTE, CHROME_SKIPPED_NOTE, chromeNote } from '../src/main/sessions/chrome'
import type { SessionManager } from '../src/main/sessions/manager'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { linkHandlersOf, linkInstructions, linkServer } from '../src/main/sessionLinks/server'
import type { LinkResult, LinkService } from '../src/main/sessionLinks/service'
import type { SessionSummary } from '../src/shared/contracts'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 64, B1-B3: a real session whose profile has Chrome off (or whose copy skipped it) is told so in the instructions of the link server.

/** `server.ts:15` as of 0.7.15, copied here on purpose: the note is added to it, never replaces it. */
const TODAY =
  "A link like dozer://session/<id> in the user's message names another Dozer session; use these dozer-links tools for it, never SendMessage or ListAgents. A link that ends in @<computer> names a session on another computer; use the link exactly as given. Use read_session to see it and wait_for_session to wait for it. Read-only. Use start_session when the user asks to do something in a nested session, or with a space from list_spaces to start a fresh linked session there; when more than one space could fit, ask the user with AskUserQuestion first."

const OFF_LITERAL =
  'Claude in Chrome is off for the profile of this session, so it has no mcp__claude-in-chrome__* browser tools. When a task needs the browser, tell the user that the switch Claude in Chrome in the profile form turns it on for sessions started after that, nested sessions included. Do not start claude --chrome or another browser bridge from Bash on your own: it runs outside the approval cards of Dozer. Do it only when the user asks for it.'
const SKIPPED_LITERAL =
  'Claude in Chrome is on for the profile of this session, but this copy of Dozer is not the app in /Applications and started the session without it, so it has no mcp__claude-in-chrome__* browser tools. When a task needs the browser, tell the user. Do not start claude --chrome or another browser bridge from Bash on your own: it runs outside the approval cards of Dozer. Do it only when the user asks for it.'

const SIGN_IN = { configDir: makeAccount({ id: 'a1' }).configDir, account: makeAccount({ id: 'a1' }).label }

describe('chromeNote (B1)', () => {
  it('is undefined for a chat, whatever the launch', () => {
    expect(chromeNote(true, 'off')).toBeUndefined()
    expect(chromeNote(true, 'on')).toBeUndefined()
    expect(chromeNote(true, 'skipped')).toBeUndefined()
  })
  it('is undefined for a real session with Chrome on', () => {
    expect(chromeNote(false, 'on')).toBeUndefined()
  })
  it('is the launch for a real session with Chrome off or skipped', () => {
    expect(chromeNote(false, 'off')).toBe('off')
    expect(chromeNote(false, 'skipped')).toBe('skipped')
  })
})

describe('linkInstructions (B2)', () => {
  it('without a chrome note it is today\'s string, nested or not', () => {
    expect(linkInstructions({ nest: false })).toBe(TODAY)
    expect(linkInstructions({ nest: true })).toBe(`${TODAY} Use mark_session_done on a nested or linked session you started once its work is finished.`)
  })
  it('chrome off: today\'s string, a space and CHROME_OFF_NOTE, which is the literal of B2', () => {
    expect(CHROME_OFF_NOTE).toBe(OFF_LITERAL)
    expect(linkInstructions({ nest: true, chrome: 'off' })).toBe(`${TODAY} Use mark_session_done on a nested or linked session you started once its work is finished. ${CHROME_OFF_NOTE}`)
  })
  it('chrome skipped: today\'s string, a space and CHROME_SKIPPED_NOTE, which is the literal of B2', () => {
    expect(CHROME_SKIPPED_NOTE).toBe(SKIPPED_LITERAL)
    expect(linkInstructions({ nest: false, chrome: 'skipped' })).toBe(`${TODAY} ${CHROME_SKIPPED_NOTE}`)
  })
  // Slice 96a (B2.1): the sign-in note comes last, after a space.
  it('a sign-in note: today\'s string, a space and the note; with chrome off the Chrome note comes first', () => {
    const signIn = { configDir: '/h/.dozer/accounts/a1/claude', account: 'iFacto.Dev' }
    expect(linkInstructions({ nest: false, signIn })).toBe(`${TODAY} ${mcpSignInNote(signIn)}`)
    expect(linkInstructions({ nest: false, chrome: 'off', signIn })).toBe(`${TODAY} ${CHROME_OFF_NOTE} ${mcpSignInNote(signIn)}`)
  })
})

describe('linkServer with a chrome note (B2)', () => {
  it('still exposes read and wait handlers, and no start handler', () => {
    const service = {
      read: async (): Promise<LinkResult> => ({ text: 'r', isError: false }),
      wait: async (): Promise<LinkResult> => ({ text: 'w', isError: false })
    } as unknown as LinkService
    const handlers = linkHandlersOf(linkServer(service, 'r', { nest: false, chrome: 'off' }))!
    expect(typeof handlers.read).toBe('function')
    expect(typeof handlers.wait).toBe('function')
    expect(handlers.start).toBeUndefined()
  })
})

describe('the launch passes the note (B3)', () => {
  let dir: string
  let cdb: DozerDb
  beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-chrome-note-')))
    cdb = openDatabase(join(dir, 'dozer.db'))
  })
  afterEach(() => {
    cdb.close()
    rmSync(dir, { recursive: true, force: true })
  })

  function setup(opts: { chromeEnabled: boolean; chromeAllowed?: boolean }) {
    const accounts = [makeAccount({ id: 'a1' })]
    const profiles = [makeProfile({ id: 'p1', accountId: 'a1', chromeEnabled: opts.chromeEnabled })]
    const holder: { manager?: SessionManager } = {}
    const real = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
    const serverFor = vi.fn(real.serverFor.bind(real))
    const links = { ...real, serverFor }
    const chat = join(dir, 'chat-cwd')
    mkdirSync(chat, { recursive: true })
    const h = createHarness(profiles, accounts, { sessionLinks: links, chatFolder: () => chat, ...(opts.chromeAllowed ? { chromeAllowed: true } : {}) })
    holder.manager = h.manager
    return { ...h, serverFor }
  }
  const start = (h: ReturnType<typeof setup>) => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hello' })

  it('a profile with the switch off: { nest: true, chrome: "off" }', async () => {
    const h = setup({ chromeEnabled: false })
    const s = await start(h)
    expect(h.serverFor).toHaveBeenCalledWith(s.id, { nest: true, message: true, chrome: 'off', signIn: SIGN_IN })
  })

  it('the switch on in the installed app: { nest: true } with no chrome key', async () => {
    const h = setup({ chromeEnabled: true, chromeAllowed: true })
    const s = await start(h)
    expect(h.serverFor).toHaveBeenCalledWith(s.id, { nest: true, message: true, signIn: SIGN_IN })
    expect('chrome' in (h.serverFor.mock.calls[0]![1] as object)).toBe(false)
  })

  it('the switch on in a copy that is not the installed app: { nest: true, chrome: "skipped" }', async () => {
    const h = setup({ chromeEnabled: true })
    const s = await start(h)
    expect(h.serverFor).toHaveBeenCalledWith(s.id, { nest: true, message: true, chrome: 'skipped', signIn: SIGN_IN })
  })

  it('a chat: { nest: false } with no chrome key', async () => {
    const h = setup({ chromeEnabled: false })
    const s = await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    expect(h.serverFor).toHaveBeenCalledWith(s.id, { nest: false, message: false })
    expect('chrome' in (h.serverFor.mock.calls[0]![1] as object)).toBe(false)
    expect('signIn' in (h.serverFor.mock.calls[0]![1] as object)).toBe(false)
  })

  it('a nested child of a parent whose profile is off: { nest: false, chrome: "off" }', async () => {
    const h = setup({ chromeEnabled: false })
    const parent = await start(h)
    const promise = h.manager.startNested(parent.id, { title: 'Child', prompt: 'do it' })
    for (let i = 0; i < 6; i++) await flush()
    const card = h.requests(parent.id).at(-1)!
    await h.manager.answer(parent.id, card.id, { kind: 'allow_once' })
    expect((await promise).isError).toBe(false)
    const child = h.manager.list().find((x: SessionSummary) => x.parentSessionId === parent.id)!
    expect(h.serverFor).toHaveBeenCalledWith(child.id, { nest: true, message: true, chrome: 'off', signIn: SIGN_IN })
  })
})
