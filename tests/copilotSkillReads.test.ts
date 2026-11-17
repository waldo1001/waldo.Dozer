import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copilotPolicy } from '../src/main/sessions/copilot/approvals'

// Slice 82b, B5 (P13): a read inside a skill root never shows a card. Temp folders only.
let base: string
let root: string
let folder: string
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-copilot-reads-')))
  root = join(base, 'skills')
  folder = join(base, 'project')
  mkdirSync(join(root, 's'), { recursive: true })
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(root, 's', 'notes.txt'), 'x')
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

describe('B5: copilotPolicy with readRoots', () => {
  it('a read inside a root is allowed in every mode, and a card without roots', () => {
    const request = { kind: 'read', path: join(root, 's', 'notes.txt') }
    expect(copilotPolicy('ask', request, folder, undefined, [root])).toBe('allow')
    expect(copilotPolicy('plan', request, folder, undefined, [root])).toBe('allow')
    expect(copilotPolicy('chat', request, folder, undefined, [root])).toBe('allow')
    expect(copilotPolicy('ask', request, folder)).toBe('card')
    expect(copilotPolicy('ask', request, folder, undefined, [])).toBe('card')
  })

  it('a symlink inside the root that points outside is a card; a root-next-door is a card', () => {
    const outside = join(base, 'outside.txt')
    writeFileSync(outside, 'secret')
    symlinkSync(outside, join(root, 's', 'link.txt'))
    mkdirSync(join(base, 'skills-x'))
    writeFileSync(join(base, 'skills-x', 'a.txt'), 'x')
    expect(copilotPolicy('ask', { kind: 'read', path: join(root, 's', 'link.txt') }, folder, undefined, [root])).toBe('card')
    expect(copilotPolicy('ask', { kind: 'read', path: join(base, 'skills-x', 'a.txt') }, folder, undefined, [root])).toBe('card')
  })

  it('a write inside the root and a shell request are not allowed by the root', () => {
    expect(copilotPolicy('ask', { kind: 'write', fileName: join(root, 's', 'notes.txt') }, folder, undefined, [root])).toBe('card')
    expect(copilotPolicy('autopilot', { kind: 'write', fileName: join(root, 's', 'new.txt') }, folder, undefined, [root])).toBe('card')
  })

  it('a managed approval stays a card', () => {
    expect(copilotPolicy('ask', { kind: 'read', path: join(root, 's', 'notes.txt'), managedApprovalRequired: true }, folder, undefined, [root])).toBe('card')
  })
})
