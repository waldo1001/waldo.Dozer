import { createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

const select = vi.fn()
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ select, openLogin: vi.fn() }) }))

import { NeedsMe } from '../src/renderer/src/overview/NeedsMe'
import { summary } from './overviewHelpers'
import { profile, schedule } from './schedulesHelpers'

const props = { profiles: [profile()], loginAccounts: [], selectedId: null, onSelect: () => undefined }
const render = (over: Partial<Parameters<typeof NeedsMe>[0]>): string => renderToStaticMarkup(createElement(NeedsMe, { sessions: [], ...props, ...over }))

/** Hook-free walk: NeedsMe only calls the mocked useShell, so it can be called as a function and its tree searched. */
function findAll(node: ReactNode, test: (props: Record<string, unknown>) => boolean, found: Record<string, unknown>[] = []): Record<string, unknown>[] {
  if (Array.isArray(node)) node.forEach((n) => findAll(n, test, found))
  else if (isValidElement(node)) {
    const p = node.props as Record<string, unknown>
    if (test(p)) found.push(p)
    findAll(p['children'] as ReactNode, test, found)
  }
  return found
}

describe('Needs me and scheduled prompts (slice 88c, B9.6)', () => {
  it('a run with a summary reads Scheduled · <summary>', () => {
    const out = render({ sessions: [summary({ id: 'r', scheduleId: 'a', status: 'idle', unread: true, runSummary: 'Edge build moved' })] })
    expect(out).toContain('Scheduled · Edge build moved')
    expect(out).not.toContain('Test-Sched · alpha')
  })

  it('a run without a summary reads Scheduled · <reason>', () => {
    const out = render({ sessions: [summary({ id: 'r', scheduleId: 'a', status: 'waiting', waitingKind: 'permission', needsMeSince: '2026-11-18T10:00:00.000Z' })] })
    expect(out).toContain('Scheduled · needs permission')
  })

  it('a normal session keeps its line', () => {
    expect(render({ sessions: [summary({ unread: true })] })).toContain('Test-Sched · alpha · finished')
  })

  it('a schedule with attention gets a row: ⏰, <name> could not run, the reason; it counts as something that needs me', () => {
    const out = render({ scheduleAlerts: [schedule({ name: 'Test watch', attention: 'Account needs login' })] })
    expect(out).toContain('⏰')
    expect(out).toContain('Test watch could not run')
    expect(out).toContain('Account needs login')
    expect(out).not.toContain('Nothing needs you.')
  })

  it('the attention rows sit below the login rows and above the sessions', () => {
    const out = render({
      loginAccounts: [{ id: 'a1', label: 'Acc One' } as never],
      scheduleAlerts: [schedule({ name: 'Test watch', attention: 'x' })],
      sessions: [summary({ id: 's', title: 'Some session', unread: true })]
    })
    const at = (t: string): number => out.indexOf(t)
    expect(at('Acc One needs login')).toBeLessThan(at('Test watch could not run'))
    expect(at('Test watch could not run')).toBeLessThan(at('Some session'))
  })

  it('a click opens the schedule screen', () => {
    select.mockClear()
    const tree = NeedsMe({ sessions: [], ...props, scheduleAlerts: [schedule({ id: 'sch9', attention: 'x' })] })
    const rows = findAll(tree, (p) => String(p['className'] ?? '').includes('nm-schedule'))
    expect(rows).toHaveLength(1)
    ;(rows[0]!['onClick'] as () => void)()
    expect(select).toHaveBeenCalledWith({ kind: 'schedule', scheduleId: 'sch9' })
  })
})
