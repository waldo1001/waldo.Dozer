import { describe, expect, it } from 'vitest'
import type { Account } from '../src/shared/contracts'
import { accountColor, accountIndex, stateColors } from '../src/renderer/src/brain/lenses/colors'
import { contrast, mix } from '../src/shared/themeContrast'
import { PALETTES, paletteVars, type Palette } from '../src/shared/themes'

// Slice 176 B1, B2: the agent colours of every theme and the helpers that read them.
const HEX = /^#[0-9a-f]{6}$/i
const entries = Object.entries(PALETTES) as [string, Palette][]
const highContrast = (name: string): boolean => name === 'highContrastLight' || name === 'highContrastDark'
const acc = (id: string, createdAt: string): Account => ({ id, label: `Test-${id}`, configDir: `/scratch/${id}`, lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null, createdAt, deletedAt: null })

describe('agent colours of every palette (B1)', () => {
  it.each(entries)('%s: eight #rrggbb accounts, three runtimes, needs colours', (_name, p) => {
    expect(p.agents.accounts).toHaveLength(8)
    for (const c of [...p.agents.accounts, p.agents.needs, p.agents.needsFill, p.agents.needsInk, ...Object.values(p.agents.rt)]) expect(c).toMatch(HEX)
  })
  it.each(entries)('%s: the contrast floors on bg and surface', (name, p) => {
    const hc = highContrast(name)
    const { needs, needsFill, needsInk, accounts, rt } = p.agents
    for (const [label, ground] of [['bg', p.bg], ['surface', p.surface]] as const) {
      expect(contrast(needs, ground), `needs on ${label}`).toBeGreaterThanOrEqual(hc ? 7 : 4.5)
      for (const [i, c] of accounts.entries()) expect(contrast(c, ground), `account ${i + 1} on ${label}`).toBeGreaterThanOrEqual(hc ? 4.5 : 3)
      for (const [k, c] of Object.entries(rt)) expect(contrast(c, ground), `${k} on ${label}`).toBeGreaterThanOrEqual(3)
    }
    expect(contrast(needsInk, needsFill), 'needsInk on needsFill').toBeGreaterThanOrEqual(hc ? 7 : 4.5)
  })
  it('the runtime colours follow the scheme', () => {
    expect(PALETTES.light.agents.rt).toEqual({ claude: '#C9542C', codex: '#0A8C72', copilot: '#7050D6' })
    expect(PALETTES.dark.agents.rt).toEqual({ claude: '#EE8862', codex: '#34C9A6', copilot: '#AC8EFF' })
    expect(PALETTES.nord.agents.rt).toEqual(PALETTES.dark.agents.rt)
    expect(PALETTES.claudeLight.agents.rt).toEqual(PALETTES.light.agents.rt)
  })
  it('the needs defaults and the tabled overrides', () => {
    expect(PALETTES.dark.agents).toMatchObject({ needs: PALETTES.dark.warn, needsFill: PALETTES.dark.warn, needsInk: PALETTES.dark.bg })
    expect(PALETTES.light.agents).toMatchObject({ needs: PALETTES.light.warn, needsFill: '#ffb62e', needsInk: '#2b1a00' })
    expect(PALETTES.solarizedLight.agents).toMatchObject({ needs: '#a8480a', needsFill: '#f0a040', needsInk: '#1f1200' })
    expect(PALETTES.eighties.agents).toMatchObject({ needs: '#fff2d6', needsFill: '#fff2d6', needsInk: '#0d0800' })
    expect(PALETTES.matrix.agents.accounts).toEqual(['#3dff7a', '#b4ffcc', '#1fb855', '#7dffb0', '#3dff7a', '#b4ffcc', '#1fb855', '#7dffb0'])
  })
  it('paletteVars has the 14 new keys, filled from the palette', () => {
    const vars = paletteVars(PALETTES.nord)
    const keys = ['--st-needs', '--st-needs-fill', '--st-needs-ink', ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `--acct-${n}`), '--rt-claude', '--rt-codex', '--rt-copilot']
    expect(keys).toHaveLength(14)
    for (const k of keys) expect(vars[k], k).toMatch(HEX)
    expect(vars['--acct-2']).toBe('#c3a3bd')
    expect(vars['--st-needs']).toBe(PALETTES.nord.warn)
    expect(vars['--rt-codex']).toBe(PALETTES.nord.agents.rt.codex)
  })
})

describe('colours of the lenses (B2)', () => {
  it('stateColors(light): waiting is the needs fill, limit is muted, the greys are mixes on bg', () => {
    const c = stateColors(PALETTES.light)
    expect(c.waiting).toBe('#ffb62e')
    expect(c.limit).toBe(PALETTES.light.muted)
    expect(c.working).toBe(PALETTES.light.ok)
    expect(c.error).toBe(PALETTES.light.failed)
    expect(c.idle).toBe(mix(PALETTES.light.muted, 0.35, PALETTES.light.bg))
    expect(c.done).toBe(mix(PALETTES.light.muted, 0.6, PALETTES.light.bg))
    expect(c.interrupted).toBe(mix(PALETTES.light.muted, 0.7, PALETTES.light.bg))
    expect(c.unknown).toBe(PALETTES.light.muted)
    for (const v of Object.values(c)) expect(v).toMatch(HEX)
  })
  it('accountColor picks the theme slot of the account', () => {
    const index = accountIndex([acc('a1', '2026-01-01T00:00:00.000Z'), acc('a2', '2026-02-01T00:00:00.000Z')])
    expect(accountColor('a2', index, PALETTES.nord)).toBe('#c3a3bd')
    expect(accountColor('a1', index, PALETTES.nord)).toBe('#88c0d0')
    expect(accountColor('unknown', index, PALETTES.nord)).toBe('#88c0d0')
  })
})
