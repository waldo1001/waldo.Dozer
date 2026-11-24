import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = (path: string): string => readFileSync(join(__dirname, '../src/renderer/src', path), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('Profiles and Accounts under Settings (slice 103a, source)', () => {
  it('the sidebar has no Profiles or Accounts section and no profileActions', () => {
    const sidebar = src('shell/Sidebar.tsx')
    expect(sidebar).not.toContain('aria-label="Profiles"')
    expect(sidebar).not.toContain('aria-label="Accounts"')
    expect(sidebar).not.toContain('profileActions')
  })

  it('Settings renders ProfilesCard, AccountsCard, then ThemeCard', () => {
    const settings = src('shell/SettingsScreen.tsx')
    const p = settings.indexOf('<ProfilesCard />')
    const a = settings.indexOf('<AccountsCard />')
    const t = settings.indexOf('<ThemeCard />')
    expect(p).toBeGreaterThan(-1)
    expect(a).toBeGreaterThan(p)
    expect(t).toBeGreaterThan(a)
  })

  it('the cards carry their buttons and empty notes, and no filter or unfold', () => {
    const cards = src('shell/SettingsAccountsCards.tsx')
    for (const text of ['+ New profile', '+ Add account', 'No profiles yet.', 'No accounts yet.']) expect(cards).toContain(text)
    expect(cards).not.toContain('filterSessions')
    expect(cards).not.toContain('expandSection')
  })

  it('the profile and account screens have a back link to Settings', () => {
    for (const file of ['profiles/ProfileScreen.tsx', 'accounts/AccountScreen.tsx']) {
      const text = src(file)
      expect(text).toContain('className="screen-back"')
      expect(text).toContain('‹ Settings')
    }
  })

  it('the Settings row carries the pill and the wider highlight', () => {
    const sidebar = src('shell/Sidebar.tsx')
    expect(sidebar).toContain('attentionLabel(')
    expect(sidebar).toContain('settingsSelected(state.route.kind)')
  })

  it('103b: no file under src/renderer/src mentions the removed session filter', () => {
    const root = join(__dirname, '../src/renderer/src')
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]))
    const hits = walk(root)
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => /sessionFilter|filterSessions|expandSection/.test(readFileSync(f, 'utf8')))
    expect(hits).toEqual([])
  })
})
