import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

const reopenRun = vi.fn(async (_id: string): Promise<void> => undefined)
vi.mock('../src/renderer/src/lib/api', () => ({ api: { schedules: { reopenRun: (id: string) => reopenRun(id) }, archive: { search: vi.fn(async () => []) }, on: () => () => undefined } }))
const done = (id: string, extra: object = {}) => ({ id, status: 'done', origin: 'claunes', title: 'Watch · x', projectPath: '/p', profileId: 'p1', startedAt: '2026-11-18T10:00:00.000Z', endedAt: '2026-11-18T10:01:00.000Z', turns: 1, ...extra })
let summaries: unknown[] = []
vi.mock('../src/renderer/src/overview/OverviewProvider', () => ({ useOverview: () => ({ summaries, spaces: [], profiles: [], accounts: [] }) }))
vi.mock('../src/renderer/src/shell/ShellProvider', () => ({ useShell: () => ({ select: () => undefined }) }))
vi.mock('../src/renderer/src/archive/ArchiveBrowser', () => ({ Detail: () => null }))

import { HistoryRoute } from '../src/renderer/src/spaces/HistoryRoute'
import { reopenAndSelect, ReopenButton } from '../src/renderer/src/schedules/ReopenButton'

describe('Reopen on a closed run (slice 88c, B9.7, P32)', () => {
  it('HistoryRoute of a done run shows Reopen', () => {
    summaries = [done('run1', { scheduleId: 'sch1' })]
    expect(renderToStaticMarkup(createElement(HistoryRoute, { sessionId: 'run1' }))).toContain('>Reopen<')
  })

  it('a done normal session shows no Reopen', () => {
    summaries = [done('plain')]
    expect(renderToStaticMarkup(createElement(HistoryRoute, { sessionId: 'plain' }))).not.toContain('Reopen')
  })

  it('a run that is not closed shows no Reopen', () => {
    summaries = [done('run2', { scheduleId: 'sch1', status: 'idle' })]
    expect(renderToStaticMarkup(createElement(HistoryRoute, { sessionId: 'run2' }))).not.toContain('Reopen')
  })

  it('a click calls reopenRun and then selects the session', async () => {
    const order: string[] = []
    reopenRun.mockImplementationOnce(async () => void order.push('reopen'))
    const select = vi.fn((route: unknown) => void order.push(`select ${JSON.stringify(route)}`))
    await reopenAndSelect('run1', select)
    expect(order).toEqual(['reopen', 'select {"kind":"session","sessionId":"run1"}'])
    expect(reopenRun).toHaveBeenCalledWith('run1')
  })

  it('a refused reopen selects nothing and returns the message', async () => {
    reopenRun.mockRejectedValueOnce(new Error("Error invoking remote method 'schedules:reopenRun': Error: Only a closed scheduled run can be reopened."))
    const select = vi.fn()
    expect(await reopenAndSelect('run1', select)).toBe('Only a closed scheduled run can be reopened.')
    expect(select).not.toHaveBeenCalled()
  })

  it('ReopenButton renders a button', () => {
    expect(renderToStaticMarkup(createElement(ReopenButton, { sessionId: 'run1' }))).toContain('>Reopen<')
  })
})
