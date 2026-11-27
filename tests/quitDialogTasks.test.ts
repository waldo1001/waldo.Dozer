import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../src/renderer/src/lib/api', () => ({ api: { on: () => () => undefined, sessions: { cancelQuit: vi.fn(), confirmQuit: vi.fn() } } }))

import { QuitDialogView } from '../src/renderer/src/overview/QuitDialog'
import { summary } from './overviewHelpers'

const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1

describe('Quit dialog with running tasks (slice 98, B6)', () => {
  const html = renderToStaticMarkup(
    createElement(QuitDialogView, {
      sessions: [summary({ id: 'a', status: 'idle', title: 'Alpha', runningTasks: 2 }), summary({ id: 'b', status: 'working', title: 'Beta' })],
      quitting: false,
      onCancel: () => undefined,
      onConfirm: () => undefined
    })
  )

  it('has the new paragraph exactly', () => {
    expect(html).toContain('Quitting interrupts these sessions and stops their running tasks. They resume when you send a message.')
    expect(html).not.toContain('stay in your list as interrupted')
  })

  it('suffixes the idle row only', () => {
    expect(count(html, ' · 2 tasks running')).toBe(1)
    expect(count(html, 'tasks running')).toBe(1)
  })
})
