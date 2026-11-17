import { describe, expect, it } from 'vitest'
import { copilotSizeLine, dialogTexts, handoverShown } from '../src/renderer/src/handover/model'
import type { Account } from '../src/shared/contracts'
import { summary } from './overviewHelpers'

const account = (provider: Account['provider']): Account => ({ id: 'a1', label: 'Test-A', configDir: '/tmp/claunes-test/accounts/a1', provider, lastAuthState: 'logged_in' }) as Account

describe('copilotSizeLine (84b B6.2)', () => {
  it('words a session with a size', () => {
    expect(copilotSizeLine(2048, false)).toBe(
      'The conversation (2.0 KB on disk) goes to the Copilot account you pick as text with your first message there, in a new session. Copilot cannot move a session between accounts. This session stays as it is and is marked Done.'
    )
  })

  it('words a chat without a size part', () => {
    expect(copilotSizeLine(null, true)).toBe(
      'The chat goes to the Copilot account you pick as text with your first message there, in a new chat. Copilot cannot move a chat between accounts. This chat stays as it is and is marked Done.'
    )
    expect(copilotSizeLine(2048, true)).toContain('The chat (2.0 KB on disk) goes to')
  })
})

describe('dialogTexts (84b B6.2)', () => {
  it('gives the Copilot texts', () => {
    expect(dialogTexts(true, false)).toEqual({
      archiveLine: 'The account no longer has this conversation; the archive copy is used.',
      warning:
        'Your first message there carries the earlier conversation: up to 120,000 characters, the newest part when it is longer, tool results shortened. It costs more than a normal message.',
      noTargets: 'No other Copilot account is logged in. Log in to another Copilot account first.',
      busy: 'Starting…'
    })
  })

  it('keeps today\'s texts without Copilot', () => {
    const today = {
      archiveLine: 'The account no longer has the transcript; the archive copy is used.',
      warning:
        'The first message on the other account re-reads the whole conversation without the prompt cache. That uses more of its usage than a normal turn; for a long session, much more.',
      noTargets: 'No other account is logged in. Log in to another account first.',
      busy: 'Copying…'
    }
    expect(dialogTexts(false, false)).toEqual(today)
    expect(dialogTexts(false, true)).toEqual(today)
  })
})

describe('handoverShown (84b B6.1)', () => {
  it('shows the button for Claunes sessions of Claude and Copilot, not Codex, not external ones', () => {
    expect(handoverShown(summary({ origin: 'claunes' }), account('copilot'))).toBe(true)
    expect(handoverShown(summary({ origin: 'claunes' }), account('claude'))).toBe(true)
    expect(handoverShown(summary({ origin: 'claunes' }), undefined)).toBe(true)
    expect(handoverShown(summary({ origin: 'claunes' }), account('codex'))).toBe(false)
    expect(handoverShown(summary({ origin: 'external' }), account('claude'))).toBe(false)
    expect(handoverShown(summary({ origin: 'external' }), account('copilot'))).toBe(false)
  })
})
