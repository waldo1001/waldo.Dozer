import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { accessLines } from '../src/renderer/src/remote/accessModel'
import type { RemoteServing } from '../src/shared/remote'

const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
const serving = (over: Partial<RemoteServing> = {}): RemoteServing => ({ supported: true, on: true, listening: true, testCopy: false, clients: 2, error: null, target: 'waldo@mini', ...over })

describe('Remote access card (122c, B2.10)', () => {
  it('lists the target and the number of attached Macs', () => {
    expect(accessLines(serving())).toEqual(['Attach from another computer with the target waldo@mini', '2 attached'])
  })

  it('no Mac attached for zero', () => {
    expect(accessLines(serving({ clients: 0 }))).toEqual(['Attach from another computer with the target waldo@mini', 'Nothing attached'])
  })

  it('an error is the only line', () => {
    expect(accessLines(serving({ listening: false, error: 'The path of the socket is too long.' }))).toEqual(['Remote access is off: The path of the socket is too long.'])
  })

  it('off and not listening has no lines', () => {
    expect(accessLines(serving({ on: false, listening: false }))).toEqual([])
  })

  it('SettingsScreen renders RemoteAccessCard after KeepAwakeCard', () => {
    const settings = src('shell/SettingsScreen.tsx')
    const k = settings.indexOf('<KeepAwakeCard />')
    const r = settings.indexOf('<RemoteAccessCard />')
    expect(k).toBeGreaterThan(-1)
    expect(r).toBeGreaterThan(k)
  })

  it('the card carries its texts, follows remote:serving and disables the switch in a test copy', () => {
    const card = src('remote/RemoteAccessCard.tsx')
    for (const text of ['Lets your other Macs and Windows PCs attach to this Mac through your own ssh', 'Needs Remote Login (System Settings, Sharing) on this Mac.', 'Let my other computers attach to this Mac', "api.on('remote:serving'", 'A test copy serves only when started for it.', 'serving.supported']) expect(card).toContain(text)
  })
})
