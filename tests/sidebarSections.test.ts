import { describe, expect, it } from 'vitest'
import { SECTIONS_STORAGE_KEY, SIDEBAR_SECTIONS, parseCollapsed, serializeCollapsed, toggleSection, type SidebarSectionId } from '../src/renderer/src/shell/sidebarSections'

describe('parseCollapsed', () => {
  it('null and [] give an empty set', () => {
    expect(parseCollapsed(null).size).toBe(0)
    expect(parseCollapsed('[]').size).toBe(0)
  })

  it('keeps the known ids', () => {
    expect(parseCollapsed('["spaces","chats"]')).toEqual(new Set(['chats', 'spaces']))
  })

  it('keeps the remote id (slice 131)', () => {
    expect(parseCollapsed('["remote","chats"]')).toEqual(new Set(['chats', 'remote']))
  })

  it('drops the retired profiles and accounts ids (slice 103)', () => {
    expect(parseCollapsed('["profiles","spaces"]')).toEqual(new Set(['spaces']))
    expect(parseCollapsed('["accounts"]').size).toBe(0)
  })

  it('drops junk: invalid JSON, a non-array, unknown or non-string entries, duplicates', () => {
    expect(parseCollapsed('{').size).toBe(0)
    expect(parseCollapsed('"spaces"').size).toBe(0)
    expect(parseCollapsed('{"a":1}').size).toBe(0)
    const set = parseCollapsed('["spaces","nope",3,"spaces"]')
    expect(set).toEqual(new Set(['spaces']))
    expect(set.size).toBe(1)
  })
})

describe('serializeCollapsed', () => {
  it('puts remote last (slice 131)', () => {
    expect(serializeCollapsed(new Set<SidebarSectionId>(['remote', 'chats']))).toBe('["chats","remote"]')
  })

  it('writes a JSON array in the fixed section order', () => {
    expect(serializeCollapsed(new Set<SidebarSectionId>(['spaces', 'chats']))).toBe('["chats","spaces"]')
    expect(serializeCollapsed(new Set())).toBe('[]')
  })

  it('round-trips all 16 subsets', () => {
    for (let mask = 0; mask < 16; mask++) {
      const set = new Set<SidebarSectionId>(SIDEBAR_SECTIONS.filter((_, i) => (mask & (1 << i)) !== 0))
      expect(parseCollapsed(serializeCollapsed(set))).toEqual(set)
    }
  })
})

describe('toggleSection', () => {
  it('adds without mutating the input', () => {
    const s = new Set<SidebarSectionId>(['chats'])
    expect(toggleSection(s, 'spaces')).toEqual(new Set(['chats', 'spaces']))
    expect(s.size).toBe(1)
  })

  it('removes an id that is there', () => {
    expect(toggleSection(new Set<SidebarSectionId>(['spaces']), 'spaces').size).toBe(0)
  })
})

describe('SECTIONS_STORAGE_KEY', () => {
  it('is its own key', () => {
    expect(SECTIONS_STORAGE_KEY).toBe('dozer.sidebar.collapsed')
    expect(SECTIONS_STORAGE_KEY).not.toBe('dozer.sidebarWidth')
    expect(SECTIONS_STORAGE_KEY).not.toBe('dozer.spaces.expanded')
  })
})

describe('the operators section id (slice 210b)', () => {
  it('round-trips through serializeCollapsed and parseCollapsed and sorts first', () => {
    const set = new Set<SidebarSectionId>(['spaces', 'operators'])
    expect(serializeCollapsed(set)).toBe('["operators","spaces"]')
    expect(parseCollapsed('["spaces","operators"]')).toEqual(set)
    expect(SIDEBAR_SECTIONS[0]).toBe('operators')
  })
})
