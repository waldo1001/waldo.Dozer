import { describe, expect, it, vi } from 'vitest'
import type { AssistantActions } from '../src/main/assistant/actions'
import { assistantHandlersOf, assistantServer } from '../src/main/assistant/server'
import { isGrantableTool } from '../src/main/sessions/toolGrants'
import { ASSISTANT_ACTION_TOOLS, ASSISTANT_MAX_OPEN, ASSISTANT_SERVER, SPACES_MAX } from '../src/shared/assistant'

// Slice 152d (D1, D7): the in-process `claunes-assistant` server.

const ok = (text: string) => ({ text, isError: false })

function fakeActions(): AssistantActions {
  return {
    listSpaces: vi.fn(async () => ok('spaces')),
    listProfiles: vi.fn(async () => ok('profiles')),
    start: vi.fn(async () => ok('started')),
    schedule: vi.fn(async () => ok('scheduled')),
    listSchedules: vi.fn(async () => ok('schedules')),
    update: vi.fn(async () => ok('updated'))
  }
}

describe('the constants', () => {
  it('names the server, its six tools and the limits', () => {
    expect(ASSISTANT_SERVER).toBe('claunes-assistant')
    expect(ASSISTANT_ACTION_TOOLS).toEqual(['list_spaces', 'list_profiles', 'start_session', 'schedule_prompt', 'list_schedules', 'update_schedule'].map((t) => `mcp__claunes-assistant__${t}`))
    expect(ASSISTANT_MAX_OPEN).toBe(5)
    expect(SPACES_MAX).toBe(50)
  })
})

describe('assistantServer', () => {
  it('assistantHandlersOf of a built server has the six handlers', () => {
    const handlers = assistantHandlersOf(assistantServer(fakeActions(), 'asst'))
    expect(handlers && Object.keys(handlers).sort()).toEqual(['listProfiles', 'listSchedules', 'listSpaces', 'schedule', 'start', 'update'])
    expect(assistantHandlersOf({})).toBeUndefined()
    expect(assistantHandlersOf(undefined)).toBeUndefined()
  })

  it('the assistant id is fixed when the server is built: every handler passes it on', async () => {
    const actions = fakeActions()
    const handlers = assistantHandlersOf(assistantServer(actions, 'asst-7'))!
    const signal = new AbortController().signal
    await handlers.start({ space: '/x', title: 't', prompt: 'p' }, signal)
    await handlers.schedule({ space: '/x', name: 'n', prompt: 'p', cron: '0 8 * * *' }, signal)
    await handlers.update({ id: 'i', paused: true }, signal)
    expect(actions.start).toHaveBeenCalledWith('asst-7', { space: '/x', title: 't', prompt: 'p' }, signal)
    expect(actions.schedule).toHaveBeenCalledWith('asst-7', { space: '/x', name: 'n', prompt: 'p', cron: '0 8 * * *' }, signal)
    expect(actions.update).toHaveBeenCalledWith('asst-7', { id: 'i', paused: true }, signal)
    expect(await handlers.listSpaces()).toEqual(ok('spaces'))
    expect(await handlers.listProfiles()).toEqual(ok('profiles'))
    expect(await handlers.listSchedules()).toEqual(ok('schedules'))
  })

  it('is an sdk server with the right name', () => {
    const config = assistantServer(fakeActions(), 'asst') as unknown as { type: string; name: string }
    expect(config).toMatchObject({ type: 'sdk', name: 'claunes-assistant' })
  })
})

describe('isGrantableTool', () => {
  it('refuses every tool of the Assistant server: a card every time', () => {
    expect(isGrantableTool('mcp__claunes-assistant__start_session')).toBe(false)
    for (const name of ASSISTANT_ACTION_TOOLS) expect(isGrantableTool(name), name).toBe(false)
    expect(isGrantableTool('mcp__claunes-links__read_session')).toBe(false)
    expect(isGrantableTool('mcp__other__thing')).toBe(true)
  })
})
