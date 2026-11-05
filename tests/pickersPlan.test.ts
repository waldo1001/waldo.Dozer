import { describe, expect, it } from 'vitest'
import type { PermissionRequest } from '../src/shared/contracts'
import type { ChatItem } from '../src/renderer/src/chat/model'
import { KEEP_PLANNING_NOTE, buildKeepPlanning, buildPlanApproval, findPlanText, planTextOf } from '../src/renderer/src/chat/pickers/plan'

const request = (input: Record<string, unknown>, id = 'r1'): PermissionRequest => ({
  id,
  sessionId: 's1',
  toolName: 'ExitPlanMode',
  input,
  hasSuggestions: false,
  blockedPath: null,
  decisionReason: null,
  createdAt: '2026-11-05T10:00:00.000Z'
})

describe('planTextOf', () => {
  it('reads input.plan when it is a non-empty string', () => {
    expect(planTextOf({ plan: '## Steps\n1. Do it' })).toBe('## Steps\n1. Do it')
  })
  it('is null when the input has no plan text (sdk-tools.d.ts declares none), or an empty one', () => {
    expect(planTextOf({})).toBeNull()
    expect(planTextOf({ plan: '   ' })).toBeNull()
    expect(planTextOf({ plan: 42 })).toBeNull()
    expect(planTextOf({ allowedPrompts: [{ tool: 'Bash', prompt: 'run tests' }] })).toBeNull()
  })
})

describe('buildPlanApproval', () => {
  it('answers with a copy of the original input: nothing added, nothing dropped, the original untouched', () => {
    const input = { plan: 'P', allowedPrompts: [{ tool: 'Bash', prompt: 'run tests' }] }
    const answer = buildPlanApproval(input)
    expect(answer).toEqual({ kind: 'answer', updatedInput: { plan: 'P', allowedPrompts: [{ tool: 'Bash', prompt: 'run tests' }] } })
    expect(answer.kind === 'answer' && answer.updatedInput).not.toBe(input)
    expect(input).toEqual({ plan: 'P', allowedPrompts: [{ tool: 'Bash', prompt: 'run tests' }] })
  })
  it('does not invent a plan field when the input has none', () => {
    expect(buildPlanApproval({})).toEqual({ kind: 'answer', updatedInput: {} })
  })
})

describe('buildKeepPlanning', () => {
  it('denies with the default note, or with the user feedback after it', () => {
    expect(buildKeepPlanning('')).toEqual({ kind: 'deny', note: KEEP_PLANNING_NOTE })
    expect(buildKeepPlanning('  ')).toEqual({ kind: 'deny', note: KEEP_PLANNING_NOTE })
    expect(buildKeepPlanning(' use the existing helper ')).toEqual({ kind: 'deny', note: `${KEEP_PLANNING_NOTE} Feedback: use the existing helper` })
  })
})

describe('findPlanText', () => {
  const write = (filePath: string, content: string): ChatItem => ({
    kind: 'assistant',
    messageId: 'm' + filePath,
    streaming: false,
    at: null,
    blocks: [{ type: 'tool', id: 't' + filePath, name: 'Write', input: { file_path: filePath, content }, result: null, children: [] }]
  })
  const text = (t: string): ChatItem => ({ kind: 'assistant', messageId: 'mt' + t, streaming: false, at: null, blocks: [{ type: 'text', text: t }] })
  const ask = (r: PermissionRequest): ChatItem => ({ kind: 'permission', request: r, answer: null })

  it('prefers the plan in the request', () => {
    const r = request({ plan: 'From input' })
    expect(findPlanText([write('/Users/x/.claude/plans/a.md', 'file plan'), ask(r)], r)).toBe('From input')
  })
  it('falls back to the newest plan file Claude wrote before the request', () => {
    const r = request({})
    const items = [write('/Users/x/.claude/plans/a.md', 'old plan'), text('thinking'), write('/Users/x/.claude/plans/b.md', 'new plan'), ask(r)]
    expect(findPlanText(items, r)).toBe('new plan')
  })
  it('ignores writes that are not plan files and writes after the request', () => {
    const r = request({})
    expect(findPlanText([write('/work/src/a.ts', 'code'), ask(r), write('/Users/x/.claude/plans/late.md', 'late')], r)).toBeNull()
  })
  it('falls back to the last text message of the turn when no plan file was written', () => {
    const r = request({})
    expect(findPlanText([text('Here is what I will do: ...'), ask(r)], r)).toBe('Here is what I will do: ...')
  })
  it('is null when nothing precedes the request', () => {
    const r = request({})
    expect(findPlanText([ask(r)], r)).toBeNull()
  })
})
