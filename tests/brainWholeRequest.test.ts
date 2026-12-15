import { describe, expect, it } from 'vitest'
import { wholeRequest } from '../src/main/brain/wholeRequest'
import type { PermissionRequest } from '../src/shared/contracts'

// Slice 176 B4: the whole command of a request, or null; only a plain shell command qualifies.
const PROJECT = '/scratch/project'
const req = (toolName: string, input: Record<string, unknown>, over: Partial<PermissionRequest> = {}): PermissionRequest => ({ id: 'r1', sessionId: 's1', toolName, input, hasSuggestions: false, blockedPath: null, decisionReason: null, createdAt: '2026-12-15T10:00:00.000Z', ...over })

describe('wholeRequest: a Claude Bash command', () => {
  it('gives the command', () => {
    expect(wholeRequest(req('Bash', { command: 'npm test' }), PROJECT)).toBe('npm test')
  })
  it('also with description and timeout', () => {
    expect(wholeRequest(req('Bash', { command: 'npm test', description: 'Run the tests', timeout: 60_000 }), PROJECT)).toBe('npm test')
  })
  it('is null for dangerouslyDisableSandbox and run_in_background', () => {
    expect(wholeRequest(req('Bash', { command: 'ls', dangerouslyDisableSandbox: true }), PROJECT)).toBeNull()
    expect(wholeRequest(req('Bash', { command: 'ls', run_in_background: true }), PROJECT)).toBeNull()
  })
  it('is null when a blockedPath is set', () => {
    expect(wholeRequest(req('Bash', { command: 'cat /etc/hosts' }, { blockedPath: '/etc/hosts' }), PROJECT)).toBeNull()
  })
  it('is null for an empty or non-string command', () => {
    expect(wholeRequest(req('Bash', { command: '' }), PROJECT)).toBeNull()
    expect(wholeRequest(req('Bash', { command: 42 }), PROJECT)).toBeNull()
    expect(wholeRequest(req('Bash', {}), PROJECT)).toBeNull()
  })
  it('is null over 2,000 characters, and fine at 2,000', () => {
    expect(wholeRequest(req('Bash', { command: 'a'.repeat(2001) }), PROJECT)).toBeNull()
    expect(wholeRequest(req('Bash', { command: 'a'.repeat(2000) }), PROJECT)).toBe('a'.repeat(2000))
  })
  it('is null when redact changes the command', () => {
    expect(wholeRequest(req('Bash', { command: 'curl -H "Authorization: Bearer abcdefgh12345678"' }), PROJECT)).toBeNull()
    expect(wholeRequest(req('Bash', { command: 'deploy --password=hunter2hunter2' }), PROJECT)).toBeNull()
  })
})

describe('wholeRequest: other tools and runtimes', () => {
  it('is null for any other tool', () => {
    expect(wholeRequest(req('Edit', { file_path: '/scratch/project/a.ts', old_string: 'a', new_string: 'b' }), PROJECT)).toBeNull()
    expect(wholeRequest(req('Read', { file_path: '/scratch/project/a.ts' }), PROJECT)).toBeNull()
    expect(wholeRequest(req('AskUserQuestion', { questions: [{ question: 'Which?' }] }), PROJECT)).toBeNull()
  })
  it('Codex: the command when cwd is empty or the project, null for a cwd elsewhere', () => {
    expect(wholeRequest(req('CodexCommand', { command: 'ls -la', cwd: PROJECT, reason: null }), PROJECT)).toBe('ls -la')
    expect(wholeRequest(req('CodexCommand', { command: 'ls -la', cwd: '', reason: null }), PROJECT)).toBe('ls -la')
    expect(wholeRequest(req('CodexCommand', { command: 'ls -la', cwd: '/elsewhere', reason: null }), PROJECT)).toBeNull()
  })
  it('Copilot: the command of a shell request, null for the other kinds', () => {
    expect(wholeRequest(req('CopilotRequest', { kind: 'shell', command: 'git status', canOfferSession: true }), PROJECT)).toBe('git status')
    expect(wholeRequest(req('CopilotRequest', { kind: 'write', fileName: 'a.ts', diff: '' }), PROJECT)).toBeNull()
    expect(wholeRequest(req('CopilotRequest', { kind: 'url', url: 'https://example.com' }), PROJECT)).toBeNull()
  })
})
