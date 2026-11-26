import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copilotAnswer, copilotPolicy, isInside, type CopilotPolicy } from '../src/main/sessions/copilot/approvals'
import { agentModeFor, type CopilotRunMode } from '../src/main/sessions/copilot/modes'
import { IMAGE_TOOL } from '../src/main/sessions/copilot/pictures'

// Slice 74a, B5.1, B5.2, B5.4: the request policy and the answers. Temp folders only.
let root: string
let folder: string
const OUTSIDE = '/tmp/x'

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-copilot-approvals-')))
  folder = join(root, 'project')
  mkdirSync(join(folder, 'in'), { recursive: true })
  writeFileSync(join(folder, 'in', 'a.txt'), 'a')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const CHAT_READ = { deny: 'This is a read-only chat in its own folder.' }
const CHAT_WRITE = { deny: 'This is a read-only chat: it does not change files.' }
const CHAT_SHELL = { deny: 'This is a read-only chat: it does not run commands.' }
const MODES: CopilotRunMode[] = ['ask', 'acceptEdits', 'plan', 'autopilot', 'chat']

function policies(request: (folder: string) => Record<string, unknown>): CopilotPolicy[] {
  return MODES.map((mode) => copilotPolicy(mode, request(folder), folder))
}

describe('copilotPolicy (B5.1), one row per kind and one column per mode: ask, acceptEdits, plan, autopilot, chat', () => {
  it('read inside is allowed everywhere (P8)', () => {
    expect(policies((f) => ({ kind: 'read', path: join(f, 'in', 'a.txt'), intention: 'look' }))).toEqual(['allow', 'allow', 'allow', 'allow', 'allow'])
  })

  it('read inside by a resolved path counts the resolved path', () => {
    expect(copilotPolicy('ask', { kind: 'read', path: 'a.txt', resolvedPath: join(folder, 'in', 'a.txt') }, folder)).toBe('allow')
    expect(copilotPolicy('ask', { kind: 'read', path: join(folder, 'in', 'a.txt'), resolvedPath: `${OUTSIDE}/a.txt` }, folder)).toBe('card')
  })

  it('read outside is a card, and in a chat a denial', () => {
    expect(policies(() => ({ kind: 'read', path: `${OUTSIDE}/a.txt` }))).toEqual(['card', 'card', 'card', 'card', CHAT_READ])
  })

  it('write inside: ask and plan ask, accept edits and autopilot allow, a chat refuses', () => {
    expect(policies((f) => ({ kind: 'write', fileName: join(f, 'new.txt'), diff: '+x', canOfferSessionApproval: true }))).toEqual(['card', 'allow', 'card', 'allow', CHAT_WRITE])
  })

  it('write outside is a card in every mode but chat', () => {
    expect(policies(() => ({ kind: 'write', fileName: `${OUTSIDE}/new.txt`, diff: '+x', canOfferSessionApproval: true }))).toEqual(['card', 'card', 'card', 'card', CHAT_WRITE])
  })

  it('shell with every path inside, or none: only autopilot allows, a chat refuses', () => {
    const inside = (f: string): Record<string, unknown> => ({ kind: 'shell', fullCommandText: 'ls in', commands: [{ identifier: 'ls' }], possiblePaths: [join(f, 'in')], possibleUrls: [], canOfferSessionApproval: true })
    expect(policies(inside)).toEqual(['card', 'card', 'card', 'allow', CHAT_SHELL])
    expect(policies(() => ({ kind: 'shell', fullCommandText: 'echo hi', commands: [{ identifier: 'echo' }], possiblePaths: [], possibleUrls: [] }))).toEqual(['card', 'card', 'card', 'allow', CHAT_SHELL])
  })

  it('shell with a path outside is a card in every mode but chat', () => {
    expect(policies((f) => ({ kind: 'shell', fullCommandText: 'cat x', commands: [{ identifier: 'cat' }], possiblePaths: [join(f, 'in'), OUTSIDE], possibleUrls: [] }))).toEqual(['card', 'card', 'card', 'card', CHAT_SHELL])
  })

  it('url is a card, and allowed in a chat', () => {
    expect(policies(() => ({ kind: 'url', url: 'https://example.com', intention: 'read' }))).toEqual(['card', 'card', 'card', 'card', 'allow'])
  })

  it('mcp is always a card', () => {
    expect(policies(() => ({ kind: 'mcp', serverName: 's', toolName: 't', toolTitle: 'T', readOnly: true }))).toEqual(['card', 'card', 'card', 'card', 'card'])
  })

  it('memory is allowed everywhere (decision 711)', () => {
    expect(policies(() => ({ kind: 'memory' }))).toEqual(['allow', 'allow', 'allow', 'allow', 'allow'])
  })

  it('anything else is denied with its kind named', () => {
    expect(policies(() => ({ kind: 'custom-tool' }))).toEqual(MODES.map(() => ({ deny: 'Claunes does not handle custom-tool requests yet.' })))
  })
})

describe('paths that cannot be judged are outside (FIX round 1)', () => {
  const shell = (extra: Record<string, unknown>): Record<string, unknown> => ({ kind: 'shell', fullCommandText: 'x', commands: [{ identifier: 'x' }], possibleUrls: [], ...extra })

  it('autopilot asks for a shell path that starts with ~, holds $ or a backtick, or is relative without a working directory', () => {
    expect(copilotPolicy('autopilot', shell({ possiblePaths: ['~/Documents'] }), folder)).toBe('card')
    expect(copilotPolicy('autopilot', shell({ possiblePaths: ['$HOME/.ssh/id_rsa'] }), folder)).toBe('card')
    expect(copilotPolicy('autopilot', shell({ possiblePaths: ['`pwd`/x'] }), folder)).toBe('card')
    expect(copilotPolicy('autopilot', shell({ possiblePaths: ['passwd'] }), folder)).toBe('card')
  })

  it('a relative shell path is judged against the resolved working directory, or by its resolved path', () => {
    expect(copilotPolicy('autopilot', shell({ possiblePaths: ['in'], resolvedWorkingDirectory: folder }), folder)).toBe('allow')
    expect(copilotPolicy('autopilot', shell({ possiblePaths: ['..'], resolvedWorkingDirectory: join(folder, 'in') }), folder)).toBe('allow')
    expect(copilotPolicy('autopilot', shell({ possiblePaths: ['../../x'], resolvedWorkingDirectory: join(folder, 'in') }), folder)).toBe('card')
    expect(copilotPolicy('autopilot', shell({ possiblePaths: ['~/x'], resolvedPaths: { '~/x': join(folder, 'in', 'x') } }), folder)).toBe('allow')
    expect(copilotPolicy('autopilot', shell({ possiblePaths: ['in'], resolvedPaths: { in: '/tmp/x/in' }, resolvedWorkingDirectory: folder }), folder)).toBe('card')
  })

  it('a read or write path that starts with ~, is relative without a resolved path, or is empty or missing is a card', () => {
    expect(copilotPolicy('ask', { kind: 'read', path: '~/.ssh/id_rsa' }, folder)).toBe('card')
    expect(copilotPolicy('ask', { kind: 'read', path: 'in/a.txt' }, folder)).toBe('card')
    expect(copilotPolicy('ask', { kind: 'read' }, folder)).toBe('card')
    expect(copilotPolicy('ask', { kind: 'read', path: '' }, folder)).toBe('card')
    expect(copilotPolicy('autopilot', { kind: 'write', diff: '' }, folder)).toBe('card')
    expect(copilotPolicy('acceptEdits', { kind: 'write', fileName: 'new.txt', diff: '' }, folder)).toBe('card')
    expect(copilotPolicy('chat', { kind: 'read' }, folder)).toEqual(CHAT_READ)
  })

  it('managedApprovalRequired turns every allow into a card, and leaves a denial alone', () => {
    const managed = { managedApprovalRequired: true }
    expect(copilotPolicy('ask', { kind: 'read', path: join(folder, 'in', 'a.txt'), ...managed }, folder)).toBe('card')
    expect(copilotPolicy('autopilot', { kind: 'write', fileName: join(folder, 'n.txt'), ...managed }, folder)).toBe('card')
    expect(copilotPolicy('autopilot', shell({ possiblePaths: [], ...managed }), folder)).toBe('card')
    expect(copilotPolicy('ask', { kind: 'memory', ...managed }, folder)).toBe('card')
    expect(copilotPolicy('chat', { kind: 'write', fileName: join(folder, 'n.txt'), ...managed }, folder)).toEqual(CHAT_WRITE)
    expect(copilotPolicy('autopilot', { kind: 'write', fileName: join(folder, 'n.txt'), managedApprovalRequired: false }, folder)).toBe('allow')
  })
})

describe('isInside (B5.1)', () => {
  it('accepts the folder and below, refuses a sibling that starts the same and a dot-dot path', () => {
    expect(isInside(folder, folder)).toBe(true)
    expect(isInside(join(folder, 'a', 'b'), folder)).toBe(true)
    expect(isInside(`${folder}-other/x`, folder)).toBe(false)
    expect(isInside(`${folder}/../x`, folder)).toBe(false)
  })

  it('a symlink inside the folder that points outside is outside', () => {
    const outside = join(root, 'elsewhere')
    mkdirSync(outside)
    symlinkSync(outside, join(folder, 'link'))
    expect(isInside(join(folder, 'link', 'a.txt'), folder)).toBe(false)
    expect(isInside(join(folder, 'in', 'a.txt'), folder)).toBe(true)
  })

  it('a relative path is outside whatever the injected realpath says, an absolute one is judged by it', () => {
    const identity = (path: string): string => path
    expect(isInside('a/b', '/p', identity)).toBe(false)
    expect(isInside('./a', '/p', identity)).toBe(false)
    expect(isInside('/p/a', '/p', identity)).toBe(true)
    expect(isInside('a/b', '/p', () => '/p/a/b')).toBe(false)
  })

  it('the injected realpath decides when the path exists', () => {
    expect(isInside('/p/link/a', '/p', (path) => (path === resolve('/p/link/a') ? resolve('/q/a') : path))).toBe(false)
  })
})

describe('copilotAnswer (B5.2, B5.4)', () => {
  const write = { kind: 'write', fileName: '/p/a', diff: '', canOfferSessionApproval: true }
  const shell = { kind: 'shell', fullCommandText: 'ls', commands: [{ identifier: 'ls' }], possiblePaths: [], canOfferSessionApproval: true }

  it('allow once approves once', () => {
    expect(copilotAnswer({ kind: 'allow_once' }, write)).toEqual({ kind: 'approve-once' })
  })

  it('allow for the session: a write is covered by write, a shell by its command identifiers', () => {
    expect(copilotAnswer({ kind: 'allow_session' }, write)).toEqual({ kind: 'approve-for-session', approval: { kind: 'write' } })
    expect(copilotAnswer({ kind: 'allow_session' }, { ...shell, commands: [{ identifier: 'ls' }] })).toEqual({ kind: 'approve-for-session', approval: { kind: 'commands', commandIdentifiers: ['ls'] } })
  })

  it('a session answer for what cannot offer one, or for another kind, approves once only', () => {
    expect(copilotAnswer({ kind: 'allow_session' }, { ...write, canOfferSessionApproval: false })).toEqual({ kind: 'approve-once' })
    expect(copilotAnswer({ kind: 'allow_session' }, { ...shell, canOfferSessionApproval: false })).toEqual({ kind: 'approve-once' })
    expect(copilotAnswer({ kind: 'allow_session' }, { kind: 'url', url: 'https://x' })).toEqual({ kind: 'approve-once' })
  })

  it('deny rejects, with the note as feedback when one was written; stop rejects too', () => {
    expect(copilotAnswer({ kind: 'deny', note: 'n' }, write)).toEqual({ kind: 'reject', feedback: 'n' })
    expect(copilotAnswer({ kind: 'deny' }, write)).toEqual({ kind: 'reject' })
    expect(copilotAnswer({ kind: 'stop' }, write)).toEqual({ kind: 'reject' })
  })

  it('no answer ever has a kind with location or permanently', () => {
    const answers = [{ kind: 'allow_once' }, { kind: 'allow_session' }, { kind: 'deny', note: 'x' }, { kind: 'stop' }, { kind: 'answer', updatedInput: {} }] as const
    for (const request of [write, shell, { kind: 'read', path: '/p' }, { kind: 'url', url: 'u' }, { kind: 'mcp' }]) {
      for (const answer of answers) {
        const kind = String(copilotAnswer(answer, request)['kind'])
        expect(kind).not.toMatch(/location|permanently/)
      }
    }
  })
})

describe('agentModeFor (B3.1)', () => {
  it('maps the four modes and the chat', () => {
    expect(agentModeFor('ask')).toBe('interactive')
    expect(agentModeFor('acceptEdits')).toBe('interactive')
    expect(agentModeFor('plan')).toBe('plan')
    expect(agentModeFor('autopilot')).toBe('autopilot')
    expect(agentModeFor('chat')).toBe('interactive')
  })
})

describe('custom-tool requests of Claunes\' link tools (slice 83a, B2.6, P2)', () => {
  it('a link tool is allowed in every mode, any other custom tool is denied with the unhandled text', () => {
    for (const name of ['read_session', 'wait_for_session', 'start_session']) {
      expect(policies(() => ({ kind: 'custom-tool', toolName: name }))).toEqual(['allow', 'allow', 'allow', 'allow', 'allow'])
    }
    expect(policies(() => ({ kind: 'custom-tool', toolName: 'other' }))).toEqual(MODES.map(() => ({ deny: 'Claunes does not handle custom-tool requests yet.' })))
  })

  it('a link tool whose request managed policy wants a person to answer is a card', () => {
    expect(policies(() => ({ kind: 'custom-tool', toolName: 'read_session', managedApprovalRequired: true }))).toEqual(MODES.map(() => 'card'))
  })
})

describe('custom-tool request of the image generation tool (slice 85 FIX, decision 962)', () => {
  it('image_generation is allowed in every mode, a chat included', () => {
    expect(policies(() => ({ kind: 'custom-tool', toolName: IMAGE_TOOL }))).toEqual(['allow', 'allow', 'allow', 'allow', 'allow'])
  })

  it('managed approval still turns it into a card', () => {
    expect(policies(() => ({ kind: 'custom-tool', toolName: IMAGE_TOOL, managedApprovalRequired: true }))).toEqual(MODES.map(() => 'card'))
  })

  it('any other custom tool is still denied with the unhandled text', () => {
    expect(policies(() => ({ kind: 'custom-tool', toolName: 'other_tool' }))).toEqual(MODES.map(() => ({ deny: 'Claunes does not handle custom-tool requests yet.' })))
  })

  it('the tool name must match exactly: another case, a longer or padded name and a missing name are denied', () => {
    const denied = MODES.map(() => ({ deny: 'Claunes does not handle custom-tool requests yet.' }))
    for (const toolName of ['Image_Generation', 'image_generation_x', ' image_generation']) {
      expect(policies(() => ({ kind: 'custom-tool', toolName }))).toEqual(denied)
    }
    expect(policies(() => ({ kind: 'custom-tool' }))).toEqual(denied)
  })
})
