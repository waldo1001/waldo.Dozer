import { describe, expect, it } from 'vitest'
import type { ArchiveHit, SessionSummary } from '../src/shared/contracts'
import { SOURCE_ROOT_ID } from '../src/main/archive/copy/roots'
import { CLAUDE_HOME_ROOT, archiveFolderLabel, EMPTY_FORM, EMPTY_RESULT_NOTE, buildQuery, routeArchiveFilter, worktreesNote, hitAccountLabel, hitProfile, progressLine, resumeState, snippetParts } from '../src/renderer/src/archive/model'
import { makeAccount, makeProfile } from './authFakes'

const hit = (over: Partial<ArchiveHit> = {}): ArchiveHit => ({
  sessionId: 's1', profileId: 'p1', accountId: 'a1', projectPath: '/work/demo', title: 'T', startedAt: '2026-03-01T10:00:00.000Z', endedAt: null, turns: 2,
  snippet: '', attribution: 'exact', resumable: true, ...over
})
const profile = (id: string, over: Parameters<typeof makeProfile>[0] = {}) => makeProfile({ id, name: id, accountId: 'a1', ...over })
const accounts = [makeAccount({ id: 'a1', label: 'Test-A' }), makeAccount({ id: 'a2', label: 'Test-B' }), makeAccount({ id: 'a3', label: 'Test-C', deletedAt: '2026-01-01T00:00:00.000Z' })]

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

describe('resumeState (decisions 52, 62)', () => {
  const profiles = [profile('p1'), profile('gone', { deletedAt: '2026-01-01T00:00:00.000Z' }), profile('on-b', { accountId: 'a2' })]
  const live: SessionSummary[] = []

  it('resumes under the hit\'s own profile and always passes the hit\'s account', () => {
    expect(resumeState(hit(), profiles, accounts, live)).toEqual({ kind: 'enabled', profileId: 'p1', accountId: 'a1' })
  })
  it('keeps the hit\'s account even when the profile has been attached elsewhere since', () => {
    expect(resumeState(hit({ profileId: 'on-b', accountId: 'a1' }), profiles, accounts, live)).toEqual({ kind: 'enabled', profileId: 'on-b', accountId: 'a1' })
  })
  it('an import has no profile of its own: it resumes under a profile attached to its account, by name', () => {
    expect(resumeState(hit({ profileId: 'a1', attribution: 'mixed' }), [profile('zed'), profile('alpha')], accounts, live)).toEqual({ kind: 'enabled', profileId: 'alpha', accountId: 'a1' })
  })
  it('is disabled with a reason when no profile is attached to the account of an import', () => {
    const state = resumeState(hit({ profileId: 'a2', accountId: 'a2' }), [profile('p1')], accounts, live)
    expect(state.kind).toBe('disabled')
    expect(state.kind === 'disabled' && state.reason).toMatch(/no profile/i)
  })
  it('is disabled with a reason when the source is gone', () => {
    const state = resumeState(hit({ resumable: false }), profiles, accounts, live)
    expect(state.kind).toBe('disabled')
    expect(state.kind === 'disabled' && state.reason).toMatch(/no longer/i)
  })
  it('is disabled with a reason when the account is deleted or unknown', () => {
    for (const accountId of ['a3', 'nobody', null]) {
      const state = resumeState(hit({ accountId }), profiles, accounts, live)
      expect(state.kind).toBe('disabled')
      expect(state.kind === 'disabled' && state.reason).toMatch(/account/i)
    }
  })
  it('is disabled for the history of ~/.claude, with the terminal reason', () => {
    expect(resumeState(hit({ profileId: CLAUDE_HOME_ROOT, accountId: CLAUDE_HOME_ROOT }), profiles, accounts, [])).toEqual({ kind: 'disabled', reason: 'Resume it in the terminal or Claude Desktop' })
  })
  it('offers to open a session Dozer already knows instead of starting a second one', () => {
    const known = { id: 's1', origin: 'dozer' } as SessionSummary
    expect(resumeState(hit(), profiles, accounts, [known])).toEqual({ kind: 'open', sessionId: 's1' })
    expect(resumeState(hit(), profiles, accounts, [{ id: 's1', origin: 'import' } as SessionSummary]).kind).toBe('enabled')
  })
})

describe('hit labels', () => {
  it('uses the root id main uses for ~/.claude', () => {
    expect(CLAUDE_HOME_ROOT).toBe(SOURCE_ROOT_ID)
  })
  it('finds the profile of a hit only when it is a live profile (an import carries the account id there)', () => {
    const profiles = [profile('p1')]
    expect(hitProfile(hit(), profiles)?.id).toBe('p1')
    expect(hitProfile(hit({ profileId: 'a1' }), profiles)).toBeUndefined()
    expect(hitProfile(hit({ profileId: null }), profiles)).toBeUndefined()
  })
  it('names the account of a hit, ~/.claude history, or an unknown account', () => {
    expect(hitAccountLabel(hit(), accounts)).toBe('Test-A')
    expect(hitAccountLabel(hit({ accountId: CLAUDE_HOME_ROOT }), accounts)).toBe('~/.claude history')
    expect(hitAccountLabel(hit({ accountId: 'a3' }), accounts)).toBe('Unknown account')
    expect(hitAccountLabel(hit({ accountId: null }), accounts)).toBe('Unknown account')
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
    expect(buildQuery({ text: ' swift ', profileId: '', accountId: '', projectPath: '', from: '', to: '' })).toEqual({ text: 'swift' })
    expect(buildQuery({ text: 'x', profileId: 'p1', accountId: 'a1', projectPath: '/w', from: '2026-03-01', to: '2026-03-31' })).toEqual({
      text: 'x', profileIds: ['p1'], accountIds: ['a1'], projectPath: '/w', from: '2026-03-01T00:00:00.000Z', to: '2026-03-31T23:59:59.999Z'
    })
  })
  it('filters by account alone', () => {
    expect(buildQuery({ text: 'x', profileId: '', accountId: 'a2', projectPath: '', from: '', to: '' })).toEqual({ text: 'x', accountIds: ['a2'] })
  })
})

describe('empty result note', () => {
  it('states in one short line that sub-agent and tool-result files are archived but not searched', () => {
    expect(EMPTY_RESULT_NOTE).toMatch(/sub-agent/i)
    expect(EMPTY_RESULT_NOTE).toMatch(/tool-result/i)
    expect(EMPTY_RESULT_NOTE.length).toBeLessThan(160)
  })
})

describe('slice 30: folder plus worktrees', () => {
  it('T31 buildQuery carries alsoProjectPaths only with a folder, at most 500', () => {
    expect(buildQuery({ ...EMPTY_FORM, projectPath: '/w', alsoProjectPaths: ['/w/x'] })).toEqual({ text: '', projectPath: '/w', alsoProjectPaths: ['/w/x'], limit: 500 })
    expect('alsoProjectPaths' in buildQuery({ ...EMPTY_FORM, projectPath: '/w', alsoProjectPaths: [] })).toBe(false)
    expect('alsoProjectPaths' in buildQuery({ ...EMPTY_FORM, projectPath: '', alsoProjectPaths: ['/w/x'] })).toBe(false)
    expect(buildQuery({ ...EMPTY_FORM, projectPath: '/w', alsoProjectPaths: Array.from({ length: 501 }, (_, i) => `/w/${i}`) }).alsoProjectPaths).toHaveLength(500)
  })

  it('T32 routeArchiveFilter reads both keys defensively', () => {
    expect(routeArchiveFilter({ kind: 'archive', projectPath: '/w', alsoProjectPaths: ['/x', 3] })).toEqual({ projectPath: '/w', alsoProjectPaths: ['/x'], assistantOnly: false })
    expect(routeArchiveFilter({ kind: 'archive' })).toEqual({ projectPath: '', alsoProjectPaths: [], assistantOnly: false })
    expect(routeArchiveFilter({ kind: 'home', projectPath: '/w' })).toEqual({ projectPath: '', alsoProjectPaths: [], assistantOnly: false })
  })

  it('T33 worktreesNote', () => {
    expect(worktreesNote(0)).toBeNull()
    expect(worktreesNote(1)).toBe('Includes 1 Claude worktree of this folder')
    expect(worktreesNote(2)).toBe('Includes 2 Claude worktrees of this folder')
  })
})

describe('archiveFolderLabel (slice 45b, B20)', () => {
  it('gives Chat for the chat folder (also with a trailing slash), else the folder name', () => {
    expect(archiveFolderLabel('/home/chat-cwd', '/home/chat-cwd')).toBe('Chat')
    expect(archiveFolderLabel('/home/chat-cwd/', '/home/chat-cwd')).toBe('Chat')
    expect(archiveFolderLabel('/work/demo', '/home/chat-cwd')).toBe('demo')
    expect(archiveFolderLabel('/home/chat-cwd', '')).toBe('chat-cwd')
  })
})
