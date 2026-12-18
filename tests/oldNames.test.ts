import { describe, expect, it } from 'vitest'
import { currentToolName, OLD_HANDOVER_CLOSE, OLD_HANDOVER_OPEN, OLD_HEADER_PREFIX, OLD_SESSION_LINK_PREFIX, OLD_TOOL_PREFIXES } from '../src/shared/oldNames'

describe('oldNames (slice 190c)', () => {
  it('names the old things the app still reads', () => {
    expect(OLD_SESSION_LINK_PREFIX).toBe('claunes://session/')
    expect(OLD_HANDOVER_OPEN).toBe('<claunes-handover>')
    expect(OLD_HANDOVER_CLOSE).toBe('</claunes-handover>')
    expect(OLD_HEADER_PREFIX).toBe('[Claunes] ')
    expect(OLD_TOOL_PREFIXES).toEqual(['mcp__claunes-links__', 'mcp__claunes-help__', 'mcp__claunes-assistant__', 'mcp__claunes-browser__'])
  })

  it.each(['links', 'help', 'assistant', 'browser'])('maps the old %s tool prefix to the new one', (group) => {
    expect(currentToolName(`mcp__claunes-${group}__x`)).toBe(`mcp__dozer-${group}__x`)
    expect(currentToolName(`mcp__claunes-${group}__read_page`)).toBe(`mcp__dozer-${group}__read_page`)
  })

  it('returns anything else as it is', () => {
    expect(currentToolName('mcp__other__x')).toBe('mcp__other__x')
    expect(currentToolName('mcp__dozer-links__x')).toBe('mcp__dozer-links__x')
    expect(currentToolName('mcp__claunes-other__x')).toBe('mcp__claunes-other__x')
    expect(currentToolName('Bash')).toBe('Bash')
    expect(currentToolName('')).toBe('')
  })

  it('maps only a prefix, not a name that merely contains one', () => {
    expect(currentToolName('x_mcp__claunes-links__y')).toBe('x_mcp__claunes-links__y')
  })
})
