import { describe, expect, it } from 'vitest'
import type { ArchiveHit, Profile, SessionSummary } from '../src/shared/contracts'
import { EMPTY_RESULT_NOTE, buildQuery, progressLine, resumeState, snippetParts } from '../src/renderer/src/archive/model'

const hit = (over: Partial<ArchiveHit> = {}): ArchiveHit => ({
  sessionId: 's1', profileId: 'p1', projectPath: '/work/demo', title: 'T', startedAt: '2026-03-01T10:00:00.000Z', endedAt: null, turns: 2,
  snippet: '', attribution: 'exact', resumable: true, ...over
})
const profile = (id: string, over: Partial<Profile> = {}): Profile =>
  ({ id, name: id, color: '#336699', icon: 'T', configDir: '/c', isDefault: false, deletedAt: null, ...over }) as Profile

describe('snippetParts', () => {
  it('splits the [[ ]] markers into plain and marked parts', () => {
    expect(snippetParts('…the [[rare]] word and [[another]]…')).toEqual([
      { text: '…the ', mark: false }, { text: 'rare', mark: true }, { text: ' word and ', mark: false }, { text: 'another', mark: true }, { text: '…', mark: false }
    ])
  })
  it('handles no markers, an empty snippet and an unclosed marker', () => {
    expect(snippetParts('plain')).toEqual([{ text: 'plain', mark: false }])
    expect(snippetParts('')).toEqual([])
    expect(snippetParts('a [[b')).toEqual([{ text: 'a ', mark: false }, { text: 'b', mark: true }])
  })
})

describe('resumeState', () => {
  const profiles = [profile('p1'), profile('gone', { deletedAt: '2026-01-01T00:00:00.000Z' })]
  const live: SessionSummary[] = []

  it('is enabled under the hit\'s own profile when the source still exists', () => {
    expect(resumeState(hit(), profiles, live)).toEqual({ kind: 'enabled', profileId: 'p1' })
  })
  it('does not offer a profile choice for mixed sessions: they resume under their own profile id', () => {
    expect(resumeState(hit({ attribution: 'mixed' }), profiles, live)).toEqual({ kind: 'enabled', profileId: 'p1' })
  })
  it('is disabled with a reason when the source is gone', () => {
    const state = resumeState(hit({ resumable: false }), profiles, live)
    expect(state.kind).toBe('disabled')
    expect(state.kind === 'disabled' && state.reason).toMatch(/no longer/i)
  })
  it('is disabled with a reason when the profile is deleted, unknown or missing', () => {
    for (const profileId of ['gone', 'nobody', null]) {
      const state = resumeState(hit({ profileId }), profiles, live)
      expect(state.kind).toBe('disabled')
      expect(state.kind === 'disabled' && state.reason).toMatch(/profile/i)
    }
  })
  it('is disabled for a source-only profile, with the terminal reason (decision 60)', () => {
    const terminal = profile('term', { sessionsAllowed: false })
    expect(resumeState(hit({ profileId: 'term' }), [terminal], [])).toEqual({ kind: 'disabled', reason: 'Resume it in the terminal or Claude Desktop' })
    expect(resumeState(hit({ profileId: 'term', resumable: false }), [terminal], []).kind).toBe('disabled')
  })
  it('offers to open a session Claunes already knows instead of starting a second one', () => {
    const known = { id: 's1', origin: 'claunes' } as SessionSummary
    expect(resumeState(hit(), profiles, [known])).toEqual({ kind: 'open', sessionId: 's1' })
    expect(resumeState(hit(), profiles, [{ id: 's1', origin: 'import' } as SessionSummary]).kind).toBe('enabled')
  })
})

describe('progressLine', () => {
  it('shows copy progress while the import runs', () => {
    expect(progressLine({ importedFiles: 120, pendingFiles: 3357, copy: { done: 120, total: 3477 }, indexing: 0 })).toBe('Importing 120 of 3,477')
  })
  it('shows indexing once the copy is done, and nothing when idle', () => {
    expect(progressLine({ importedFiles: 3477, pendingFiles: 700, copy: { done: 3477, total: 3477 }, indexing: 700 })).toBe('Indexing 700 sessions')
    expect(progressLine({ importedFiles: 3477, pendingFiles: 1, copy: { done: 3477, total: 3477 }, indexing: 1 })).toBe('Indexing 1 session')
    expect(progressLine({ importedFiles: 3477, pendingFiles: 0, copy: { done: 3477, total: 3477 }, indexing: 0 })).toBeNull()
    expect(progressLine(null)).toBeNull()
  })
  it('falls back to the plain counters when the extra fields are missing', () => {
    expect(progressLine({ importedFiles: 5, pendingFiles: 5 })).toBe('Importing 5 of 10')
    expect(progressLine({ importedFiles: 5, pendingFiles: 0 })).toBeNull()
  })
})

describe('buildQuery', () => {
  it('turns the form into a search query and drops empty filters', () => {
    expect(buildQuery({ text: ' swift ', profileId: '', projectPath: '', from: '', to: '' })).toEqual({ text: 'swift' })
    expect(buildQuery({ text: 'x', profileId: 'p1', projectPath: '/w', from: '2026-03-01', to: '2026-03-31' })).toEqual({
      text: 'x', profileIds: ['p1'], projectPath: '/w', from: '2026-03-01T00:00:00.000Z', to: '2026-03-31T23:59:59.999Z'
    })
  })
})

describe('empty result note', () => {
  it('states in one short line that sub-agent and tool-result files are archived but not searched', () => {
    expect(EMPTY_RESULT_NOTE).toMatch(/sub-agent/i)
    expect(EMPTY_RESULT_NOTE).toMatch(/tool-result/i)
    expect(EMPTY_RESULT_NOTE.length).toBeLessThan(160)
  })
})
