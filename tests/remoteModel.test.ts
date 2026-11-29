import { describe, expect, it } from 'vitest'
import { switchConfirmText, switchMenu, switchNeedsConfirm, switchPickIsNoop, switchRowText, switchVisible } from '../src/renderer/src/remote/remoteModel'
import type { RemoteHostEntry, RemoteStatus } from '../src/shared/remote'

const hosts: RemoteHostEntry[] = [
  { id: 'a', name: 'Mini', target: 'u@mini' },
  { id: 'b', name: 'Studio', target: 'u@studio' }
]
const status = (over: Partial<RemoteStatus> = {}): RemoteStatus => ({ supported: true, state: 'detached', showsHost: false, hostId: null, name: null, error: null, detail: null, localWaiting: 0, ...over })

describe('host switch model (122d, B3.10)', () => {
  it('the row reads per state', () => {
    expect(switchRowText(status())).toBe('This Mac')
    expect(switchRowText(status({ state: 'connecting', hostId: 'a', name: 'Mini' }))).toBe('Connecting to Mini…')
    expect(switchRowText(status({ state: 'attached', showsHost: true, hostId: 'a', name: 'Mini' }))).toBe('On Mini')
    expect(switchRowText(status({ state: 'reconnecting', showsHost: true, hostId: 'a', name: 'Mini' }))).toBe('Reconnecting to Mini…')
  })

  it('failed reads This Mac', () => {
    expect(switchRowText(status({ state: 'failed', error: 'Could not reach Mini.' }))).toBe('This Mac')
  })

  it('the menu has This Mac and one item per host, the shown one checked', () => {
    expect(switchMenu(hosts, status())).toEqual([
      { id: null, label: 'This Mac', checked: true },
      { id: 'a', label: 'Mini', checked: false },
      { id: 'b', label: 'Studio', checked: false }
    ])
    expect(switchMenu(hosts, status({ state: 'attached', showsHost: true, hostId: 'b', name: 'Studio' }))).toEqual([
      { id: null, label: 'This Mac', checked: false },
      { id: 'a', label: 'Mini', checked: false },
      { id: 'b', label: 'Studio', checked: true }
    ])
  })

  it('while connecting the window still shows this Mac, so This Mac stays checked', () => {
    expect(switchMenu(hosts, status({ state: 'connecting', hostId: 'a', name: 'Mini' }))[0]!.checked).toBe(true)
  })

  it('the confirm question names the target', () => {
    expect(switchConfirmText(null)).toBe('Switch to this Mac? The text you are writing is lost.')
    expect(switchConfirmText('Mini')).toBe('Switch to Mini? The text you are writing is lost.')
  })

  it('the switch shows when supported and there is a host or the state is not detached', () => {
    expect(switchVisible([], status())).toBe(false)
    expect(switchVisible(hosts, status())).toBe(true)
    expect(switchVisible([], status({ state: 'failed', error: 'x' }))).toBe(true)
    expect(switchVisible(hosts, status({ supported: false }))).toBe(false)
  })

  it('choosing the checked item does nothing only when attached or detached; in connecting and failed This Mac detaches', () => {
    const thisMac = { id: null, label: 'This Mac', checked: true }
    expect(switchPickIsNoop(status(), thisMac)).toBe(true)
    expect(switchPickIsNoop(status({ state: 'attached', showsHost: true, hostId: 'a', name: 'Mini' }), { id: 'a', label: 'Mini', checked: true })).toBe(true)
    expect(switchPickIsNoop(status({ state: 'connecting', hostId: 'a', name: 'Mini' }), thisMac)).toBe(false)
    expect(switchPickIsNoop(status({ state: 'failed', error: 'Could not reach Mini.' }), thisMac)).toBe(false)
    expect(switchPickIsNoop(status(), { id: 'a', label: 'Mini', checked: false })).toBe(false)
  })

  it('the draft question is asked only when the switch reloads the window', () => {
    const attached = status({ state: 'attached', showsHost: true, hostId: 'a', name: 'Mini' })
    expect(switchNeedsConfirm(status(), 'a', true)).toBe(true)
    expect(switchNeedsConfirm(attached, null, true)).toBe(true)
    expect(switchNeedsConfirm(status({ state: 'connecting', hostId: 'a', name: 'Mini' }), null, true)).toBe(false)
    expect(switchNeedsConfirm(status({ state: 'failed', error: 'x' }), null, true)).toBe(false)
    expect(switchNeedsConfirm(attached, null, false)).toBe(false)
  })
})
