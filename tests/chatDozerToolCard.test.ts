import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AgentNameContext } from '../src/renderer/src/chat/agentName'
import { dozerToolCard } from '../src/renderer/src/chat/dozerToolCard'
import { PermissionCard } from '../src/renderer/src/chat/PermissionCard'
import type { PermissionAnswer, PermissionRequest } from '../src/shared/contracts'

// Slice 221 (B1): the permission card of Dozer's own tools, and the agent's name on every card.
const request = (toolName: string, input: Record<string, unknown> = { title: 'T' }): PermissionRequest => ({
  id: 'r1', sessionId: 's1', toolName, input, hasSuggestions: false, blockedPath: null, decisionReason: 'Why', createdAt: '2026-12-23T10:00:00.000Z'
})

const html = (r: PermissionRequest, agent?: string, answer: PermissionAnswer | null = null): string => {
  const card = createElement(PermissionCard, { request: r, answer, active: true, readOnly: false, onAnswer: () => undefined })
  return renderToStaticMarkup(agent === undefined ? card : createElement(AgentNameContext.Provider, { value: agent }, card))
}

describe('dozerToolCard (B1.2)', () => {
  it.each([
    ['mcp__dozer-links__schedule_prompt', 'create a schedule', 'Create a schedule'],
    ['mcp__dozer-operator__schedule_prompt', 'create a schedule', 'Create a schedule'],
    ['mcp__dozer-assistant__schedule_prompt', 'create a schedule', 'Create a schedule'],
    ['mcp__dozer-links__update_schedule', 'change a schedule', 'Change a schedule'],
    ['mcp__dozer-operator__update_schedule', 'change a schedule', 'Change a schedule'],
    ['mcp__dozer-assistant__update_schedule', 'change a schedule', 'Change a schedule'],
    ['mcp__dozer-operator__start_in_space', 'start a session in a space', 'Start a session in a space'],
    ['mcp__dozer-assistant__start_session', 'start a session in a space', 'Start a session in a space'],
    ['mcp__dozer-operator__set_instructions', 'replace its instructions', 'Replace the instructions'],
    ['mcp__dozer-operator__add_space', 'add a space', 'Add a space'],
    ['mcp__dozer-operator__set_always_allow', 'always allow a space', 'Always allow a space'],
    ['mcp__dozer-links__send_to_session', 'send a message to "T"', 'Send a message to "T"'],
    ['mcp__dozer-links__start_session', 'start a nested session "T"', 'Start a nested session "T"']
  ])('%s', (name, action, answered) => {
    expect(dozerToolCard(name, { title: 'T' })).toEqual({ action, answered })
  })

  it('any other tool has no card', () => {
    expect(dozerToolCard('mcp__dozer-links__read_session', {})).toBeNull()
    expect(dozerToolCard('Bash', { command: 'ls' })).toBeNull()
  })

  it('a nested session is named by its trimmed title, or not at all', () => {
    expect(dozerToolCard('mcp__dozer-links__start_session', { title: '' })).toEqual({ action: 'start a nested session', answered: 'Start a nested session' })
    expect(dozerToolCard('mcp__dozer-links__start_session', { title: ' Fix ' })).toEqual({ action: 'start a nested session "Fix"', answered: 'Start a nested session "Fix"' })
  })
})

describe('PermissionCard of Dozer tools (B1.3 to B1.6)', () => {
  it('names the agent and the action, not the tool', () => {
    const out = html(request('mcp__dozer-links__schedule_prompt'), 'Codex')
    expect(out).toContain('Codex wants to create a schedule')
    expect(out).not.toContain('mcp__dozer-links__schedule_prompt</strong>')
    expect(out).not.toContain('<pre')
    expect(out).not.toContain('Claude')
    expect(out).toContain('Tell Codex why (optional)')
    expect(out).toContain('Note for Codex when denying')
    expect(out).toContain('Why')
  })

  it('names Copilot', () => {
    expect(html(request('mcp__dozer-operator__set_instructions'), 'Copilot')).toContain('Copilot wants to replace its instructions')
  })

  it('is Claude without a provider', () => {
    expect(html(request('mcp__dozer-operator__add_space'))).toContain('Claude wants to add a space')
  })

  it('the answered line shows the plain action without the raw name', () => {
    const out = html(request('mcp__dozer-operator__schedule_prompt'), undefined, { kind: 'allow_once' })
    expect(out).toContain('Allowed once')
    expect(out).toContain('Create a schedule')
    expect(out).not.toContain('permission-tool')
    expect(out).not.toContain('dozer-operator')
  })

  it('another MCP tool keeps the generic title with the agent', () => {
    const out = html(request('mcp__github__create_issue'), 'Codex')
    expect(out).toContain('Codex wants to use')
    expect(out).toContain('<strong>mcp__github__create_issue</strong>')
  })

  it('the answered send card names the receiver', () => {
    expect(html(request('mcp__dozer-links__send_to_session'), undefined, { kind: 'allow_once' })).toContain('Send a message to &quot;T&quot;')
  })
})
