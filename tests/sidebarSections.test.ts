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
  it('writes a JSON array in the fixed section order', () => {
    expect(serializeCollapsed(new Set<SidebarSectionId>(['spaces', 'chats']))).toBe('["chats","spaces"]')
    expect(serializeCollapsed(new Set())).toBe('[]')
  })

  it('round-trips all 8 subsets', () => {
    for (let mask = 0; mask < 8; mask++) {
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
    expect(SECTIONS_STORAGE_KEY).toBe('claunes.sidebar.collapsed')
    expect(SECTIONS_STORAGE_KEY).not.toBe('claunes.sidebarWidth')
    expect(SECTIONS_STORAGE_KEY).not.toBe('claunes.spaces.expanded')
  })
})
