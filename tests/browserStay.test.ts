import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { BROWSER_TOOL_LIST } from '../src/main/browser/toolset/index'
import { LEFT_LINE, STAY_TEXT } from '../src/main/browser/toolset/load'
import { STAY_NOTE } from '../src/main/browser/pages'
import { SIGN_IN_SCRIPT } from '../src/main/browser/readPage'
import { waitScript } from '../src/main/browser/wait'
import { createBrowserKit, type FakeView } from './fakes/fakeBrowserHost'
import type { Page } from '../src/main/browser/pages'
import { setup } from './fakes/browserToolKit'

// Slice 148: a page that asks to stay (beforeunload) is told to the model, and waldo's toolbar asks Leave or Stay.

afterEach(() => vi.useRealTimers())

const SENTENCE = ' leave: true leaves a page that asks to stay (what is not saved on it is lost).'
const flush = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

describe('the model leaves a page that asks to stay (S1 to S5)', () => {
  it('S1: navigate on a page that stays is an error with STAY_TEXT, loads nothing, never reads the sign-in and does not wait for the timer', async () => {
    vi.useFakeTimers()
    const { view, tools } = await setup()
    view.staysOn = true
    const before = view.url()
    const result = await tools.navigate({ url: 'https://b.example/' })
    expect(result).toEqual({ text: STAY_TEXT, isError: true })
    expect(STAY_TEXT).toBe('The page asks to stay: something on it is open or not saved. Close it first, or call this tool again with leave: true. Nothing was loaded.')
    expect(view.url()).toBe(before)
    expect(view.sent.some((s) => s.method === 'Runtime.evaluate' && s.params['expression'] === SIGN_IN_SCRIPT)).toBe(false)
  })

  it('S2: leave: true leaves, says so, and is no error; the next navigate without leave on a page that does not ask has no such line', async () => {
    const { view, tools } = await setup()
    view.staysOn = true
    view.outcome = { kind: 'loaded', title: 'Example' }
    const result = await tools.navigate({ url: 'https://b.example/', leave: true })
    expect(result).toEqual({ text: `Opened https://b.example/\nTitle: Example\n${LEFT_LINE}` })
    expect(LEFT_LINE).toBe('The page asked to stay and was left.')
    expect(view.url()).toBe('https://b.example/')
    view.staysOn = false
    const next = await tools.navigate({ url: 'https://c.example/' })
    expect(next).toEqual({ text: 'Opened https://c.example/\nTitle: Example' })
    expect(next.text).not.toContain(LEFT_LINE)
  })

  it('S3: leave: "yes" and leave: 1 count as no leave', async () => {
    const { view, tools } = await setup()
    view.staysOn = true
    expect(await tools.navigate({ url: 'https://b.example/', leave: 'yes' })).toEqual({ text: STAY_TEXT, isError: true })
    expect(await tools.navigate({ url: 'https://b.example/', leave: 1 })).toEqual({ text: STAY_TEXT, isError: true })
    expect(view.url()).toBe('about:blank')
  })

  it('S4: go_back, go_forward and reload stay with STAY_TEXT and leave with leave: true', async () => {
    const { view, tools } = await setup()
    view.staysOn = true
    view.back = true
    view.forward = true
    view.currentUrl = 'https://a.example/'
    view.outcome = { kind: 'loaded', title: 'A' }
    for (const name of ['go_back', 'go_forward', 'reload'] as const) {
      expect(await tools[name]({}), name).toEqual({ text: STAY_TEXT, isError: true })
      expect(await tools[name]({ leave: true }), name).toEqual({ text: `Opened https://a.example/\nTitle: A\n${LEFT_LINE}` })
    }
    expect([view.wentBack, view.wentForward, view.reloaded]).toEqual([1, 1, 1])
  })

  it('S5: navigate with waitFor on a page that stays sends no wait', async () => {
    const { view, tools } = await setup()
    view.staysOn = true
    expect(await tools.navigate({ url: 'https://b.example/', waitFor: 'x' })).toEqual({ text: STAY_TEXT, isError: true })
    expect(view.sent.some((s) => s.params['expression'] === waitScript('x'))).toBe(false)
  })
})

describe('a page asks while the model acts or nothing runs (S6, S7)', () => {
  it('S6: a click that makes the page ask stays, and the result ends with the note, once', async () => {
    const { view, tools } = await setup()
    const answers: boolean[] = []
    view.answers.set('Input.dispatchMouseEvent', (params: Record<string, unknown>) => {
      if (params['type'] === 'mousePressed') answers.push(view.askStay(), view.askStay())
      return {}
    })
    const result = await tools.click({ x: 10, y: 10 })
    expect(answers).toEqual([false, false])
    expect(result.text.endsWith(`\n\nNote: ${STAY_NOTE}`)).toBe(true)
    expect(result.text.split(STAY_NOTE)).toHaveLength(2)
    expect(STAY_NOTE).toBe('The page asked to stay, so it was not left. Use navigate with leave: true to leave it.')
  })

  it('S7: a parked page that asks while no tool runs stays and the next result carries the note; a shown page gets no note and no dialog', async () => {
    const confirmLeave = vi.fn(async () => true)
    const { view, tools } = await setup()
    expect(view.askStay()).toBe(false)
    const result = await tools.read_page({})
    expect(result.text.endsWith(`\n\nNote: ${STAY_NOTE}`)).toBe(true)
    const kit = createBrowserKit({ confirmLeave })
    const shownView = await kit.viewOf('s1')
    expect(kit.pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })).toBe('shown')
    expect(shownView.askStay()).toBe(false)
    expect((await kit.pages.ensure('s1')).notes).toEqual([])
    expect(confirmLeave).not.toHaveBeenCalled()
  })
})

describe('waldo toolbar (S8 to S12)', () => {
  async function toolbar(confirmLeave?: (sessionId: string, window: 'main' | 'own') => Promise<boolean>, place: 'panel' | 'window' | 'parked' = 'panel'): Promise<{ pages: ReturnType<typeof createBrowserKit>['pages']; view: FakeView; page: Page }> {
    const kit = createBrowserKit(confirmLeave ? { confirmLeave } : {})
    const view = await kit.viewOf('s1')
    const page = await kit.pages.ensure('s1')
    if (place === 'panel') kit.pages.setBounds('s1', 'panel', { x: 0, y: 0, width: 640, height: 500 })
    if (place === 'window') await kit.pages.popOut('s1')
    view.staysOn = true
    return { pages: kit.pages, view, page }
  }

  it('S8: Leave repeats the load and leaves; the flags are cleared after the loaded event', async () => {
    const confirmLeave = vi.fn(async () => true)
    const { pages, view, page } = await toolbar(confirmLeave)
    pages.userLoad(page, () => void view.load('https://b.example/'))
    await flush()
    expect(confirmLeave).toHaveBeenCalledTimes(1)
    expect(confirmLeave).toHaveBeenCalledWith('s1', 'main')
    expect(view.url()).toBe('https://b.example/')
    expect(page.leaveOnce).toBe(false)
    expect(page.userRetry).toBeNull()
    expect(page.asking).toBe(false)
  })

  const answers: Array<[string, ((sessionId: string, window: 'main' | 'own') => Promise<boolean>) | undefined]> = [
    ['Stay', async () => false],
    ['a rejection', async () => Promise.reject(new Error('no dialog'))],
    ['no dialog at all', undefined]
  ]
  it.each(answers)('S9: %s keeps the page; start ran once', async (_name, confirmLeave) => {
    const { pages, view, page } = await toolbar(confirmLeave)
    const start = vi.fn(() => void view.load('https://b.example/'))
    const before = view.url()
    pages.userLoad(page, start)
    await flush()
    expect(start).toHaveBeenCalledTimes(1)
    expect(view.url()).toBe(before)
    expect(page.asking).toBe(false)
  })

  it('S10: while the dialog is open a second userLoad does nothing', async () => {
    let answer: (leave: boolean) => void = () => {}
    const confirmLeave = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)))
    const { pages, view, page } = await toolbar(confirmLeave)
    const first = vi.fn(() => void view.load('https://b.example/'))
    const second = vi.fn(() => void view.load('https://c.example/'))
    pages.userLoad(page, first)
    await flush()
    expect(page.asking).toBe(true)
    pages.userLoad(page, second)
    await flush()
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).not.toHaveBeenCalled()
    expect(confirmLeave).toHaveBeenCalledTimes(1)
    answer(false)
    await flush()
    expect(page.asking).toBe(false)
  })

  it('S14: an instant Leave waits for the aborted load to end, so its own failed and loaded events cannot cancel the repeat', async () => {
    const confirmLeave = vi.fn(async () => true)
    const { pages, view, page } = await toolbar(confirmLeave)
    const start = vi.fn(() => void view.load('https://b.example/'))
    pages.userLoad(page, start)
    view.isLoading = true // the real view is still loading when the event fires
    await flush()
    expect(start).toHaveBeenCalledTimes(1)
    expect(page.asking).toBe(true)
    view.isLoading = false
    view.fire('failed', -3, 'ERR_ABORTED', 'https://b.example/')
    view.fire('loaded')
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(start).toHaveBeenCalledTimes(2)
    expect(view.url()).toBe('https://b.example/')
    expect(page.asking).toBe(false)
  })

  it('S11: a page in its own window asks the dialog of that window', async () => {
    const confirmLeave = vi.fn(async () => false)
    const { pages, view, page } = await toolbar(confirmLeave, 'window')
    pages.userLoad(page, () => void view.load('https://b.example/'))
    await flush()
    expect(confirmLeave).toHaveBeenCalledWith('s1', 'own')
  })

  it('S12: a page that does not ask loads at once, shows no dialog and keeps no retry', async () => {
    const confirmLeave = vi.fn(async () => true)
    const { pages, view, page } = await toolbar(confirmLeave)
    view.staysOn = false
    const start = vi.fn(() => void view.load('https://b.example/'))
    pages.userLoad(page, start)
    await flush()
    expect(start).toHaveBeenCalledTimes(1)
    expect(confirmLeave).not.toHaveBeenCalled()
    expect(view.url()).toBe('https://b.example/')
    expect(page.userRetry).toBeNull()
  })
})

describe('the tool descriptions (S13)', () => {
  it.each(['navigate', 'go_back', 'go_forward', 'reload'])('S13: %s ends with the sentence and has an optional boolean leave', (name) => {
    const tool = BROWSER_TOOL_LIST.find((t) => t.name === name)!
    expect(tool.description.endsWith(SENTENCE)).toBe(true)
    const schema = z.object(tool.schema)
    expect(Object.keys(tool.schema)).toContain('leave')
    expect(schema.safeParse({ ...(name === 'navigate' ? { url: 'x' } : {}) }).success).toBe(true)
    expect(schema.safeParse({ ...(name === 'navigate' ? { url: 'x' } : {}), leave: true }).success).toBe(true)
    expect(schema.safeParse({ ...(name === 'navigate' ? { url: 'x' } : {}), leave: 'yes' }).success).toBe(false)
  })
})
