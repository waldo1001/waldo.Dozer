import { describe, expect, it } from 'vitest'
import { classOf, eventClassOf } from '../src/shared/remoteClasses'

describe('remote classes (122c, B4)', () => {
  it('local, off, variant and forwarded channels', () => {
    expect(classOf('updates:restart')).toBe('local')
    expect(classOf('sessions:setVisible')).toBe('local')
    expect(classOf('settings:update')).toBe('local')
    expect(classOf('remote:serving')).toBe('local')
    expect(classOf('files:open')).toBe('off')
    expect(classOf('files:write')).toBe('off')
    expect(classOf('browser:navigate')).toBe('off')
    expect(classOf('accounts:logout')).toBe('off')
    expect(classOf('archive:saveExport')).toBe('variant')
    expect(classOf('git:openDiffWindow')).toBe('variant')
    expect(classOf('sessions:send')).toBe('forwarded')
    expect(classOf('sessions:list')).toBe('forwarded')
  })

  it('a channel that is not a method of the API throws', () => {
    expect(() => classOf('nope:x')).toThrow('No remote class for nope:x')
    expect(() => classOf('sessions')).toThrow('No remote class for sessions')
    expect(() => classOf('sessions:send:x')).toThrow('No remote class for sessions:send:x')
  })

  it('event classes', () => {
    expect(eventClassOf('app:select-session')).toBe('local')
    expect(eventClassOf('remote:serving')).toBe('local')
    expect(eventClassOf('settings:changed')).toBe('local')
    expect(eventClassOf('browser:state')).toBe('off')
    expect(eventClassOf('session:summary')).toBe('forwarded')
    expect(eventClassOf('something:new')).toBe('forwarded')
  })
})
