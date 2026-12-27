import { describe, expect, it } from 'vitest'
import { argvExposure } from '../src/main/setups/argv'
import { renderRead, type LinkSubject } from '../src/main/sessionLinks/view'
import { createTranslateContext, translate } from '../src/main/sessions/translate'
import type { ChatEvent } from '../src/shared/contracts'
import { assistantText, promptSuggestion, resultSuccess } from './fakes/fakeSdk'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'
import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** Slice 150a: prompt suggestions, main process (decisions 1655-1667). */

const on = { promptSuggestions: () => true }
type Extra = NonNullable<Parameters<typeof createHarness>[2]>

async function started(extra: Extra = on, message = 'hello') {
  const h = createHarness(undefined, undefined, extra)
  const s = await h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: message })
  return { ...h, id: s.id, run: h.runs[h.runs.length - 1]! }
}

const suggestions = (events: readonly ChatEvent[]) => events.filter((e): e is Extract<ChatEvent, { type: 'prompt_suggestion' }> => e.type === 'prompt_suggestion')

describe('translate (S1, S2)', () => {
  it('S1 a prompt_suggestion message becomes a trimmed event', () => {
    const out = translate(promptSuggestion('s', ' Run it ', 'u1'), createTranslateContext(), () => new Date('2026-12-04T10:00:00Z'))
    expect(out).toEqual([{ type: 'prompt_suggestion', id: 'u1', text: 'Run it', at: '2026-12-04T10:00:00.000Z' }])
  })

  it('S2 an empty or an over-long suggestion is dropped', () => {
    expect(translate(promptSuggestion('s', '', 'u1'))).toEqual([])
    expect(translate(promptSuggestion('s', 'x'.repeat(501), 'u2'))).toEqual([])
  })
})

describe('the option (S3-S9)', () => {
  it('S3 on: a project session asks for suggestions', async () => {
    const { run } = await started()
    expect(run.options.promptSuggestions).toBe(true)
  })

  it('S4 off by default: no dep, no key', async () => {
    const { run } = await started({})
    expect('promptSuggestions' in run.options).toBe(false)
  })

  it('S5 the dep says off: no key', async () => {
    const { run } = await started({ promptSuggestions: () => false })
    expect('promptSuggestions' in run.options).toBe(false)
  })

  it('S6 a scheduled run asks too (slice 246)', async () => {
    const h = createHarness(undefined, undefined, on)
    h.repository.upsert(summary({ id: 'run1', accountId: 'a1', status: 'idle', scheduleId: 'sch1' }))
    await h.manager.send('run1', 'check it')
    await flush()
    expect(h.runs).toHaveLength(1)
    expect(h.runs[0]!.options.promptSuggestions).toBe(true)
  })

  it('S7 a plain chat asks', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-sugg-chat-')))
    const chat = join(home, 'chat-cwd')
    mkdirSync(chat)
    const h = createHarness([makeProfile()], [makeAccount()], { ...on, chatFolder: () => chat })
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    expect(h.runs).toHaveLength(1)
    expect(h.runs[0]!.options.promptSuggestions).toBe(true)
  })

  it('S8 a resumed session asks', async () => {
    const h = createHarness([makeProfile({ id: 'p1', accountId: 'a1' })], undefined, { ...on, loadHistory: async () => ({ kind: 'missing' }) })
    h.repository.upsert(summary({ id: 'old', accountId: 'a1', status: 'idle' }))
    await h.manager.send('old', 'carry on')
    await flush()
    expect(h.runs[0]!.options.resume).toBe('old')
    expect(h.runs[0]!.options.promptSuggestions).toBe(true)
  })

  it('S9 not on the command line', async () => {
    const { run } = await started()
    const args = argvExposure(run.options)
    expect(args.some((a) => a.includes('uggestion'))).toBe(false)
  })
})

describe('arriving suggestions (S10-S14)', () => {
  it('S10 a suggestion after the result lands in the log and is emitted; the session stays idle', async () => {
    const h = await started()
    h.run.emit(assistantText(h.id, 'Done', 'm1'))
    h.run.emit(resultSuccess(h.id))
    await flush()
    h.run.emit(promptSuggestion(h.id, 'Run the tests', 'u1'))
    await flush()
    const log = h.manager.events(h.id)
    expect(log.at(-1)).toMatchObject({ type: 'prompt_suggestion', id: 'u1', text: 'Run the tests' })
    expect(suggestions(h.events(h.id))).toHaveLength(1)
    expect(h.manager.list().find((x) => x.id === h.id)!.status).toBe('idle')
  })

  it('S11 only the latest one stays in the log', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    h.run.emit(promptSuggestion(h.id, 'Run the tests', 'u1'))
    await flush()
    await h.manager.send(h.id, 'second')
    await flush()
    h.run.emit(resultSuccess(h.id))
    await flush()
    h.run.emit(promptSuggestion(h.id, 'Commit it', 'u2'))
    await flush()
    const kept = suggestions(h.manager.events(h.id))
    expect(kept).toHaveLength(1)
    expect(kept[0]!.id).toBe('u2')
  })

  it('S16 rule 9 alone: u1 then u2 while idle, no message between (a follow-up turn), leaves only u2', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    h.run.emit(promptSuggestion(h.id, 'Run the tests', 'u1'))
    await flush()
    h.run.emit(promptSuggestion(h.id, 'Commit it', 'u2'))
    await flush()
    expect(h.manager.list().find((x) => x.id === h.id)!.status).toBe('idle')
    const kept = suggestions(h.manager.events(h.id))
    expect(kept).toHaveLength(1)
    expect(kept[0]!.id).toBe('u2')
  })

  it('S12 switched off meanwhile: an arriving suggestion is discarded', async () => {
    let enabled = true
    const h = await started({ promptSuggestions: () => enabled })
    h.run.emit(resultSuccess(h.id))
    await flush()
    enabled = false
    h.run.emit(promptSuggestion(h.id, 'Run the tests', 'u1'))
    await flush()
    expect(suggestions(h.manager.events(h.id))).toHaveLength(0)
    expect(suggestions(h.events(h.id))).toHaveLength(0)
  })

  it('S13 late: a suggestion of a turn that is over, while the next one runs, is discarded', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    await h.manager.send(h.id, 'next')
    await flush()
    expect(h.manager.list().find((x) => x.id === h.id)!.status).toBe('working')
    h.run.emit(promptSuggestion(h.id, 'Run the tests', 'u1'))
    await flush()
    expect(suggestions(h.manager.events(h.id))).toHaveLength(0)
  })

  it('S15 the next message drops the old suggestion from the log (decision 1658: gone when the next turn starts)', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    h.run.emit(promptSuggestion(h.id, 'Run the tests', 'u1'))
    await flush()
    expect(suggestions(h.manager.events(h.id))).toHaveLength(1)
    await h.manager.send(h.id, 'next')
    await flush()
    expect(suggestions(h.manager.events(h.id))).toHaveLength(0)
  })

  it('S14 another session never reads it', async () => {
    const h = await started()
    h.run.emit(resultSuccess(h.id))
    await flush()
    h.run.emit(promptSuggestion(h.id, 'Run the tests', 'u1'))
    await flush()
    const subject: LinkSubject = { summary: summary({ id: h.id, title: 'T', accountId: 'a1' }), accountLabel: 'Test-Account', pending: [], runningSubagents: 0, continuedAs: null }
    const out = renderRead(subject, h.manager.events(h.id), {})
    expect('text' in out ? out.text : out.error).not.toContain('Run the tests')
  })
})
