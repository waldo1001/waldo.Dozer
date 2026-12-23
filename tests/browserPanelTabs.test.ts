import { describe, expect, it } from 'vitest'
import { panelTabsFor } from '../src/renderer/src/browser/browserModel'

// Slice 112b, B7.1 (T37): which tabs the right panel offers a session.

describe('panelTabsFor (T37)', () => {
  it('a chat on Claude has Overview and Browser; a chat on Codex or Copilot has Overview only', () => {
    expect(panelTabsFor({ chat: true, claude: true, terminal: false, browserEnabled: true })).toEqual(['overview', 'browser'])
    expect(panelTabsFor({ chat: true, claude: false, terminal: false, browserEnabled: true })).toEqual(['overview'])
  })

  it('a chat ignores the profile switch (a chat has no profile)', () => {
    expect(panelTabsFor({ chat: true, claude: true, terminal: false, browserEnabled: false })).toEqual(['overview', 'browser'])
  })

  it('a Claude session with the switch on has all four tabs', () => {
    expect(panelTabsFor({ chat: false, claude: true, terminal: true, browserEnabled: true })).toEqual(['overview', 'files', 'terminal', 'browser'])
  })

  it('the switch off, a Codex session and a Copilot session have the three tabs they had', () => {
    expect(panelTabsFor({ chat: false, claude: true, terminal: true, browserEnabled: false })).toEqual(['overview', 'files', 'terminal'])
    expect(panelTabsFor({ chat: false, claude: false, terminal: true, browserEnabled: true })).toEqual(['overview', 'files', 'terminal'])
  })

  it('a session whose terminal is gone keeps the same tabs (the tab bodies say what is missing)', () => {
    expect(panelTabsFor({ chat: false, claude: true, terminal: false, browserEnabled: true })).toEqual(['overview', 'files', 'terminal', 'browser'])
  })
})

// Slice 209 (B2): the Schedules tab is the last one; a chat never has it.
describe('panelTabsFor with schedules (slice 209)', () => {
  it('appends schedules after browser', () => {
    expect(panelTabsFor({ chat: false, claude: true, terminal: true, browserEnabled: true, schedules: true })).toEqual(['overview', 'files', 'terminal', 'browser', 'schedules'])
    expect(panelTabsFor({ chat: false, claude: false, terminal: true, browserEnabled: true, schedules: true })).toEqual(['overview', 'files', 'terminal', 'schedules'])
  })

  it('a chat never has it', () => {
    expect(panelTabsFor({ chat: true, claude: true, terminal: false, browserEnabled: true, schedules: true })).toEqual(['overview', 'browser'])
  })
})


describe('panelTabsFor with an operator (slice 210b)', () => {
  const base = { chat: false, claude: true, terminal: true, browserEnabled: true, schedules: true }
  it('showFiles false leaves out files and terminal', () => {
    expect(panelTabsFor({ ...base, operator: { showFiles: false } })).toEqual(['overview', 'browser', 'schedules'])
  })
  it('showFiles true keeps all five', () => {
    expect(panelTabsFor({ ...base, operator: { showFiles: true } })).toEqual(['overview', 'files', 'terminal', 'browser', 'schedules'])
  })
  it('without the input nothing changes', () => {
    expect(panelTabsFor(base)).toEqual(['overview', 'files', 'terminal', 'browser', 'schedules'])
  })
})
