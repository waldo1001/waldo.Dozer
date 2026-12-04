import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createDraftStore } from '../src/renderer/src/chat/drafts'

const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('host switch view (122d, B3.10)', () => {
  it('Layout renders HostSwitch after the test-copy banner and before the Sidebar', () => {
    const layout = src('shell/Layout.tsx')
    const banner = layout.indexOf('test-copy-banner')
    const host = layout.indexOf('<HostSwitch />')
    const sidebar = layout.indexOf('<Sidebar')
    expect(banner).toBeGreaterThan(-1)
    expect(host).toBeGreaterThan(banner)
    expect(sidebar).toBeGreaterThan(host)
  })

  it('HostSwitch opens Settings through Manage hosts… and asks first when a draft exists', () => {
    const view = src('remote/HostSwitch.tsx')
    for (const text of ['Manage hosts…', 'draftStore.hasText()', 'Switch', 'Cancel', 'switchConfirmText(', 'switchRowText(', 'switchMenu(', 'switchVisible(']) expect(view).toContain(text)
    expect(view).toContain("kind: 'settings'")
  })

  it('RemoteHostsCard carries its texts and sits after RemoteAccessCard in Settings', () => {
    const card = src('remote/RemoteHostsCard.tsx')
    for (const text of ['Macs that run Claunes with Remote access on. Attaching shows that Mac', 'this {device}&apos;s own sessions keep running.', 'No hosts yet.', '+ Add host', 'Remove', 'ssh target', 'Add', 'Cancel', 'status.supported']) {
      expect(card).toContain(text)
    }
    const settings = src('shell/SettingsScreen.tsx')
    const access = settings.indexOf('<RemoteAccessCard />')
    const hosts = settings.indexOf('<RemoteHostsCard />')
    expect(access).toBeGreaterThan(-1)
    expect(hosts).toBeGreaterThan(access)
  })

  it('HostSwitch routes a pick through switchPickIsNoop and switchNeedsConfirm; the card does not disable Remove', () => {
    const view = src('remote/HostSwitch.tsx')
    expect(view).toContain('switchPickIsNoop(')
    expect(view).toContain('switchNeedsConfirm(')
    const remove = /<button[^\n]*>Remove<\/button>/.exec(src('remote/RemoteHostsCard.tsx'))
    expect(remove).not.toBeNull()
    expect(remove![0]).not.toContain('disabled')
  })

  it('DraftStore.hasText is true for text beyond whitespace and false after take', () => {
    const store = createDraftStore()
    expect(store.hasText()).toBe(false)
    store.setText('s1', '   ')
    expect(store.hasText()).toBe(false)
    store.setText('a', ' x ')
    expect(store.hasText()).toBe(true)
    store.take('a')
    expect(store.hasText()).toBe(false)
  })
})
