import { describe, expect, it } from 'vitest'
import { SessionToolGrants, isGrantableTool } from '../src/main/sessions/toolGrants'

// Slice 111 (B1, B2): which tools can be granted, and the in-memory session grants.
describe('isGrantableTool (B1)', () => {
  it('T1: only mcp__ names up to 256 characters', () => {
    expect(isGrantableTool('mcp__claude_ai_waldo_wtf__search')).toBe(true)
    expect(isGrantableTool('Bash')).toBe(false)
    expect(isGrantableTool('mcp_x')).toBe(false)
    expect(isGrantableTool('Edit')).toBe(false)
    expect(isGrantableTool('mcp__' + 'a'.repeat(300))).toBe(false)
    expect(isGrantableTool('mcp__' + 'a'.repeat(251))).toBe(true)
  })
})

describe('SessionToolGrants (B2)', () => {
  it('T2: a grant is for one session and one exact tool name', () => {
    const grants = new SessionToolGrants()
    grants.add('s1', 'mcp__a__b')
    expect(grants.has('s1', 'mcp__a__b')).toBe(true)
    expect(grants.has('s2', 'mcp__a__b')).toBe(false)
    expect(grants.has('s1', 'mcp__a__c')).toBe(false)
  })
})
