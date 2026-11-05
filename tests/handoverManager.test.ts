import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDatabase } from '../src/main/db/database'
import { makeSessionsRepo } from '../src/main/db/repositories'
import type { HandoverCopyResult } from '../src/main/handover/copy'
import type { HandoverSource } from '../src/main/handover/source'
import { SessionManager, type HandoverDeps } from '../src/main/sessions/manager'
import { SqliteSessionRepository } from '../src/main/sessions/sqliteRepository'
import { handoverTargets } from '../src/main/handover/targets'
import { paths } from '../src/main/platform/paths'
import type { Account, ChatEvent, Profile, SessionSummary } from '../src/shared/contracts'
import { createFakeSdk, rateLimitEvent, resultError, resultSuccess, systemInit } from './fakes/fakeSdk'
import { summary } from './overviewHelpers'
import { createHarness, fakeSetupDeps, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

const notices = (events: ChatEvent[]) => events.flatMap((e) => (e.type === 'notice' ? [e] : []))
const get = (h: { manager: SessionManager }, id: string): SessionSummary => h.manager.list().find((x) => x.id === id)!

const SOURCE: HandoverSource = { kind: 'account', files: [{ relPath: 'projects/-tmp-project/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 4404019 }], bytes: 4404019 }
const COPIED: HandoverCopyResult = { from: 'account', files: 3, reused: 0, bytes: 4404019 }

interface Options {
  accountB?: Partial<Account>
  locate?: HandoverSource | undefined
  copied?: HandoverCopyResult
  extraProfiles?: Profile[]
  /** Slice 22b review: makes the start of a process (`launch`) wait on the login shell PATH, so a test can hold it. */
  loginShellPath?: () => Promise<string>
}

function setup(options: Options = {}) {
  const accounts = [makeAccount({ id: 'a1', label: 'Alpha' }), makeAccount({ id: 'b1', label: 'Beta', configDir: '/tmp/claunes-test/accounts/b1/claude', ...options.accountB })]
  const profiles = [makeProfile({ id: 'p1', name: 'On Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'On Beta', accountId: 'b1' }), makeProfile({ id: 'pa2', name: 'Also Alpha', accountId: 'a1' }), ...(options.extraProfiles ?? [])]
  const order: string[] = []
  const calls = { locate: 0, copy: 0 }
  let runs: ReturnType<typeof createHarness>['runs'] = []
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => accounts,
    locate: async () => {
      calls.locate += 1
      order.push('locate')
      return 'locate' in options ? options.locate : SOURCE
    },
    copy: async () => {
      calls.copy += 1
      order.push(`copy (run 0 closed: ${runs[0]?.closed})`)
      return options.copied ?? COPIED
    }
  }
  const h = createHarness(profiles, accounts, { handover, ...(options.loginShellPath ? { loginShellPath: options.loginShellPath } : {}) })
  runs = h.runs
  return { ...h, handover, order, calls, accounts, profilesList: profiles }
}

/** A session on Alpha that ran out of usage (error, usageLimit set), as Needs me shows it. */
async function limitedSession(h: ReturnType<typeof setup>, message = 'build the thing') {
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: message })
  const run = h.runs[0]!
  run.emit(systemInit(s.id))
  run.emit(rateLimitEvent(s.id, { status: 'rejected', resetsAt: 1762333500, rateLimitType: 'five_hour' }))
  run.emit(resultError(s.id, ['Usage limit reached']))
  await flush()
  return s
}

describe('continueOnAccount (B9)', () => {
  it('copies after stopping the source, creates the linked session on the other account and marks the source Done', async () => {
    const h = setup()
    const s = await limitedSession(h)
    const created = await h.manager.continueOnAccount(s.id, 'pb')

    expect(created).toMatchObject({
      profileId: 'pb', accountId: 'b1', projectPath: '/tmp/project', title: 'build the thing', titleSource: 'generated', origin: 'claunes',
      status: 'idle', waitingKind: null, unread: false, needsMeSince: null, model: s.model, permissionMode: s.permissionMode, endedAt: null, turns: 0, started: false, continuedFromId: s.id, usageLimit: null
    })
    expect(created.id).not.toBe(s.id)
    expect(h.repository.get(created.id)).toMatchObject({ continuedFromId: s.id, started: false, accountId: 'b1' })
    expect(h.summaries(created.id).length).toBeGreaterThan(0)

    expect(get(h, s.id)).toMatchObject({ status: 'done', usageLimit: null, unread: false, needsMeSince: null })
    expect(get(h, s.id).endedAt).not.toBeNull()
    expect(notices(h.events(s.id)).map((n) => n.text)).toContain('Continued on Beta as a new session.')
    // the source process was closed before anything was copied
    expect(h.order.at(-1)).toBe('copy (run 0 closed: true)')
    expect(h.runs).toHaveLength(1) // nothing was launched for the new session yet
  })

  it('writes the cost warning notice into the new session, naming the source, its account and the bytes', async () => {
    const h = setup()
    const s = await limitedSession(h)
    const created = await h.manager.continueOnAccount(s.id, 'pb')
    expect(notices(h.events(created.id))).toEqual([
      expect.objectContaining({
        level: 'info',
        text: 'Continued from “build the thing” on Alpha. The whole conversation was copied (4.2 MB, from the account). Your first message re-reads it without the prompt cache, which uses more of this account\'s usage than a normal turn.'
      })
    ])
  })

  it('says "from the archive" when the archive was the source and keeps a manual title manual', async () => {
    const h = setup({ copied: { ...COPIED, from: 'archive', bytes: 512 } })
    const s = await limitedSession(h)
    await h.manager.rename(s.id, 'My own name')
    const created = await h.manager.continueOnAccount(s.id, 'pb')
    expect(created).toMatchObject({ title: 'My own name', titleSource: 'manual' })
    expect(notices(h.events(created.id))[0]!.text).toContain('(512 B, from the archive)')
  })

  it('a source that is already done stays as it is', async () => {
    const h = setup()
    const s = await limitedSession(h)
    await h.manager.markDone(s.id)
    const endedAt = get(h, s.id).endedAt
    await h.manager.continueOnAccount(s.id, 'pb')
    expect(get(h, s.id)).toMatchObject({ status: 'done', endedAt })
  })

  it('the first send of a continuation forks the source transcript under the new id; later sends resume the new id', async () => {
    const h = setup()
    const s = await limitedSession(h)
    const created = await h.manager.continueOnAccount(s.id, 'pb')
    await h.manager.send(created.id, 'go')
    await flush()
    expect(h.runs).toHaveLength(2)
    const first = h.runs[1]!.options
    expect(first.resume).toBe(s.id)
    expect(first.forkSession).toBe(true)
    expect(first.sessionId).toBe(created.id)
    expect(first.env?.['CLAUDE_CONFIG_DIR']).toBe('/tmp/claunes-test/accounts/b1/claude')
    expect(get(h, created.id).title).toBe('build the thing') // the first message does not rename a continuation

    h.runs[1]!.emit(systemInit(created.id))
    h.runs[1]!.emit(resultSuccess(created.id))
    await flush()
    h.runs[1]!.end()
    await flush()
    await h.manager.send(created.id, 'and again')
    await flush()
    expect(h.runs).toHaveLength(3)
    expect(h.runs[2]!.options.resume).toBe(created.id)
    expect(h.runs[2]!.options.forkSession).toBeUndefined()
    expect(h.runs[2]!.options.sessionId).toBeUndefined()
  })

  it('still forks after an app restart (continuedFromId and started are persisted)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-handover-mgr-'))
    const cdb = openDatabase(join(dir, 'claunes.db'))
    try {
      const repository = new SqliteSessionRepository(makeSessionsRepo(cdb))
      const accounts = [makeAccount({ id: 'a1', label: 'Alpha' }), makeAccount({ id: 'b1', label: 'Beta', configDir: '/tmp/claunes-test/accounts/b1/claude' })]
      const profiles = [makeProfile({ id: 'p1', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'On Beta', accountId: 'b1' })]
      const handover: HandoverDeps = { listProfiles: () => profiles, listAccounts: () => accounts, locate: async () => SOURCE, copy: async () => COPIED }
      const build = (sdk: ReturnType<typeof createFakeSdk>['client']) =>
        new SessionManager({
          sdk, getProfile: (id) => profiles.find((p) => p.id === id)!, ...fakeSetupDeps(accounts).deps, repository, emit: () => undefined, claudePath: '/opt/test/claude', handover
        })
      const first = createFakeSdk()
      const m1 = build(first.client)
      const s = await m1.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hello' })
      first.runs[0]!.emit(resultSuccess(s.id))
      await flush()
      const created = await m1.continueOnAccount(s.id, 'pb')

      const second = createFakeSdk()
      const m2 = build(second.client)
      await m2.send(created.id, 'go')
      expect(second.runs).toHaveLength(1)
      expect(second.runs[0]!.options).toMatchObject({ resume: s.id, forkSession: true, sessionId: created.id })
    } finally {
      cdb.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('refusals (B8, B9): nothing is copied, no record is added', () => {
  const SAME = 'Pick a profile on another account: this one uses the same account as the session.'

  async function refused(h: ReturnType<typeof setup>, id: string, profileId: string, message: string | RegExp) {
    const before = h.manager.list().length
    await expect(h.manager.continueOnAccount(id, profileId)).rejects.toThrow(message)
    expect(h.calls.copy).toBe(0)
    expect(h.manager.list()).toHaveLength(before)
  }

  it('a profile on the same account', async () => {
    const h = setup()
    const s = await limitedSession(h)
    await refused(h, s.id, 'pa2', SAME)
    expect(h.runs[0]!.closed).toBe(false) // the source was not stopped for nothing
    expect(get(h, s.id).status).toBe('error')
  })

  it('a target account that is not logged in', async () => {
    const h = setup({ accountB: { lastAuthState: 'needs_login' } })
    const s = await limitedSession(h)
    await refused(h, s.id, 'pb', 'Beta is not logged in. Log in to it first.')
    expect(h.runs[0]!.closed).toBe(false)
  })

  it('an unknown profile', async () => {
    const h = setup()
    const s = await limitedSession(h)
    await refused(h, s.id, 'nope', /Unknown profile/)
  })

  it('a session that is still working', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'busy' })
    await refused(h, s.id, 'pb', 'Stop the session first: it is still working.')
    expect(h.runs[0]!.closed).toBe(false)
  })

  it('a session that never ran', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project' })
    await refused(h, s.id, 'pb', 'This session has no conversation yet. Start a new session on the other profile instead.')
  })

  it('a transcript that is nowhere to be found', async () => {
    const h = setup({ locate: undefined })
    const s = await limitedSession(h)
    await refused(h, s.id, 'pb', 'The transcript of this session is gone from its account and the archive has no copy, so it cannot be continued elsewhere.')
  })

  it('a session that did not start in Claunes', async () => {
    const h = setup()
    h.repository.upsert(summary({ id: 'ext', profileId: 'p1', accountId: 'a1', origin: 'external', title: 'outside', turns: 3 }))
    await expect(h.manager.handoverPreview('ext')).resolves.toMatchObject({ blockedReason: 'Only sessions started in Claunes can be continued on another account.' })
    await expect(h.manager.continueOnAccount('ext', 'pb')).rejects.toThrow('Only sessions started in Claunes can be continued on another account.')
    expect(h.calls.copy).toBe(0)
  })

  it('an account whose config dir is ~/.claude (decision 65)', async () => {
    const h = setup({ accountB: { configDir: paths.defaultClaudeDir() } })
    const s = await limitedSession(h)
    await refused(h, s.id, 'pb', /~\/\.claude/)
  })

  it('a source process that does not stop within 5 seconds', async () => {
    const h = setup()
    const s = await limitedSession(h)
    h.runs[0]!.close = () => undefined // the process never goes away: its stream never ends
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const attempt = h.manager.continueOnAccount(s.id, 'pb')
      const assertion = expect(attempt).rejects.toThrow('Claude Code did not stop within 5 seconds. Try again.')
      await vi.advanceTimersByTimeAsync(5000)
      await assertion
    } finally {
      vi.useRealTimers()
    }
    expect(h.calls.copy).toBe(0)
    expect(h.manager.list()).toHaveLength(1)
  })

  it('a copy that fails leaves the source unchanged apart from its stopped process, and no record', async () => {
    const h = setup()
    h.handover.copy = async () => {
      throw new Error('b/x.jsonl already exists in the target account with other content. Nothing was copied.')
    }
    const s = await limitedSession(h)
    await expect(h.manager.continueOnAccount(s.id, 'pb')).rejects.toThrow('already exists in the target account')
    expect(h.manager.list()).toHaveLength(1)
    expect(get(h, s.id)).toMatchObject({ status: 'error' })
    expect(get(h, s.id).usageLimit).not.toBeNull()
  })
})

describe('a send during a handover', () => {
  it('is refused, starts no process, and the source ends Done', async () => {
    const h = setup()
    const s = await limitedSession(h)
    let release: (source: HandoverSource | undefined) => void = () => undefined
    const gate = new Promise<HandoverSource | undefined>((resolve) => (release = resolve))
    let first = true
    h.handover.locate = async () => {
      if (first) {
        first = false
        return SOURCE
      }
      return gate // the second locate runs after the source was stopped
    }
    const handover = h.manager.continueOnAccount(s.id, 'pb')
    await flush()
    await flush()
    await expect(h.manager.send(s.id, 'one more thing')).rejects.toThrow('This session is being continued on another account. Wait for it to finish.')
    release(SOURCE)
    await handover
    expect(h.runs).toHaveLength(1) // the refused send launched nothing
    expect(get(h, s.id).status).toBe('done')
  })

  it('that is still starting its process when the handover begins is refused, leaves no process and no working status, and the handover succeeds', async () => {
    let held = false
    let release: () => void = () => undefined
    const gate = new Promise<string>((resolve) => (release = () => resolve('/opt/test/bin:/usr/bin')))
    const h = setup({ loginShellPath: () => (held ? gate : Promise.resolve('/opt/test/bin:/usr/bin')) })
    const s = await limitedSession(h)
    // A first handover fails, which stops the process: the next send has to start one (ensureRun).
    const realCopy = h.handover.copy
    h.handover.copy = async () => {
      throw new Error('copy failed')
    }
    await expect(h.manager.continueOnAccount(s.id, 'pb')).rejects.toThrow('copy failed')
    h.handover.copy = realCopy
    expect(h.runs).toHaveLength(1)

    held = true
    const send = h.manager.send(s.id, 'one more thing').then(() => 'sent', (e: Error) => e.message)
    await flush() // the send is past its checks and waits for its process to start
    const handover = h.manager.continueOnAccount(s.id, 'pb')
    await flush()
    release()
    expect(await send).toBe('This session is being continued on another account. Wait for it to finish.')
    const created = await handover
    expect(created.continuedFromId).toBe(s.id)
    expect(get(h, s.id).status).toBe('done')
    expect(h.runs).toHaveLength(2) // the process the refused send had started ...
    expect(h.runs[1]!.closed).toBe(true) // ... was stopped again by the handover
    expect(h.events(s.id).some((e) => e.type === 'user_message' && e.text === 'one more thing')).toBe(false)
  })

  it('is possible again after a handover that failed', async () => {
    const h = setup()
    h.handover.copy = async () => {
      throw new Error('copy failed')
    }
    const s = await limitedSession(h)
    await expect(h.manager.continueOnAccount(s.id, 'pb')).rejects.toThrow('copy failed')
    await h.manager.send(s.id, 'try again here')
    expect(get(h, s.id).status).toBe('working')
    expect(h.runs).toHaveLength(2) // the stopped process was replaced by a resume
  })
})

describe('handoverPreview (B8)', () => {
  it('lists targets, source and bytes and writes nothing', async () => {
    const h = setup()
    const s = await limitedSession(h)
    const before = h.emitted.length
    const preview = await h.manager.handoverPreview(s.id)
    expect(preview).toEqual({ targets: [{ profileId: 'pb', accountId: 'b1' }], source: 'account', transcriptBytes: 4404019, blockedReason: null })
    expect(h.calls.copy).toBe(0)
    expect(h.runs[0]!.closed).toBe(false)
    expect(h.emitted).toHaveLength(before)
  })

  it('a blocked preview still lists the targets', async () => {
    const h = setup({ locate: undefined })
    const s = await limitedSession(h)
    expect(await h.manager.handoverPreview(s.id)).toMatchObject({ source: null, transcriptBytes: null, blockedReason: expect.stringContaining('gone from its account'), targets: [{ profileId: 'pb', accountId: 'b1' }] })
  })

  it('matches handoverTargets for the session account', async () => {
    const h = setup()
    const s = await limitedSession(h)
    expect((await h.manager.handoverPreview(s.id)).targets).toEqual(handoverTargets(h.profilesList, h.accounts, 'a1'))
  })
})

describe('without a handover dependency', () => {
  it('both methods say it is not available', async () => {
    const h = createHarness()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'x' })
    await expect(h.manager.handoverPreview(s.id)).rejects.toThrow('Continuing on another account is not available.')
    await expect(h.manager.continueOnAccount(s.id, 'p1')).rejects.toThrow('Continuing on another account is not available.')
  })
})

afterEach(() => vi.useRealTimers())
