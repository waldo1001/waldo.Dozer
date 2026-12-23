import { describe, expect, it } from 'vitest'
import { SCHEDULE_TOOL_NAMES, scheduleInstruction, scheduleToolSpecs } from '../src/main/schedules/providerTools'
import { answerLinkCall, linkInstruction, linkToolSpecs, type CodexLinks } from '../src/main/sessions/codex/linkTools'
import { copilotPolicy } from '../src/main/sessions/copilot/approvals'

// Slice 213a (B3.1, B3.2, B3.4): the three schedule tools as Codex dynamic tools and Copilot tools.
const names = (specs: Array<{ name: string }>): string[] => specs.map((s) => s.name)

describe('scheduleToolSpecs', () => {
  it('offers only the flagged tools, in a fixed order', () => {
    expect([...SCHEDULE_TOOL_NAMES]).toEqual(['schedule_prompt', 'update_schedule', 'report_run'])
    expect(names(scheduleToolSpecs({ create: true, update: true, report: false }, 'codex'))).toEqual(['schedule_prompt', 'update_schedule'])
    expect(names(scheduleToolSpecs({ create: false, update: false, report: true }, 'codex'))).toEqual(['report_run'])
    expect(scheduleToolSpecs(undefined, 'copilot')).toEqual([])
  })

  it('names the provider modes in schedule_prompt and requires what the Claude tool requires', () => {
    const [create] = scheduleToolSpecs({ create: true, update: false, report: false }, 'codex')
    expect(create!.description).toContain('Mode (workspace, readOnly) and model default to this session')
    expect(create!.inputSchema).toMatchObject({ type: 'object', required: ['name', 'prompt', 'cron'], additionalProperties: false })
    const [copilotCreate] = scheduleToolSpecs({ create: true, update: false, report: false }, 'copilot')
    expect(copilotCreate!.description).toContain('Mode (ask, acceptEdits, autopilot)')
    const [report] = scheduleToolSpecs({ create: false, update: false, report: true }, 'codex')
    expect(report!.inputSchema).toMatchObject({ required: ['news'], additionalProperties: false })
    const [update] = scheduleToolSpecs({ create: false, update: true, report: false }, 'codex')
    expect((update!.inputSchema as { required?: string[] }).required ?? []).toEqual([])
  })

  it('writes the two instruction sentences by flag', () => {
    expect(scheduleInstruction(undefined)).toBe('')
    expect(scheduleInstruction({ create: true, update: true, report: false })).toContain('Use schedule_prompt when the user asks to run a prompt on a schedule')
    expect(scheduleInstruction({ create: false, update: true, report: true })).toContain('This is a scheduled run: call report_run before you finish.')
  })
})

describe('link tools with the schedule flags', () => {
  const links = (schedule: CodexLinks['schedule']): CodexLinks & { calls: string[] } => {
    const calls: string[] = []
    return { nest: true, message: true, ...(schedule ? { schedule } : {}), calls, call: async (tool) => (calls.push(tool), { text: 'ok', isError: false }) }
  }

  it('linkToolSpecs and linkInstruction append the schedule part', () => {
    const flags = { create: true, update: true, report: false }
    expect(names(linkToolSpecs({ nest: true, message: true, schedule: flags }))).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions', 'schedule_prompt', 'update_schedule'])
    expect(linkInstruction({ nest: true, message: true, schedule: flags })).toContain('schedule_prompt')
    expect(linkInstruction({ nest: true, message: true })).not.toContain('schedule_prompt')
  })

  it('answers report_run with no such tool when its flag is not set, and passes it on when it is', async () => {
    const off = links({ create: true, update: true, report: false })
    const refused = await answerLinkCall({ tool: 'report_run', arguments: { news: false } }, off)
    expect(refused).toEqual({ contentItems: [{ type: 'inputText', text: 'Dozer has no tool report_run.' }], success: false })
    expect(off.calls).toEqual([])
    const on = links({ create: false, update: true, report: true })
    const passed = await answerLinkCall({ tool: 'report_run', arguments: { news: false } }, on)
    expect(passed.success).toBe(true)
    expect(on.calls).toEqual(['report_run'])
    expect((await answerLinkCall({ tool: 'schedule_prompt', arguments: {} }, on)).success).toBe(false)
    expect((await answerLinkCall({ tool: 'schedule_prompt', arguments: {} }, links(undefined))).contentItems[0]!.text).toBe('Dozer has no tool schedule_prompt.')
  })
})

describe('Copilot', () => {
  it('allows a custom-tool request for each schedule tool in mode ask, and still refuses an unknown tool', () => {
    for (const toolName of SCHEDULE_TOOL_NAMES) expect(copilotPolicy('ask', { kind: 'custom-tool', toolName }, '/tmp/project')).toBe('allow')
    expect(copilotPolicy('ask', { kind: 'custom-tool', toolName: 'other_tool' }, '/tmp/project')).not.toBe('allow')
  })
})
