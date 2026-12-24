import { describe, expect, it } from 'vitest'
import { classOf, eventClassOf } from '../src/shared/remoteClasses'

/** Slice 215a (B1.1, B1.2): the operators of a host are the window's while it shows that host; `inboxAddFile` is off there. */
describe('remote classes of the operators group (215a, B1)', () => {
  it('list, noteSave and addSpace are forwarded', () => {
    expect(classOf('operators:list')).toBe('forwarded')
    expect(classOf('operators:noteSave')).toBe('forwarded')
    expect(classOf('operators:addSpace')).toBe('forwarded')
  })

  it('every operators method but inboxAddFile is forwarded', () => {
    for (const method of ['list', 'create', 'update', 'remove', 'restore', 'startConversation', 'memory', 'noteRead', 'noteSave', 'noteRemove', 'noteRestore', 'inboxAddText', 'inboxRead', 'addSpace', 'removeSpace', 'setAlwaysAllow']) {
      expect(classOf(`operators:${method}`), method).toBe('forwarded')
    }
  })

  it('inboxAddFile is off', () => {
    expect(classOf('operators:inboxAddFile')).toBe('off')
  })

  it('the two operator events are forwarded', () => {
    expect(eventClassOf('operators:changed')).toBe('forwarded')
    expect(eventClassOf('operators:memory-changed')).toBe('forwarded')
  })

  it('the new remote calls and the remote:operators event stay local', () => {
    expect(classOf('remote:operators')).toBe('local')
    expect(classOf('remote:startOperatorConversation')).toBe('local')
    expect(eventClassOf('remote:operators')).toBe('local')
  })
})
