import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined } }))

import { NestedRows } from '../src/renderer/src/nested/NestedRows'
import { runningTasksSuffix, statusTitle } from '../src/renderer/src/overview/sessionTree'
import { summary } from './overviewHelpers'

describe('running tasks suffix (slice 98, B4)', () => {
  it('says one task or N tasks, on idle only', () => {
    expect(runningTasksSuffix({ status: 'idle', runningTasks: 1 })).toBe(' · 1 task running')
    expect(runningTasksSuffix({ status: 'idle', runningTasks: 3 })).toBe(' · 3 tasks running')
  })

  it('is empty for a non-idle status, a zero count or no field (P11)', () => {
    expect(runningTasksSuffix({ status: 'working', runningTasks: 2 })).toBe('')
    expect(runningTasksSuffix({ status: 'idle', runningTasks: 0 })).toBe('')
    expect(runningTasksSuffix({ status: 'idle' })).toBe('')
  })

  it('statusTitle appends the suffix to today text (P4)', () => {
    expect(statusTitle({ status: 'idle', unread: true, runningTasks: 2 })).toBe('idle (unread) · 2 tasks running')
    expect(statusTitle({ status: 'idle', unread: false, runningTasks: 1 })).toBe('idle · 1 task running')
    expect(statusTitle({ status: 'working', unread: false, runningTasks: 2 })).toBe('working')
  })
})

describe('the Spaces rows with a running task (slice 98, B4.4)', () => {
  const noop = (): void => undefined
  const render = (runningTasks: number | undefined): string =>
    renderToStaticMarkup(
      createElement(NestedRows, {
        active: [summary({ id: 's1', status: 'idle', unread: false, runningTasks })],
        activeId: null,
        onSelectSession: noop,
        onSelectHistory: noop,
        onContextMenu: noop
      })
    )

  it('shows the green dot and the count tooltip', () => {
    const html = render(1)
    expect(html).toContain('🟢')
    expect(html).toContain('title="idle · 1 task running"')
  })

  it('keeps the white dot and the plain tooltip without tasks', () => {
    const html = render(undefined)
    expect(html).toContain('⚪')
    expect(html).toContain('title="idle"')
  })
})
