import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import type { ScheduleRecord } from '../src/main/schedules/store'
import { parseAnswer } from '../src/main/sessions/validate'
import type { LocalEndpoint, PermissionRequest, Profile } from '../src/shared/contracts'
import type { FakeRun } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'

/**
 * Slice 201: on a Local model account in Auto, "Allow everything for this session" (kept by Dozer in memory) and the profile switch
 * "Run without asking in Auto" let what Auto cannot check run without a card. Fake SDK, a scratch folder, no real claude.
 */
const LOCAL: LocalEndpoint = { baseUrl: 'http://127.0.0.1:11500', model: 'test-tools:1b', token: 'tok-local-1', contextWindow: 65536 }
const REASON = "Auto mode can't check actions in this session, so this one needs your approval"

let dir: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-auto-without-asking-')))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

type Ctx = Parameters<NonNullable<FakeRun['options']['canUseTool']>>[2]

/** An unchecked call as the SDK makes it: `autoModeUnchecked` and the reason of the CLI, no suggestions. */
function unchecked(run: FakeRun, toolName: string, input: Record<string, unknown>): Promise<PermissionResult | null> {
  return run.options.canUseTool!(toolName, input, {
    signal: new AbortController().signal,
    toolUseID: `toolu_${Math.random().toString(36).slice(2)}`,
    autoModeUnchecked: true,
    decisionReason: REASON
  } as unknown as Ctx)
}
/** The same call without the flag: a call the user's own ask rule or a question sends. */
function asked(run: FakeRun, toolName: string, input: Record<string, unknown>): Promise<PermissionResult | null> {
  return run.options.canUseTool!(toolName, input, { signal: new AbortController().signal, toolUseID: `toolu_${Math.random().toString(36).slice(2)}`, decisionReason: 'ask rule' } as unknown as Ctx)
}

function setup(over: Partial<Profile> = {}) {
  const accounts = [
    makeAccount({ id: 'l1', label: 'Test-Local', provider: 'local', local: LOCAL, configDir: join(dir, 'accounts', 'l1', 'claude') }),
    makeAccount({ id: 'a1', label: 'Test-Claude' })
  ]
  const profiles = [
    makeProfile({ id: 'pl', name: 'Test-Local-Profile', accountId: 'l1', ...over }),
    makeProfile({ id: 'pc', name: 'Test-Claude-Profile', accountId: 'a1' })
  ]
  return { ...createHarness(profiles, accounts), profiles }
}
async function started(profileId: 'pl' | 'pc' = 'pl', over: Partial<Profile> = {}) {
  const h = setup(over)
  const s = await h.manager.start({ profileId, projectPath: '/tmp/project', firstMessage: 'go', permissionMode: 'auto' })
  return { ...h, id: s.id, run: h.runs[h.runs.length - 1]! }
}
const permissionEvents = (h: { events: (id: string) => { type: string }[] }, id: string, type: string): number => h.events(id).filter((e) => e.type === type).length

describe('Allow everything for this session (slice 201)', () => {
  it('T1: an unchecked Bash on a local account offers everything, not the session button', async () => {
    const h = await started()
    void unchecked(h.run, 'Bash', { command: 'sh proof.sh' })
    await flush()
    const [request] = h.requests(h.id) as PermissionRequest[]
    expect(request).toMatchObject({ toolName: 'Bash', offersEverything: true })
    expect(request!.offersSession).toBeFalsy()
  })

  it('T2: on a Claude account the card has no such button and the answer is refused; the card stays', async () => {
    const h = await started('pc')
    const call = unchecked(h.run, 'Bash', { command: 'sh proof.sh' })
    await flush()
    const [request] = h.requests(h.id) as PermissionRequest[]
    expect(request!.offersEverything).toBeUndefined()
    await expect(h.manager.answer(h.id, request!.id, { kind: 'allow_everything' })).rejects.toThrow('Allow everything is only offered on a Local model account in Auto.')
    expect(permissionEvents(h, h.id, 'permission_resolved')).toBe(0)
    await h.manager.answer(h.id, request!.id, { kind: 'allow_once' }) // still pending: this does not throw
    await expect(call).resolves.toMatchObject({ behavior: 'allow' })
  })

  it('T3: the answer lets the call and every later unchecked call run without a card', async () => {
    const h = await started()
    const input = { command: 'sh proof.sh' }
    const first = unchecked(h.run, 'Bash', input)
    await flush()
    await h.manager.answer(h.id, h.requests(h.id)[0]!.id, { kind: 'allow_everything' })
    await expect(first).resolves.toEqual({ behavior: 'allow', updatedInput: input })
    await expect(unchecked(h.run, 'Bash', { command: 'curl x' })).resolves.toEqual({ behavior: 'allow', updatedInput: { command: 'curl x' } })
    await expect(unchecked(h.run, 'Write', { file_path: '/tmp/x', content: '' })).resolves.toEqual({ behavior: 'allow', updatedInput: { file_path: '/tmp/x', content: '' } })
    await expect(unchecked(h.run, 'WebFetch', { url: 'http://x' })).resolves.toEqual({ behavior: 'allow', updatedInput: { url: 'http://x' } })
    await expect(unchecked(h.run, 'mcp__x__search', { q: 'a' })).resolves.toEqual({ behavior: 'allow', updatedInput: { q: 'a' } })
    expect(h.requests(h.id)).toHaveLength(1)
  })

  it('T4: after the answer a call without the flag and a question still raise a card', async () => {
    const h = await started()
    void unchecked(h.run, 'Bash', { command: 'sh proof.sh' })
    await flush()
    await h.manager.answer(h.id, h.requests(h.id)[0]!.id, { kind: 'allow_everything' })
    void asked(h.run, 'Bash', { command: 'sh other.sh' })
    void asked(h.run, 'AskUserQuestion', { questions: [{ question: 'Which?', header: 'Pick', multiSelect: false, options: [{ label: 'a', description: 'a' }, { label: 'b', description: 'b' }] }] })
    await flush()
    expect(h.requests(h.id)).toHaveLength(3)
    expect(h.requests(h.id).slice(1).map((r) => r.toolName)).toEqual(['Bash', 'AskUserQuestion'])
  })

  it('T5: the answer also allows the other waiting unchecked cards of the session, each with its own event; a call without the flag stays', async () => {
    const h = await started()
    const a = unchecked(h.run, 'Bash', { command: 'a' })
    const b = unchecked(h.run, 'Write', { file_path: '/tmp/x', content: '' })
    const c = asked(h.run, 'Bash', { command: 'c' })
    await flush()
    const requests = h.requests(h.id)
    expect(requests).toHaveLength(3)
    await h.manager.answer(h.id, requests[0]!.id, { kind: 'allow_everything' })
    await expect(a).resolves.toMatchObject({ behavior: 'allow' })
    await expect(b).resolves.toMatchObject({ behavior: 'allow' })
    const resolved = h.events(h.id).flatMap((e) => (e.type === 'permission_resolved' ? [e] : []))
    expect(resolved.map((e) => e.requestId)).toEqual([requests[0]!.id, requests[1]!.id])
    expect(resolved.every((e) => e.answer.kind === 'allow_everything')).toBe(true)
    let settled = false
    void c.then(() => (settled = true))
    await flush()
    expect(settled).toBe(false)
    await h.manager.answer(h.id, requests[2]!.id, { kind: 'deny' })
    await expect(c).resolves.toMatchObject({ behavior: 'deny' })
    expect(permissionEvents(h, h.id, 'permission_resolved')).toBe(3)
  })

  it('T6: leaving Auto through setPermissionMode ends the grant; back in Auto it asks again', async () => {
    const h = await started()
    void unchecked(h.run, 'Bash', { command: 'a' })
    await flush()
    await h.manager.answer(h.id, h.requests(h.id)[0]!.id, { kind: 'allow_everything' })
    await h.manager.setPermissionMode(h.id, 'default')
    await h.manager.setPermissionMode(h.id, 'auto')
    void unchecked(h.run, 'Bash', { command: 'b' })
    await flush()
    expect(h.requests(h.id)).toHaveLength(2)
  })

  it('T7: a mode change that arrives as a system/status frame ends the grant too', async () => {
    const h = await started()
    void unchecked(h.run, 'Bash', { command: 'a' })
    await flush()
    await h.manager.answer(h.id, h.requests(h.id)[0]!.id, { kind: 'allow_everything' })
    h.run.emit({ type: 'system', subtype: 'status', permissionMode: 'plan', session_id: h.id } as never)
    await flush()
    h.run.emit({ type: 'system', subtype: 'status', permissionMode: 'auto', session_id: h.id } as never)
    await flush()
    void unchecked(h.run, 'Bash', { command: 'b' })
    await flush()
    expect(h.requests(h.id)).toHaveLength(2)
  })

  it('T16: a card answered after leaving Auto through setPermissionMode refuses allow_everything, stays pending, and no grant is kept', async () => {
    const h = await started()
    const call = unchecked(h.run, 'Bash', { command: 'a' })
    await flush()
    const request = h.requests(h.id)[0]!
    await h.manager.setPermissionMode(h.id, 'default')
    await expect(h.manager.answer(h.id, request.id, { kind: 'allow_everything' })).rejects.toThrow('Allow everything is only offered on a Local model account in Auto.')
    expect(permissionEvents(h, h.id, 'permission_resolved')).toBe(0)
    await h.manager.answer(h.id, request.id, { kind: 'allow_once' })
    await expect(call).resolves.toMatchObject({ behavior: 'allow' })
    await h.manager.setPermissionMode(h.id, 'auto')
    void unchecked(h.run, 'Bash', { command: 'b' })
    await flush()
    expect(h.requests(h.id)).toHaveLength(2)
  })

  it('T17: the same through a system/status frame', async () => {
    const h = await started()
    const call = unchecked(h.run, 'Bash', { command: 'a' })
    await flush()
    const request = h.requests(h.id)[0]!
    h.run.emit({ type: 'system', subtype: 'status', permissionMode: 'plan', session_id: h.id } as never)
    await flush()
    await expect(h.manager.answer(h.id, request.id, { kind: 'allow_everything' })).rejects.toThrow('Allow everything is only offered on a Local model account in Auto.')
    expect(permissionEvents(h, h.id, 'permission_resolved')).toBe(0)
    await h.manager.answer(h.id, request.id, { kind: 'allow_once' })
    await expect(call).resolves.toMatchObject({ behavior: 'allow' })
    h.run.emit({ type: 'system', subtype: 'status', permissionMode: 'auto', session_id: h.id } as never)
    await flush()
    void unchecked(h.run, 'Bash', { command: 'b' })
    await flush()
    expect(h.requests(h.id)).toHaveLength(2)
  })

  it('T12: the grant is per session: a second session of the same profile asks', async () => {
    const h = await started()
    void unchecked(h.run, 'Bash', { command: 'a' })
    await flush()
    await h.manager.answer(h.id, h.requests(h.id)[0]!.id, { kind: 'allow_everything' })
    const other = await h.manager.start({ profileId: 'pl', projectPath: '/tmp/project', firstMessage: 'go', permissionMode: 'auto' })
    const otherRun = h.runs[h.runs.length - 1]!
    void unchecked(otherRun, 'Bash', { command: 'a' })
    await flush()
    expect(h.requests(other.id)).toHaveLength(1)
  })

  it('T14: the grant survives a stop and a new send of the same session', async () => {
    const h = await started()
    void unchecked(h.run, 'Bash', { command: 'a' })
    await flush()
    await h.manager.answer(h.id, h.requests(h.id)[0]!.id, { kind: 'allow_everything' })
    await h.manager.stop(h.id)
    await h.manager.send(h.id, 'again')
    await flush()
    const run = h.runs[h.runs.length - 1]!
    await expect(unchecked(run, 'Bash', { command: 'b' })).resolves.toMatchObject({ behavior: 'allow' })
    expect(h.requests(h.id)).toHaveLength(1)
  })
})

describe('Run without asking in Auto (slice 201)', () => {
  it('T8: with the switch on an unchecked call runs with no request and no event; a call without the flag asks', async () => {
    const h = await started('pl', { autoWithoutAsking: true })
    await expect(unchecked(h.run, 'Bash', { command: 'sh proof.sh' })).resolves.toEqual({ behavior: 'allow', updatedInput: { command: 'sh proof.sh' } })
    expect(permissionEvents(h, h.id, 'permission_request')).toBe(0)
    void asked(h.run, 'Bash', { command: 'sh proof.sh' })
    await flush()
    expect(h.requests(h.id)).toHaveLength(1)
  })

  it('T9: the switch works at once, both ways, in a running session', async () => {
    const h = await started('pl')
    const profile = h.profiles[0]!
    profile.autoWithoutAsking = true
    await expect(unchecked(h.run, 'Bash', { command: 'a' })).resolves.toMatchObject({ behavior: 'allow' })
    expect(h.requests(h.id)).toHaveLength(0)
    profile.autoWithoutAsking = false
    void unchecked(h.run, 'Bash', { command: 'b' })
    await flush()
    expect(h.requests(h.id)).toHaveLength(1)
  })

  it('T10: a session of such a profile that runs on a Claude account asks', async () => {
    const h = setup({ autoWithoutAsking: true })
    const s = await h.manager.start({ profileId: 'pl', accountId: 'a1', projectPath: '/tmp/project', firstMessage: 'go', permissionMode: 'auto' })
    const run = h.runs[h.runs.length - 1]!
    void unchecked(run, 'Bash', { command: 'a' })
    await flush()
    expect(h.requests(s.id)).toHaveLength(1)
  })

  it('T11: a profile that cannot be read counts as off', async () => {
    const h = setup({ autoWithoutAsking: true })
    const s = await h.manager.start({ profileId: 'pl', projectPath: '/tmp/project', firstMessage: 'go', permissionMode: 'auto' })
    const run = h.runs[h.runs.length - 1]!
    h.profiles.splice(0, h.profiles.length) // getProfile now throws "Unknown profile"
    void unchecked(run, 'Bash', { command: 'a' })
    await flush()
    expect(h.requests(s.id)).toHaveLength(1)
  })

  it('T13: a scheduled run in auto on such a profile asks nothing', async () => {
    const h = setup({ autoWithoutAsking: true })
    const schedule: ScheduleRecord = {
      id: 'sch1', name: 'Sweep', prompt: 'check things', cron: '0 8 * * *', permissionMode: 'auto', model: null, profileId: 'pl', projectPath: '/tmp/project',
      sourceSessionId: null, paused: false, deletedAt: null, lastSlotAt: null, attention: null, createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z'
    }
    const summary = await h.manager.startScheduledRun(schedule, null, new Date(2026, 11, 15, 8, 0))
    await flush()
    const run = h.runs[h.runs.length - 1]!
    await expect(unchecked(run, 'Bash', { command: 'a' })).resolves.toMatchObject({ behavior: 'allow' })
    expect(h.requests(summary.id)).toHaveLength(0)
  })
})

describe('parseAnswer (slice 201)', () => {
  it('T15: allow_everything keeps only its kind', () => {
    expect(parseAnswer({ kind: 'allow_everything', x: 1 })).toEqual({ kind: 'allow_everything' })
  })
})
