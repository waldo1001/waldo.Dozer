import { describe, expect, it, vi } from 'vitest'
import type { HandoverCopyResult } from '../src/main/handover/copy'
import type { HandoverSource } from '../src/main/handover/source'
import type { HandoverDeps } from '../src/main/sessions/manager'
import type { SessionSummary } from '../src/shared/contracts'
import { rateLimitEvent, resultError, resultSuccess, systemInit } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 28a: `buildUserMessage` is held so a test can finish a whole handover while `send` waits for it.
const gate = vi.hoisted(() => ({ hold: undefined as Promise<void> | undefined }))
vi.mock('../src/main/sessions/attachments', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/sessions/attachments')>()
  return {
    ...real,
    buildUserMessage: async (...a: Parameters<typeof real.buildUserMessage>) => {
      if (gate.hold) await gate.hold
      return real.buildUserMessage(...a)
    }
  }
})

const SOURCE: HandoverSource = { kind: 'account', files: [{ relPath: 'projects/-tmp-project/x.jsonl', from: '/nowhere/x.jsonl', gz: false, bytes: 4404019 }], bytes: 4404019 }
const COPIED: HandoverCopyResult = { from: 'account', files: 3, reused: 0, bytes: 4404019 }
const REFUSED = 'This session was continued on another account while your message was being prepared. Send it in the new session.'

const get = (h: { manager: { list(): SessionSummary[] } }, id: string): SessionSummary => h.manager.list().find((x) => x.id === id)!

function setup() {
  const accounts = [makeAccount({ id: 'a1', label: 'Alpha' }), makeAccount({ id: 'b1', label: 'Beta', configDir: '/tmp/claunes-test/accounts/b1/claude' })]
  const profiles = [makeProfile({ id: 'p1', name: 'On Alpha', accountId: 'a1' }), makeProfile({ id: 'pb', name: 'On Beta', accountId: 'b1' })]
  const handover: HandoverDeps = {
    listProfiles: () => profiles,
    listAccounts: () => accounts,
    locate: async () => SOURCE,
    copy: async () => COPIED
  }
  return { ...createHarness(profiles, accounts, { handover }), handover }
}

/** Holds `buildUserMessage` until the returned function is called. */
function hold(): () => void {
  let release!: () => void
  gate.hold = new Promise<void>((resolve) => (release = () => ((gate.hold = undefined), resolve())))
  return release
}

async function limited(h: ReturnType<typeof setup>, projectPath = '/tmp/project') {
  const s = await h.manager.start({ profileId: 'p1', projectPath, firstMessage: 'build the thing' })
  const run = h.runs.at(-1)!
  run.emit(systemInit(s.id))
  run.emit(rateLimitEvent(s.id, { status: 'rejected', resetsAt: 1762333500, rateLimitType: 'five_hour' }))
  run.emit(resultError(s.id, ['Usage limit reached']))
  await flush()
  return s
}

describe('send racing a completed handover (28a)', () => {
  it('R1: refuses a send whose message was being prepared while the session was continued', async () => {
    const h = setup()
    const s = await limited(h)
    const release = hold()
    const send = h.manager.send(s.id, 'late').then(() => 'sent', (e: Error) => e.message)
    await flush()
    await h.manager.continueOnAccount(s.id, 'pb')
    release()
    expect(await send).toBe(REFUSED)
    expect(h.runs).toHaveLength(1)
    expect(get(h, s.id).status).toBe('done')
    expect(h.events(s.id).some((e) => e.type === 'user_message' && e.text === 'late')).toBe(false)
  })

  it('R2: refuses it also when the source was already Done (it stays Done, so its status cannot tell)', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'build the thing' })
    h.runs[0]!.emit(systemInit(s.id))
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    await h.manager.markDone(s.id)
    const release = hold()
    const send = h.manager.send(s.id, 'late').then(() => 'sent', (e: Error) => e.message)
    await flush()
    await h.manager.continueOnAccount(s.id, 'pb')
    expect(get(h, s.id).status).toBe('done')
    release()
    expect(await send).toBe(REFUSED)
    expect(h.runs).toHaveLength(1) // the Done source was not resumed on its exhausted account
    expect(get(h, s.id).status).toBe('done')
  })

  it('R3: a handover that failed does not refuse the send', async () => {
    const h = setup()
    const s = await limited(h)
    const release = hold()
    const send = h.manager.send(s.id, 'late')
    await flush()
    h.handover.copy = async () => {
      throw new Error('copy failed')
    }
    await expect(h.manager.continueOnAccount(s.id, 'pb')).rejects.toThrow('copy failed')
    release()
    await send
    expect(get(h, s.id).status).toBe('working')
    expect(h.runs[1]!.options.resume).toBe(s.id)
  })

  it('R4: a handover of another session does not refuse the send', async () => {
    const h = setup()
    const s = await limited(h)
    const t = await limited(h, '/tmp/other')
    const release = hold()
    const send = h.manager.send(s.id, 'late')
    await flush()
    await h.manager.continueOnAccount(t.id, 'pb')
    release()
    await send
    expect(get(h, s.id).status).toBe('working')
  })

  it('R5: without any handover the send goes through', async () => {
    const h = setup()
    const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'build the thing' })
    h.runs[0]!.emit(systemInit(s.id))
    h.runs[0]!.emit(resultSuccess(s.id))
    await flush()
    await h.manager.send(s.id, 'next')
    expect(get(h, s.id).status).toBe('working')
    expect(h.events(s.id).some((e) => e.type === 'user_message' && e.text === 'next')).toBe(true)
  })
})
