import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { HandoverCopyResult } from '../src/main/handover/copy'
import type { HandoverSource } from '../src/main/handover/source'
import { HANDOVER_DIRECTIONS, chatHandoverTargets, handoverAllowed, handoverTargets, type HandoverDirections } from '../src/main/handover/targets'
import type { HandoverDeps, SessionManagerDeps } from '../src/main/sessions/manager'
import type { Account, AccountProvider, LocalEndpoint, Profile, SessionSummary } from '../src/shared/contracts'
import type { HistoryLoad } from '../src/main/sessions/history'
import { historyEvents } from '../src/main/sessions/history'
import { resultSuccess, systemInit } from './fakes/fakeSdk'
import { summary } from './overviewHelpers'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 186e, B8.8-B8.11: Continue on another account between Claude and local model accounts, and between two local ones.
// Fake SDK, fixtures and a scratch folder only; no server, no login.
const D: HandoverDirections = { toLocal: true, toClaude: true }
const PROVIDERS: AccountProvider[] = ['claude', 'codex', 'copilot', 'local']
const LOCAL_1: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'tok-1', contextWindow: 65536 }
const LOCAL_2: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11501', model: 'test-other:2b', token: 'tok-2', contextWindow: 32768 }
const SOURCE: HandoverSource = { kind: 'account', files: [{ relPath: 'projects/-tmp-project/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 2048 }], bytes: 2048 }
const COPIED: HandoverCopyResult = { from: 'account', files: 1, reused: 0, bytes: 2048 }

let dir: string
const saved = { ...HANDOVER_DIRECTIONS }
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-handover-local-')))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  // A test that turns a direction off does it on the shared object (the manager reads the same one); it goes back to what M1 recorded.
  Object.assign(HANDOVER_DIRECTIONS, saved)
})

function setup(extra: Partial<SessionManagerDeps> = {}, withBare = false) {
  const accounts = [
    makeAccount({ id: 'a1', label: 'Alpha' }),
    makeAccount({ id: 'l1', label: 'Local one', provider: 'local', local: LOCAL_1, configDir: join(dir, 'accounts', 'l1', 'claude') }),
    makeAccount({ id: 'l2', label: 'Local two', provider: 'local', local: LOCAL_2, configDir: join(dir, 'accounts', 'l2', 'claude') }),
    makeAccount({ id: 'l3', label: 'Local down', provider: 'local', local: LOCAL_2, lastAuthState: 'error', lastLocalCheck: 'unreachable', configDir: join(dir, 'accounts', 'l3', 'claude') }),
    ...(withBare ? [makeAccount({ id: 'l4', label: 'Local bare', provider: 'local', configDir: join(dir, 'accounts', 'l4', 'claude') })] : []),
    makeAccount({ id: 'x1', label: 'Codex one', provider: 'codex', configDir: join(dir, 'accounts', 'x1', 'codex') }),
    makeAccount({ id: 'k1', label: 'Copilot one', provider: 'copilot', configDir: join(dir, 'accounts', 'k1', 'copilot') })
  ]
  const profiles = [
    makeProfile({ id: 'pa', name: 'On Alpha', accountId: 'a1', defaultModel: 'opus' }),
    makeProfile({ id: 'pa-plain', name: 'Alpha plain', accountId: 'a1', defaultModel: null }),
    makeProfile({ id: 'pl1', name: 'On local one', accountId: 'l1' }),
    makeProfile({ id: 'pl2', name: 'On local two', accountId: 'l2' }),
    makeProfile({ id: 'pl3', name: 'On local down', accountId: 'l3' }),
    ...(withBare ? [makeProfile({ id: 'pl4', name: 'On local bare', accountId: 'l4' })] : []),
    makeProfile({ id: 'px', name: 'On Codex', accountId: 'x1' }),
    makeProfile({ id: 'pk', name: 'On Copilot', accountId: 'k1' })
  ]
  const chat = join(dir, 'chat-cwd')
  mkdirSync(chat, { recursive: true })
  const calls = { locate: 0, copy: 0 }
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => accounts,
    locate: async () => {
      calls.locate += 1
      return SOURCE
    },
    copy: async () => {
      calls.copy += 1
      return COPIED
    }
  }
  const h = createHarness(profiles, accounts, { handover, chatFolder: () => chat, ...extra })
  return { ...h, accounts, profiles, calls }
}

async function ran(h: ReturnType<typeof setup>, profileId: string, model?: string): Promise<SessionSummary> {
  const s = await h.manager.start({ profileId, projectPath: '/tmp/project', firstMessage: 'build the thing', ...(model ? { model } : {}) })
  const run = h.runs[h.runs.length - 1]!
  run.emit(systemInit(s.id))
  run.emit(resultSuccess(s.id))
  await flush()
  return s
}

async function ranChat(h: ReturnType<typeof setup>, accountId: string): Promise<SessionSummary> {
  const s = await h.manager.startChat({ accountId, firstMessage: 'What is the capital of Peru?' })
  const run = h.runs[h.runs.length - 1]!
  run.emit(systemInit(s.id))
  run.emit(resultSuccess(s.id))
  await flush()
  return s
}

describe('handoverAllowed (B8.9)', () => {
  const allowed = (s: AccountProvider, t: AccountProvider, d: HandoverDirections = D): boolean => handoverAllowed(s, t, d)
  const TRUE_PAIRS = new Set(['claude>claude', 'claude>local', 'local>claude', 'local>local', 'copilot>copilot'])

  it('over all 16 pairs with both directions on: only claude-claude, claude-local, local-claude, local-local and copilot-copilot', () => {
    for (const s of PROVIDERS) for (const t of PROVIDERS) expect(allowed(s, t), `${s} > ${t}`).toBe(TRUE_PAIRS.has(`${s}>${t}`))
  })

  it('with toLocal off only claude-local turns false; the other pairs do not change', () => {
    for (const s of PROVIDERS) for (const t of PROVIDERS) expect(allowed(s, t, { toLocal: false, toClaude: true }), `${s} > ${t}`).toBe(s === 'claude' && t === 'local' ? false : TRUE_PAIRS.has(`${s}>${t}`))
  })

  it('with toClaude off only local-claude turns false; the other pairs do not change', () => {
    for (const s of PROVIDERS) for (const t of PROVIDERS) expect(allowed(s, t, { toLocal: true, toClaude: false }), `${s} > ${t}`).toBe(s === 'local' && t === 'claude' ? false : TRUE_PAIRS.has(`${s}>${t}`))
  })

  it('local to local and Claude to Claude stay allowed with both directions off', () => {
    const off = { toLocal: false, toClaude: false }
    expect(allowed('local', 'local', off)).toBe(true)
    expect(allowed('claude', 'claude', off)).toBe(true)
  })

  it('the recorded result of M1 is both directions on', () => {
    expect(saved).toEqual({ toLocal: true, toClaude: true })
    expect(handoverAllowed('claude', 'local')).toBe(true)
    expect(handoverAllowed('local', 'claude')).toBe(true)
  })
})

describe('handoverTargets and chatHandoverTargets with a local target (B8.9)', () => {
  let accounts: Account[]
  let profiles: Profile[]
  beforeEach(() => {
    ;({ accounts, profiles } = setup())
  })

  it('a Claude source lists a reachable local account, and not a Codex, a Copilot or an unreachable local account', () => {
    expect(handoverTargets(profiles, accounts, 'a1', 'claude', D).map((t) => t.accountId)).toEqual(['l1', 'l2'])
    expect(chatHandoverTargets(accounts, 'a1', 'claude', D)).toEqual(['l1', 'l2'])
  })

  it('with toLocal off a Claude source lists no local account', () => {
    expect(handoverTargets(profiles, accounts, 'a1', 'claude', { toLocal: false, toClaude: true })).toEqual([])
    expect(chatHandoverTargets(accounts, 'a1', 'claude', { toLocal: false, toClaude: true })).toEqual([])
  })

  it('a local source lists another local account and a Claude account', () => {
    expect(handoverTargets(profiles, accounts, 'l1', 'local', D)).toEqual([
      { profileId: 'pa-plain', accountId: 'a1' }, // by account label, then profile name
      { profileId: 'pa', accountId: 'a1' },
      { profileId: 'pl2', accountId: 'l2' }
    ])
    expect(chatHandoverTargets(accounts, 'l1', 'local', D)).toEqual(['a1', 'l2'])
  })

  it('with toClaude off a local source lists only local accounts', () => {
    expect(chatHandoverTargets(accounts, 'l1', 'local', { toLocal: true, toClaude: false })).toEqual(['l2'])
  })
})

describe('handoverPreview of a local session (B8.9, the mutation)', () => {
  it('lists a second local account and the Claude account, never the account of the session', async () => {
    const h = setup()
    const s = await ran(h, 'pl1')
    const preview = await h.manager.handoverPreview(s.id)
    expect(preview.blockedReason).toBeNull()
    expect(preview.targets.map((t) => t.accountId)).toEqual(['a1', 'a1', 'l2'])
  })

  it('a Claude session lists the local accounts too', async () => {
    const h = setup()
    const s = await ran(h, 'pa')
    expect((await h.manager.handoverPreview(s.id)).targets.map((t) => t.accountId)).toEqual(['l1', 'l2'])
  })

  // With both directions on a Claude source reaches the same accounts as a local one, so the provider of the source only shows
  // when a direction is off: this is the test the mutation of 186e (passing 'claude' again) breaks.
  it('with toClaude off a local session lists only the other local account, a Claude session still lists both local ones', async () => {
    const h = setup()
    const local = await ran(h, 'pl1')
    const claude = await ran(h, 'pa')
    HANDOVER_DIRECTIONS.toClaude = false
    expect((await h.manager.handoverPreview(local.id)).targets.map((t) => t.accountId)).toEqual(['l2'])
    expect((await h.manager.handoverPreview(claude.id)).targets.map((t) => t.accountId)).toEqual(['l1', 'l2'])
  })

  it('with toClaude off a local chat lists only the other local account', async () => {
    const h = setup()
    const s = await ranChat(h, 'l1')
    HANDOVER_DIRECTIONS.toClaude = false
    expect((await h.manager.handoverPreview(s.id)).accountTargets).toEqual(['l2'])
  })

  it('a local chat lists accounts', async () => {
    const h = setup()
    const s = await ranChat(h, 'l1')
    expect((await h.manager.handoverPreview(s.id)).accountTargets).toEqual(['a1', 'l2'])
  })
})

describe('the model of the continuation (B8.11)', () => {
  it('local to a Claude profile with a defaultModel takes it', async () => {
    const h = setup()
    const s = await ran(h, 'pl1')
    const created = await h.manager.continueOnAccount(s.id, 'pa')
    expect(created.model).toBe('opus')
  })

  it('local to a Claude profile without a defaultModel gets null', async () => {
    const h = setup()
    const s = await ran(h, 'pl1')
    expect((await h.manager.continueOnAccount(s.id, 'pa-plain')).model).toBeNull()
  })

  it('a local chat to a Claude account gets null', async () => {
    const h = setup()
    const s = await ranChat(h, 'l1')
    expect((await h.manager.continueChatOnAccount(s.id, 'a1')).model).toBeNull()
  })

  it('a Claude session with model opus to a local account gets the model of that account', async () => {
    const h = setup()
    const s = await ran(h, 'pa', 'opus')
    expect(s.model).toBe('opus')
    const created = await h.manager.continueOnAccount(s.id, 'pl2')
    expect(created).toMatchObject({ accountId: 'l2', model: LOCAL_2.model, profileId: 'pl2', continuedFromId: s.id, started: false })
  })

  it('a Claude chat to a local account gets the model of that account', async () => {
    const h = setup()
    const s = await ranChat(h, 'a1')
    expect((await h.manager.continueChatOnAccount(s.id, 'l1')).model).toBe(LOCAL_1.model)
  })

  it('local to local gets the model of the target account', async () => {
    const h = setup()
    const s = await ran(h, 'pl1')
    expect((await h.manager.continueOnAccount(s.id, 'pl2')).model).toBe(LOCAL_2.model)
  })

  it('Claude to Claude keeps the model of the source', async () => {
    const h = setup()
    h.accounts.push(makeAccount({ id: 'b1', label: 'Beta', configDir: join(dir, 'accounts', 'b1', 'claude') }))
    h.profiles.push(makeProfile({ id: 'pb', name: 'On Beta', accountId: 'b1', defaultModel: 'haiku' }))
    const s = await ran(h, 'pa', 'sonnet')
    expect((await h.manager.continueOnAccount(s.id, 'pb')).model).toBe('sonnet')
  })
})

describe('a direction that is off (B8.10)', () => {
  const REFUSAL = 'A session cannot move between a Claude account and a local model account.'

  it('Claude to local with toLocal off rejects before anything is located, stopped or copied', async () => {
    const h = setup()
    const s = await ran(h, 'pa')
    HANDOVER_DIRECTIONS.toLocal = false
    const before = h.calls.locate
    await expect(h.manager.continueOnAccount(s.id, 'pl1')).rejects.toThrow(REFUSAL)
    expect(h.calls.locate).toBe(before)
    expect(h.calls.copy).toBe(0)
    expect(h.runs[0]!.closed).toBe(false)
  })

  it('local to Claude with toClaude off rejects the same way, for a chat too', async () => {
    const h = setup()
    const s = await ran(h, 'pl1')
    const chat = await ranChat(h, 'l1')
    HANDOVER_DIRECTIONS.toClaude = false
    const before = h.calls.locate
    await expect(h.manager.continueOnAccount(s.id, 'pa')).rejects.toThrow(REFUSAL)
    await expect(h.manager.continueChatOnAccount(chat.id, 'a1')).rejects.toThrow(REFUSAL)
    expect(h.calls.locate).toBe(before)
    expect(h.calls.copy).toBe(0)
  })

  it('local to local still works with both directions off', async () => {
    const h = setup()
    const s = await ran(h, 'pl1')
    HANDOVER_DIRECTIONS.toLocal = false
    HANDOVER_DIRECTIONS.toClaude = false
    expect((await h.manager.continueOnAccount(s.id, 'pl2')).accountId).toBe('l2')
    expect(h.calls.copy).toBe(1)
  })
})

describe('the notice of the continuation (P30, decision 2181)', () => {
  const texts = (h: ReturnType<typeof setup>, id: string): string[] => h.events(id).flatMap((e) => (e.type === 'notice' ? [e.text] : []))
  const TODAY = (from: string): string =>
    `Continued from “build the thing” on ${from}. The whole conversation was copied (2.0 KB, from the account). Your first message re-reads it without the prompt cache, which uses more of this account's usage than a normal turn.`
  const LOCAL = (from: string, n: string): string =>
    `Continued from “build the thing” on ${from}. The whole conversation was copied (2.0 KB, from the account). Your first message re-reads all of it; a long conversation may not fit in this model's context window of ${n} tokens.`

  it('a local target loses the usage sentence and names the context window of its account', async () => {
    const h = setup()
    const s = await ran(h, 'pa')
    const created = await h.manager.continueOnAccount(s.id, 'pl1')
    expect(texts(h, created.id)).toEqual([LOCAL('Alpha', '65,536')])
  })

  it('local to local says the window of the target, not of the source', async () => {
    const h = setup()
    const s = await ran(h, 'pl1')
    const created = await h.manager.continueOnAccount(s.id, 'pl2')
    expect(texts(h, created.id)).toEqual([LOCAL('Local one', '32,768')])
  })

  it('a chat on a local target gets the same text', async () => {
    const h = setup()
    const s = await ranChat(h, 'a1')
    const created = await h.manager.continueChatOnAccount(s.id, 'l2')
    expect(texts(h, created.id)).toEqual([LOCAL('Alpha', '32,768').replace('“build the thing”', '“What is the capital of Peru?”')])
  })

  it('a Claude target after a local source keeps today\'s text', async () => {
    const h = setup()
    const s = await ran(h, 'pl1')
    const created = await h.manager.continueOnAccount(s.id, 'pa')
    expect(texts(h, created.id)).toEqual([TODAY('Local one')])
  })

  it('a local target without a local object falls back to today\'s text', async () => {
    const h = setup({}, true)
    const s = await ran(h, 'pa')
    const created = await h.manager.continueOnAccount(s.id, 'pl4')
    expect(texts(h, created.id)).toEqual([TODAY('Alpha')])
  })
})

describe('the notice rebuilt when a continuation loads (P30, decision 2181)', () => {
  const at = '2026-12-17T10:00:00.000Z'
  const loaded: HistoryLoad = { kind: 'loaded', events: [], from: 'account', dropped: 0 }
  const LOCAL_TEXT = "Continued from another account: the conversation above was copied here. Your first message re-reads all of it; a long conversation may not fit in this model's context window."
  const CLAUDE_TEXT = "Continued from another account: the conversation above was copied here. Your first message re-reads it without the prompt cache, which uses more of this account's usage than a normal turn."

  it('historyEvents says the local text for a local session', () => {
    expect(historyEvents(loaded, { continuation: true, at, local: true })).toEqual([{ type: 'notice', level: 'info', text: LOCAL_TEXT, at }])
  })

  it('historyEvents keeps the Claude text without the flag or with it off', () => {
    expect(historyEvents(loaded, { continuation: true, at })).toEqual([{ type: 'notice', level: 'info', text: CLAUDE_TEXT, at }])
    expect(historyEvents(loaded, { continuation: true, at, local: false })).toEqual([{ type: 'notice', level: 'info', text: CLAUDE_TEXT, at }])
  })

  it('the local flag changes only the continuation notice', () => {
    expect(historyEvents(loaded, { continuation: false, at, local: true })).toEqual(historyEvents(loaded, { continuation: false, at }))
  })

  it('an unstarted continuation on a local account shows the local text; on a Claude account the Claude text', async () => {
    const loader = async (): Promise<HistoryLoad> => loaded
    const h = setup({ loadHistory: loader })
    h.repository.upsert(summary({ id: 'src', accountId: 'a1', projectPath: '/work/p' }))
    h.repository.upsert(summary({ id: 'to-local', accountId: 'l1', projectPath: '/work/p', started: false, continuedFromId: 'src' }))
    h.repository.upsert(summary({ id: 'to-claude', accountId: 'a1', projectPath: '/work/p', started: false, continuedFromId: 'src' }))
    const notice = async (id: string): Promise<string[]> => (await h.manager.loadEvents(id)).flatMap((e) => (e.type === 'notice' ? [e.text] : []))
    expect(await notice('to-local')).toEqual([LOCAL_TEXT])
    expect(await notice('to-claude')).toEqual([CLAUDE_TEXT])
  })
})
