import { describe, expect, it } from 'vitest'
import { APPEARANCE_CDP } from '../src/shared/browser'
import { refreshBrowserAppearance, setAppearanceRefresher } from '../src/main/browser/appearance'
import { createBrowserKit, type FakeView } from './fakes/fakeBrowserHost'

// Slice 155, B5: the dark page. Pages on the fake host; what is sent over CDP is read from the view.
type Mode = 'standard' | 'dark'
const APPEARANCE = ['Emulation.setEmulatedMedia', 'Emulation.setAutoDarkModeOverride']
const appearanceSent = (view: { sent: Array<{ method: string; params: Record<string, unknown> }> }) => view.sent.filter((s) => APPEARANCE.includes(s.method))

describe('a page at start (T9, T10)', () => {
  it('T9: a dark session gets the two dark calls, in order, right after the focus emulation', async () => {
    const { viewOf } = createBrowserKit({ modeOf: () => 'dark' })
    const view = await viewOf('s1')
    const at = view.sent.findIndex((s) => s.method === 'Emulation.setFocusEmulationEnabled')
    expect(at).toBeGreaterThan(-1)
    expect(view.sent.slice(at + 1)).toEqual(APPEARANCE_CDP.dark)
    expect(APPEARANCE_CDP.dark).toEqual([
      { method: 'Emulation.setEmulatedMedia', params: { features: [{ name: 'prefers-color-scheme', value: 'dark' }] } },
      { method: 'Emulation.setAutoDarkModeOverride', params: { enabled: true } }
    ])
  })

  it('T10: a standard session, and one without modeOf, send nothing about appearance', async () => {
    for (const over of [{ modeOf: () => 'standard' as Mode }, {}]) {
      const { viewOf } = createBrowserKit(over)
      const view = await viewOf('s1')
      expect(view.sentTo('Emulation.setEmulatedMedia')).toEqual([])
      expect(view.sentTo('Emulation.setAutoDarkModeOverride')).toEqual([])
    }
  })
})

describe('refreshAppearance (T11, T12, T13)', () => {
  it('T11: a change reaches the open page once, in both directions, and never reloads it', async () => {
    const modes: Record<string, Mode> = { s1: 'standard' }
    const { pages, viewOf } = createBrowserKit({ modeOf: (id) => modes[id] ?? 'standard' })
    const view = await viewOf('s1')
    const placements = view.placements.length
    modes['s1'] = 'dark'
    await pages.refreshAppearance()
    expect(appearanceSent(view)).toEqual(APPEARANCE_CDP.dark)
    await pages.refreshAppearance()
    expect(appearanceSent(view)).toEqual(APPEARANCE_CDP.dark)
    modes['s1'] = 'standard'
    await pages.refreshAppearance()
    expect(appearanceSent(view)).toEqual([...APPEARANCE_CDP.dark, ...APPEARANCE_CDP.standard])
    expect(appearanceSent(view).slice(2)).toEqual([
      { method: 'Emulation.setEmulatedMedia', params: { features: [{ name: 'prefers-color-scheme', value: '' }] } },
      { method: 'Emulation.setAutoDarkModeOverride', params: {} }
    ])
    expect(view.reloaded).toBe(0)
    expect(view.stopped).toBe(0)
    expect(view.loads).toEqual(['about:blank'])
    expect(view.placements.length).toBe(placements)
  })

  it('T12: only the page whose mode changed is touched', async () => {
    const modes: Record<string, Mode> = { s1: 'standard', s2: 'standard' }
    const { pages, host } = createBrowserKit({ modeOf: (id) => modes[id] ?? 'standard' })
    await pages.ensure('s1')
    await pages.ensure('s2')
    const [v1, v2] = host.views
    modes['s2'] = 'dark'
    await pages.refreshAppearance()
    expect(appearanceSent(v1!)).toEqual([])
    expect(appearanceSent(v2!)).toEqual(APPEARANCE_CDP.dark)
  })

  it('T13: a failing appearance call does not fail the page; the next refresh tries again, then it is quiet', async () => {
    const kit = createBrowserKit({ modeOf: () => 'dark' })
    const create = kit.host.create.bind(kit.host)
    // the view is made inside ensure, so the scripted failure is put on it as the host hands it over
    kit.host.create = async (...args) => {
      const view = (await create(...args)) as FakeView
      view.answers.set('Emulation.setAutoDarkModeOverride', () => {
        throw new Error('no')
      })
      return view
    }
    await expect(kit.pages.ensure('s1')).resolves.toBeDefined()
    const view = kit.host.views[0]!
    expect(view.sentTo('Runtime.enable')).toHaveLength(1)
    expect(view.sentTo('Emulation.setAutoDarkModeOverride')).toHaveLength(1)
    view.answers.delete('Emulation.setAutoDarkModeOverride')
    await kit.pages.refreshAppearance()
    expect(view.sentTo('Emulation.setEmulatedMedia')).toHaveLength(2)
    expect(view.sentTo('Emulation.setAutoDarkModeOverride')).toHaveLength(2)
    await kit.pages.refreshAppearance()
    expect(view.sentTo('Emulation.setAutoDarkModeOverride')).toHaveLength(2)
  })
})

describe('a half-failed dark start (FIX 2)', () => {
  it('the second dark call fails; a later Standard save sends the clear calls', async () => {
    const modes: Record<string, Mode> = { s1: 'dark' }
    const kit = createBrowserKit({ modeOf: (id) => modes[id] ?? 'standard' })
    const create = kit.host.create.bind(kit.host)
    kit.host.create = async (...args) => {
      const view = (await create(...args)) as FakeView
      view.answers.set('Emulation.setAutoDarkModeOverride', (params: Record<string, unknown>) => {
        if (params['enabled'] === true) throw new Error('no')
        return {}
      })
      return view
    }
    await kit.pages.ensure('s1')
    const view = kit.host.views[0]!
    expect(appearanceSent(view)).toEqual(APPEARANCE_CDP.dark) // the first call went through, the second threw
    modes['s1'] = 'standard'
    await kit.pages.refreshAppearance()
    expect(appearanceSent(view).slice(2)).toEqual(APPEARANCE_CDP.standard)
    await kit.pages.refreshAppearance()
    expect(appearanceSent(view)).toHaveLength(4)
  })
})

describe('refreshBrowserAppearance (T14)', () => {
  it('resolves with no refresher, calls the refresher once per call, and swallows a rejection', async () => {
    setAppearanceRefresher(null)
    await expect(refreshBrowserAppearance()).resolves.toBeUndefined()
    let calls = 0
    setAppearanceRefresher(async () => {
      calls += 1
    })
    await refreshBrowserAppearance()
    await refreshBrowserAppearance()
    expect(calls).toBe(2)
    setAppearanceRefresher(async () => {
      throw new Error('boom')
    })
    await expect(refreshBrowserAppearance()).resolves.toBeUndefined()
    setAppearanceRefresher(() => {
      throw new Error('sync boom')
    })
    await expect(refreshBrowserAppearance()).resolves.toBeUndefined()
    setAppearanceRefresher(null)
  })
})
