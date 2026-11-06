import { describe, expect, it } from 'vitest'
import type { ArchiveHit, SessionSummary } from '../src/shared/contracts'
import { resumeState } from '../src/renderer/src/archive/model'
import { makeAccount, makeProfile } from './authFakes'

const FOLDER = '/home/chat-cwd'
const hit = (over: Partial<ArchiveHit> = {}): ArchiveHit => ({
  sessionId: 'c1', profileId: null, accountId: 'a1', projectPath: FOLDER, title: 'T', startedAt: '2026-03-01T10:00:00.000Z', endedAt: null, turns: 2,
  snippet: '', attribution: 'exact', resumable: true, ...over
})
const accounts = [makeAccount({ id: 'a1', label: 'Test-A' }), makeAccount({ id: 'a3', label: 'Test-C', deletedAt: '2026-01-01T00:00:00.000Z' })]

describe('resumeState for a chat (B20, P15)', () => {
  it('a chat hit on a live account with no profile is enabled with chat: true', () => {
    expect(resumeState(hit(), [], accounts, [], FOLDER)).toEqual({ kind: 'enabled', profileId: '', accountId: 'a1', chat: true })
    expect(resumeState(hit({ projectPath: `${FOLDER}/` }), [], accounts, [], FOLDER)).toEqual({ kind: 'enabled', profileId: '', accountId: 'a1', chat: true })
  })
  it('a non-chat hit with no profile stays disabled with its reason', () => {
    const state = resumeState(hit({ projectPath: '/work/demo' }), [], accounts, [], FOLDER)
    expect(state.kind).toBe('disabled')
    expect(state.kind === 'disabled' && state.reason).toMatch(/no profile/i)
  })
  it('without a chat folder (not answered) nothing is a chat', () => {
    expect(resumeState(hit(), [], accounts, [], '').kind).toBe('disabled')
    expect(resumeState(hit(), [], accounts, []).kind).toBe('disabled')
  })
  it('a chat hit that is not resumable is disabled with the existing reason', () => {
    const state = resumeState(hit({ resumable: false }), [], accounts, [], FOLDER)
    expect(state.kind).toBe('disabled')
    expect(state.kind === 'disabled' && state.reason).toMatch(/no longer/i)
  })
  it('a chat of a deleted account is disabled with the account reason', () => {
    const state = resumeState(hit({ accountId: 'a3' }), [], accounts, [], FOLDER)
    expect(state.kind === 'disabled' && state.reason).toMatch(/account/i)
  })
  it('an open chat answers open', () => {
    expect(resumeState(hit(), [makeProfile({ id: 'p', accountId: 'a1' })], accounts, [{ id: 'c1', origin: 'claunes' } as SessionSummary], FOLDER)).toEqual({ kind: 'open', sessionId: 'c1' })
  })
})
