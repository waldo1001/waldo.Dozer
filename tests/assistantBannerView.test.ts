import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HelpStatus } from '../src/shared/contracts'

// Slice 152e (E9, P22, P33): the quiet banner after an update.

const help = vi.hoisted(() => ({ status: vi.fn(), dismissBanner: vi.fn() }))
vi.mock('../src/renderer/src/lib/api', () => ({ api: { help, on: () => () => undefined } }))

import { WhatsNewBannerView, bannerActions } from '../src/renderer/src/assistant/WhatsNewBannerView'
import { bannerQuestion } from '../src/renderer/src/assistant/model'

const status = (over: Partial<HelpStatus> = {}): HelpStatus => ({ current: '1.3.0', previous: '1.2.0', banner: true, ...over })
const noop = (): void => undefined
const props = (s: HelpStatus | null, showsHost = false, over = {}): Parameters<typeof WhatsNewBannerView>[0] => ({ status: s, showsHost, onSee: noop, onDismiss: noop, ...over })
const html = (s: HelpStatus | null, showsHost = false): string => renderToStaticMarkup(createElement(WhatsNewBannerView, props(s, showsHost)))

function find(node: ReactNode, match: (element: ReactElement) => boolean, found: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(node)) node.forEach((child) => find(child, match, found))
  else if (isValidElement(node)) {
    if (match(node)) found.push(node)
    find((node.props as { children?: ReactNode }).children, match, found)
  }
  return found
}

beforeEach(() => vi.clearAllMocks())

describe('WhatsNewBannerView (E9)', () => {
  it('banner true renders the line, the link button and Dismiss, with role status', () => {
    const out = html(status())
    expect(out).toContain('role="status"')
    expect(out).toContain('whats-new-banner')
    expect(out).toContain('Claunes was updated to 1.3.0.')
    expect(out).toContain('See what is new')
    expect(out).toContain('Dismiss')
  })
  it('banner false renders nothing', () => {
    expect(html(status({ banner: false }))).toBe('')
  })
  it('no answer yet renders nothing', () => {
    expect(html(null)).toBe('')
  })
  it('showsHost renders nothing', () => {
    expect(html(status(), true)).toBe('')
  })
  it('an empty current (versions.json missing or corrupt) renders nothing, never "updated to ."', () => {
    expect(html(status({ current: '' }))).toBe('')
  })
})

describe('bannerActions (E9, P22, P33)', () => {
  const rig = (over: { open?: () => Promise<void>; dismiss?: () => Promise<void> } = {}) => {
    const order: string[] = []
    const openAssistant = vi.fn(async (q?: string) => {
      order.push(`open:${q}`)
      await over.open?.()
    })
    const dismissBanner = vi.fn(async () => {
      order.push('dismiss')
      await over.dismiss?.()
    })
    const hide = vi.fn()
    const log = vi.fn()
    return { order, openAssistant, dismissBanner, hide, log, actions: bannerActions({ previous: '1.2.0', openAssistant, dismissBanner, hide, log }) }
  }

  it('See what is new opens the Assistant with the question, then dismisses, then hides', async () => {
    const r = rig()
    await r.actions.see()
    expect(r.order).toEqual(['open:What is new since 1.2.0?', 'dismiss'])
    expect(r.hide).toHaveBeenCalledTimes(1)
  })
  it('Dismiss calls dismissBanner only', async () => {
    const r = rig()
    await r.actions.dismiss()
    expect(r.openAssistant).not.toHaveBeenCalled()
    expect(r.dismissBanner).toHaveBeenCalledTimes(1)
    expect(r.hide).toHaveBeenCalledTimes(1)
  })
  it('a failing call hides the banner for this run and logs to the console', async () => {
    const r = rig({ dismiss: async () => { throw new Error('boom') } })
    await r.actions.see()
    expect(r.hide).toHaveBeenCalledTimes(1)
    expect(r.log).toHaveBeenCalledTimes(1)
  })
  it('the question names the previous version; none known asks plainly', () => {
    expect(bannerQuestion('1.2.0')).toBe('What is new since 1.2.0?')
    expect(bannerQuestion(null)).toBe('What is new?')
  })
  it('the buttons of the view call onSee and onDismiss', () => {
    const onSee = vi.fn()
    const onDismiss = vi.fn()
    const tree = WhatsNewBannerView(props(status(), false, { onSee, onDismiss }))
    const button = (label: string): ReactElement => find(tree, (el) => el.type === 'button' && (el.props as { children?: ReactNode }).children === label)[0]!
    ;(button('See what is new').props as { onClick: () => void }).onClick()
    ;(button('Dismiss').props as { onClick: () => void }).onClick()
    expect(onSee).toHaveBeenCalledTimes(1)
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })
})
