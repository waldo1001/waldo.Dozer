import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { accessLines } from '../src/renderer/src/remote/accessModel'
import { localWaitingText, switchConfirmText, switchMenu, switchRowText } from '../src/renderer/src/remote/remoteModel'
import { deviceWord } from '../src/shared/device'
import type { RemoteServing, RemoteStatus } from '../src/shared/remote'

/** Slice 149b: the device word and the neutral wording, pure on every platform. */
const text = (rel: string): string => readFileSync(join(__dirname, '..', rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const status = { supported: true, state: 'detached', showsHost: false, hostId: null, name: null, error: null } as unknown as RemoteStatus
const serving = (over: Partial<RemoteServing> = {}): RemoteServing => ({ supported: true, on: true, listening: true, testCopy: false, clients: 2, error: null, target: 'waldo@mini', ...over })

describe('device word and texts (149b B1, B6, B7)', () => {
  it('deviceWord', () => {
    expect(deviceWord(true)).toBe('PC')
    expect(deviceWord(false)).toBe('Mac')
  })

  it('the renderer functions take the device, default Mac', () => {
    expect(switchRowText(status, 'PC')).toBe('This PC')
    expect(switchMenu([], status, 'PC')[0]!.label).toBe('This PC')
    expect(switchConfirmText(null, 'PC')).toBe('Switch to this PC? The text you are writing is lost.')
    expect(localWaitingText(2, 'PC')).toBe('2 sessions on this PC need you')
    expect(switchRowText(status)).toBe('This Mac')
    expect(switchMenu([], status)[0]!.label).toBe('This Mac')
    expect(switchConfirmText(null)).toBe('Switch to this Mac? The text you are writing is lost.')
    expect(localWaitingText(2)).toBe('2 sessions on this Mac need you')
  })

  it('the access lines say computer', () => {
    expect(accessLines(serving({ clients: 0 }))).toEqual(['Attach from another computer with the target waldo@mini', 'Nothing attached'])
  })

  it('source checks', () => {
    const hosts = text('src/renderer/src/remote/RemoteHostsCard.tsx')
    expect(hosts).toContain('status.supported')
    expect(hosts).toContain('Needs a key login: run ssh <target> once in PowerShell. See the README.')
    expect(hosts).toContain('isWindowsRenderer()')
    expect(hosts).not.toContain('serving.supported')
    expect(text('src/renderer/src/remote/RemoteSessionRoute.tsx')).not.toContain("'This Mac'")
    expect(text('src/main/remote/inline.ts')).not.toContain('THIS_MAC')
    expect(text('src/main/remote/clientInstance.ts')).not.toContain('remoteSupported(')
    expect(text('src/main/remote/watchInstance.ts')).not.toContain('remoteSupported(')
    expect(text('src/main/remote/host.ts')).toContain('Not available from another computer.')
  })
})
