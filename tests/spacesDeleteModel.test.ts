import { describe, expect, it } from 'vitest'
import { droppedByTrash, failedFilesNote, gitWarning, openSessionsHint, statesErrorNote, trashQuestion } from '../src/renderer/src/spaces/deleteModel'
import { summary } from './overviewHelpers'

describe('trashQuestion (slice 90b, B10)', () => {
  it('names the folder alone when it has no sessions', () => {
    expect(trashQuestion('Test-Spike', { sessions: 0, folderExists: true })).toBe('Move Test-Spike to the Trash?')
  })
  it('names the sessions, plural', () => {
    expect(trashQuestion('Test-Spike', { sessions: 3, folderExists: true })).toBe('Move Test-Spike and its 3 sessions to the Trash?')
  })
  it('names one session in the singular', () => {
    expect(trashQuestion('Test-Spike', { sessions: 1, folderExists: true })).toBe('Move Test-Spike and its 1 session to the Trash?')
  })
  it('says the folder is gone', () => {
    expect(trashQuestion('Test-Spike', { sessions: 2, folderExists: false })).toBe('The folder is already gone. Move its 2 sessions to the Trash?')
    expect(trashQuestion('Test-Spike', { sessions: 1, folderExists: false })).toBe('The folder is already gone. Move its 1 session to the Trash?')
  })
})

describe('gitWarning (slice 90b, B10)', () => {
  it('gives no line for null, none and a clean repo', () => {
    expect(gitWarning(null)).toBeNull()
    expect(gitWarning({ kind: 'none' })).toBeNull()
    expect(gitWarning({ kind: 'ok', changes: 0, unpushed: 0 })).toBeNull()
  })
  it('joins the non-zero parts', () => {
    expect(gitWarning({ kind: 'ok', changes: 3, unpushed: 0 })).toBe('3 uncommitted changes')
    expect(gitWarning({ kind: 'ok', changes: 0, unpushed: 2 })).toBe('2 commits not pushed')
    expect(gitWarning({ kind: 'ok', changes: 1, unpushed: 1 })).toBe('1 uncommitted change, 1 commit not pushed')
  })
  it('says when git could not be checked', () => {
    expect(gitWarning({ kind: 'failed' })).toBe('Could not check git.')
  })
})

describe('failedFilesNote (slice 90b, B10)', () => {
  it('is null for none, singular for one, plural otherwise', () => {
    expect(failedFilesNote(0)).toBeNull()
    expect(failedFilesNote(1)).toBe('1 history file could not be moved')
    expect(failedFilesNote(4)).toBe('4 history files could not be moved')
  })
})

describe('droppedByTrash (slice 90b, B11)', () => {
  it('drops the folder and what is inside it, and keeps a sibling with the same prefix', () => {
    const list = [summary({ id: 'a', projectPath: '/a/b' }), summary({ id: 'b', projectPath: '/a/b/sub' }), summary({ id: 'c', projectPath: '/a/b-other' })]
    expect(droppedByTrash(list, '/a/b').map((s) => s.id)).toEqual(['c'])
  })
  it('returns the list unchanged when nothing matches', () => {
    const list = [summary({ id: 'c', projectPath: '/x' })]
    expect(droppedByTrash(list, '/a/b')).toEqual(list)
  })
})

describe('openSessionsHint (slice 93a, B3)', () => {
  it('is null for none, singular for one, plural otherwise', () => {
    expect(openSessionsHint(0)).toBeNull()
    expect(openSessionsHint(1)).toBe('1 open session')
    expect(openSessionsHint(3)).toBe('3 open sessions')
  })
})

describe('statesErrorNote (slice 93a, B4)', () => {
  it('names the failed check and the reason', () => {
    expect(statesErrorNote('boom')).toBe('Could not check the hidden spaces: boom')
  })
})
