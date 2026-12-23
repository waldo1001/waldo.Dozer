import { mkdirSync, mkdtempSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assistantSystemPrompt } from '../src/main/sessions/assistant'
import { CHAT_SYSTEM_PROMPT } from '../src/main/sessions/chat'
import { operatorAppend, operatorOfPath } from '../src/shared/operators'
import type { Operator } from '../src/shared/contracts'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

// Slice 210a (B3.3): the system prompt of a session in an operator's folder.

const op: Operator = {
  id: 'o1',
  name: 'Tank',
  icon: null,
  color: null,
  profileId: 'p1',
  homePath: '/work/tank',
  homeKind: 'dozer',
  instructions: 'Answer in Dutch.',
  showFiles: false,
  createdAt: '2026-12-23T09:00:00.000Z',
  removedAt: null
}
const operatorOf = (path: string) => operatorOfPath([op], path)

describe('systemPrompt of an operator folder', () => {
  it('a session in the folder gets the claude_code preset with the append', async () => {
    const h = createHarness(undefined, undefined, { operatorOf })
    await h.manager.start({ profileId: 'p1', projectPath: '/work/tank', firstMessage: 'hi' })
    expect(h.runs[0]!.options.systemPrompt).toEqual({ type: 'preset', preset: 'claude_code', append: operatorAppend(op) })
  })

  it('a session in another folder has no systemPrompt key', async () => {
    const h = createHarness(undefined, undefined, { operatorOf })
    await h.manager.start({ profileId: 'p1', projectPath: '/work/other', firstMessage: 'hi' })
    expect('systemPrompt' in h.runs[0]!.options).toBe(false)
  })

  it('without the dep nothing changes', async () => {
    const h = createHarness()
    await h.manager.start({ profileId: 'p1', projectPath: '/work/tank', firstMessage: 'hi' })
    expect('systemPrompt' in h.runs[0]!.options).toBe(false)
  })

  it('a chat and the Assistant keep their string prompts when the chat folder is not an operator home', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-operators-prompt-')))
    const chat = join(home, 'chat-cwd')
    mkdirSync(chat)
    const h = createHarness([makeProfile()], [makeAccount()], { chatFolder: () => chat, operatorOf })
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' })
    await h.manager.startChat({ accountId: 'a1', firstMessage: 'hi' }, { assistant: true })
    expect(h.runs[0]!.options.systemPrompt).toBe(CHAT_SYSTEM_PROMPT)
    expect(h.runs[1]!.options.systemPrompt).toBe(assistantSystemPrompt(false))
  })

  it('a scheduled run in the folder gets the same systemPrompt', async () => {
    const h = createHarness(undefined, undefined, { operatorOf })
    h.repository.upsert(summary({ id: 'run1', accountId: 'a1', status: 'idle', scheduleId: 'sch1', projectPath: '/work/tank' }))
    await h.manager.send('run1', 'check it')
    await flush()
    expect(h.runs).toHaveLength(1)
    expect(h.runs[0]!.options.systemPrompt).toEqual({ type: 'preset', preset: 'claude_code', append: operatorAppend(op) })
  })

  it('a removed operator gives no prompt: the lookup is the caller\'s', async () => {
    const h = createHarness(undefined, undefined, { operatorOf: (path) => operatorOfPath([{ ...op, removedAt: '2026-12-24T00:00:00.000Z' }], path) })
    await h.manager.start({ profileId: 'p1', projectPath: '/work/tank', firstMessage: 'hi' })
    expect('systemPrompt' in h.runs[0]!.options).toBe(false)
  })
})
