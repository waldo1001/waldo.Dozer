import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Account, ChatEvent, PermissionAnswer, SessionSummary } from '../src/shared/contracts'
import type { CopilotHost } from '../src/main/sessions/copilot/host'
import { createCopilotRunner } from '../src/main/sessions/copilot/runner'
import { DANGEROUS_COPILOT_COMMANDS } from '../src/main/sessions/copilot/skills'
import { createFakeCopilotSessions, type FakeCopilotSessions, type FakeSessionOptions } from './fakes/fakeCopilotSessions'

// Slice 82b, B4 (P10, P11, P12): the skills of the / menu and what a slash message does. Fake sessions and a fake host; no runtime.
const account = { id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot' } as Account
const PROBE = { skills: [{ name: 'probe-skill', description: 'Replies.', source: 'custom', path: '/tmp/s/probe-skill/SKILL.md', enabled: true, userInvocable: true }] }
const BUILTINS = { commands: [{ name: 'logout', kind: 'builtin' }, { name: 'allow-all', aliases: ['yolo'], kind: 'builtin' }] }

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

let base: string
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-copilot-slash-')))
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

interface Rig {
  fake: FakeCopilotSessions
  events: ChatEvent[]
  notices: Array<{ level: string; text: string }>
  results: Array<Extract<ChatEvent, { type: 'turn_result' }>>
  runner: ReturnType<typeof createCopilotRunner>
}

function rig(options: FakeSessionOptions = {}): Rig {
  options.skills ??= PROBE
  options.builtins ??= BUILTINS
  const fake = createFakeCopilotSessions(options)
  const summary = { id: 's1', profileId: 'p1', accountId: 'k1', projectPath: join(base, 'project'), title: 't', titleSource: 'first_message', origin: 'claunes', status: 'working', waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '', endedAt: null, turns: 0, effort: null, copilotMode: 'ask' } as SessionSummary
  const r = { fake, events: [], notices: [], results: [] } as unknown as Rig
  const host: CopilotHost = {
    summary: () => summary,
    append: (event) => r.events.push(event),
    turnResult: (event) => {
      r.results.push(event)
      r.events.push(event)
    },
    apply: () => undefined,
    notice: (level, text) => r.notices.push({ level, text }),
    update: (changes) => {
      Object.assign(summary, changes)
    },
    requestPermission: () => Promise.resolve({ kind: 'allow_once' } as PermissionAnswer),
    authFailed: () => undefined,
    setTitle: () => undefined
  }
  r.runner = createCopilotRunner({ host, account, open: fake.open, folder: join(base, 'project'), run: () => 'ask', now: () => new Date('2026-11-17T10:00:00.000Z') })
  return r
}

/** A first message that starts the session, so skills and built-ins can be listed. */
async function started(r: Rig): Promise<void> {
  await r.runner.send('hello', [])
  await until(() => r.results.length === 1, 'the first turn')
}
const calls = (r: Rig, method: string): unknown[][] => r.fake.sessions[0]!.calls.filter((c) => c.method === method).map((c) => c.args)

describe('B4.5: a listed skill on an idle session runs commands.invoke', () => {
  it('invokes the skill and sends its prompt with the displayPrompt', async () => {
    const r = rig()
    await started(r)
    await r.runner.send('/probe-skill go', [])
    await until(() => r.results.length === 2, 'the skill turn')
    expect(calls(r, 'commands.invoke')).toEqual([[{ name: 'probe-skill', input: 'go' }]])
    const sent = r.fake.sessions[0]!.sent
    expect(sent).toHaveLength(2)
    expect(sent[1]).toMatchObject({ prompt: 'Use the skill probe-skill: go', displayPrompt: '/probe-skill go', agentMode: 'interactive' })
    expect(r.results[1]).toMatchObject({ success: true })
  })

  it('a user.message during the invoke means the runtime started the turn: nothing is sent', async () => {
    let session: FakeCopilotSessions['sessions'][number] | undefined
    const r = rig({
      invoke: () => {
        session!.emit('user.message', { content: '/probe-skill go' })
        return { kind: 'agent-prompt', prompt: 'p', displayPrompt: 'd' }
      }
    })
    await started(r)
    session = r.fake.sessions[0]
    const sentBefore = session!.sent.length
    await r.runner.send('/probe-skill go', [])
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(calls(r, 'commands.invoke')).toHaveLength(1)
    expect(session!.sent).toHaveLength(sentBefore)
  })

  it('a text result is one assistant message and a successful turn, with no send', async () => {
    const r = rig({ invoke: () => ({ kind: 'text', text: 'Skill says hi.' }) })
    await started(r)
    await r.runner.send('/probe-skill', [])
    await until(() => r.results.length === 2, 'the text turn')
    expect(r.fake.sessions[0]!.sent).toHaveLength(1)
    const messages = r.events.filter((e) => e.type === 'assistant_message')
    expect(messages.at(-1)).toMatchObject({ blocks: [{ type: 'text', text: 'Skill says hi.' }] })
    expect(r.results[1]).toMatchObject({ success: true })
  })

  it('a completed result without a message gives the ran notice; a show-dialog result gives the window notice and a failed turn', async () => {
    const r = rig({ invoke: () => ({ kind: 'completed' }) })
    await started(r)
    await r.runner.send('/probe-skill', [])
    await until(() => r.results.length === 2, 'the completed turn')
    expect(r.notices).toContainEqual({ level: 'info', text: 'Copilot ran /probe-skill.' })
    expect(r.results[1]).toMatchObject({ success: true })

    const w = rig({ invoke: () => ({ kind: 'show-dialog' }) })
    await started(w)
    await w.runner.send('/probe-skill', [])
    await until(() => w.results.length === 2, 'the dialog turn')
    const text = "Copilot's /probe-skill needs a window Claunes does not have; nothing was run."
    expect(w.notices).toContainEqual({ level: 'info', text })
    expect(w.results[1]).toMatchObject({ success: false, errors: [text] })
    expect(w.fake.sessions[0]!.sent).toHaveLength(1)
  })

  it('an invoke that rejects sends the typed text', async () => {
    const r = rig({
      invoke: () => {
        throw new Error('invoke is not available')
      }
    })
    await started(r)
    await r.runner.send('/probe-skill go', [])
    await until(() => r.results.length === 2, 'the fallback turn')
    expect(r.fake.sessions[0]!.sent[1]).toMatchObject({ prompt: '/probe-skill go', agentMode: 'interactive' })
    expect(r.fake.sessions[0]!.sent[1]).not.toHaveProperty('displayPrompt')
  })

  it('an invoke that rejects after the runtime started the turn does not send the typed text again', async () => {
    let session: FakeCopilotSessions['sessions'][number] | undefined
    const r = rig({
      invoke: () => {
        session!.emit('user.message', { content: '/probe-skill go' })
        throw new Error('invoke failed after the start')
      }
    })
    await started(r)
    session = r.fake.sessions[0]
    const sentBefore = session!.sent.length
    await r.runner.send('/probe-skill go', [])
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(calls(r, 'commands.invoke')).toHaveLength(1)
    expect(session!.sent).toHaveLength(sentBefore)
  })

  it('a skill sent while a turn runs is steering text with mode immediate and no invoke', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hello', [])
    await until(() => r.fake.sessions[0]!.sent.length === 1, 'the first send')
    await r.runner.send('/probe-skill go', [])
    expect(calls(r, 'commands.invoke')).toHaveLength(0)
    expect(r.fake.sessions[0]!.sent[1]).toMatchObject({ prompt: '/probe-skill go', mode: 'immediate' })
    expect(r.fake.sessions[0]!.sent).toHaveLength(2)
  })
})

describe('B4.5: typed built-in commands never run (P12)', () => {
  it('/logout is refused: nothing is sent, the notice, and the turn ends without an error (status idle)', async () => {
    const r = rig()
    await started(r)
    await r.runner.send('/logout', [])
    await until(() => r.results.length === 2, 'the refused turn')
    const text = "Copilot's own /logout command does not run in Claunes."
    expect(r.fake.sessions[0]!.sent).toHaveLength(1)
    expect(r.notices).toContainEqual({ level: 'info', text })
    expect(r.results[1]).toMatchObject({ success: true, errors: [] })
  })

  it('/YOLO (an alias, any case) is refused the same way', async () => {
    const r = rig()
    await started(r)
    await r.runner.send('/YOLO', [])
    await until(() => r.results.length === 2, 'the refused turn')
    expect(r.fake.sessions[0]!.sent).toHaveLength(1)
    expect(r.notices.at(-1)).toEqual({ level: 'info', text: "Copilot's own /YOLO command does not run in Claunes." })
    expect(r.results[1]).toMatchObject({ success: true, errors: [] })
  })

  it('an unknown name with a known built-in list is sent as text; while the list fails it is refused', async () => {
    const r = rig()
    await started(r)
    await r.runner.send('/unknown thing', [])
    await until(() => r.results.length === 2, 'the plain turn')
    expect(r.fake.sessions[0]!.sent[1]).toMatchObject({ prompt: '/unknown thing' })

    const f = rig({ builtins: new Error('no list') })
    await started(f)
    await f.runner.send('/unknown', [])
    await until(() => f.results.length === 2, 'the refused turn')
    expect(f.fake.sessions[0]!.sent).toHaveLength(1)
    expect(f.notices.at(-1)).toEqual({ level: 'info', text: "Copilot's own /unknown command does not run in Claunes." })
  })

  it('a built-in typed while a turn runs is refused with the notice and the turn goes on', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hello', [])
    await until(() => r.fake.sessions[0]!.sent.length === 1, 'the first send')
    await r.runner.send('/logout', [])
    expect(r.fake.sessions[0]!.sent).toHaveLength(1)
    expect(r.notices.at(-1)).toEqual({ level: 'info', text: "Copilot's own /logout command does not run in Claunes." })
    expect(r.results).toHaveLength(0)
  })

  it('a skill named like a built-in is still refused (a built-in name never reaches commands.invoke)', async () => {
    const r = rig({ skills: { skills: [{ name: 'logout', source: 'custom', enabled: true, userInvocable: true }] } })
    await started(r)
    await r.runner.send('/logout', [])
    await until(() => r.results.length === 2, 'the refused turn')
    expect(calls(r, 'commands.invoke')).toHaveLength(0)
  })

  it('every name of the deny set is refused when the built-in list is empty, when it cannot be read, and when a skill carries the name', async () => {
    for (const name of DANGEROUS_COPILOT_COMMANDS) {
      expect(name).toBe(name.toLowerCase())
      for (const options of [{ builtins: { commands: [] } }, { builtins: new Error('no list') }, { builtins: { commands: [] }, skills: { skills: [{ name, source: 'custom', enabled: true, userInvocable: true }] } }] as FakeSessionOptions[]) {
        const r = rig(options)
        await started(r)
        await r.runner.send(`/${name.toUpperCase()} now`, [])
        await until(() => r.results.length === 2, `the refused ${name} turn`)
        expect(r.fake.sessions[0]!.sent).toHaveLength(1)
        expect(calls(r, 'commands.invoke')).toHaveLength(0)
        expect(r.notices.at(-1)).toEqual({ level: 'info', text: `Copilot's own /${name.toUpperCase()} command does not run in Claunes.` })
      }
    }
  })

  it('a deny-set name is refused while a turn runs too', async () => {
    const r = rig({ hold: true })
    await r.runner.send('hello', [])
    await until(() => r.fake.sessions[0]!.sent.length === 1, 'the first send')
    await r.runner.send('/exit', [])
    expect(r.fake.sessions[0]!.sent).toHaveLength(1)
    expect(r.notices.at(-1)).toEqual({ level: 'info', text: "Copilot's own /exit command does not run in Claunes." })
  })

  it('trailing punctuation does not hide a refused name: /logout. and /allow-all! are refused; /Users/x.ts and a plain sentence are sent', async () => {
    const r = rig()
    await started(r)
    await r.runner.send('/logout.', [])
    await until(() => r.results.length === 2, 'the first refusal')
    await r.runner.send('/allow-all! please', [])
    await until(() => r.results.length === 3, 'the second refusal')
    expect(r.fake.sessions[0]!.sent).toHaveLength(1)
    expect(r.notices.slice(-2).map((n) => n.text)).toEqual(["Copilot's own /logout command does not run in Claunes.", "Copilot's own /allow-all command does not run in Claunes."])
    await r.runner.send('/Users/x.ts fails', [])
    await until(() => r.results.length === 4, 'the path turn')
    expect(r.fake.sessions[0]!.sent[1]).toMatchObject({ prompt: '/Users/x.ts fails' })
  })

  it('a loosely written skill name (/probe-skill.) is plain text with a known list, never an invoke; with an unreadable list it is refused', async () => {
    const r = rig()
    await started(r)
    await r.runner.send('/probe-skill. go', [])
    await until(() => r.results.length === 2, 'the plain turn')
    expect(calls(r, 'commands.invoke')).toHaveLength(0)
    expect(r.fake.sessions[0]!.sent[1]).toMatchObject({ prompt: '/probe-skill. go' })

    const f = rig({ builtins: new Error('no list') })
    await started(f)
    await f.runner.send('/probe-skill. go', [])
    await until(() => f.results.length === 2, 'the refused turn')
    expect(f.fake.sessions[0]!.sent).toHaveLength(1)
  })

  it('a listed skill does not run while the built-in list cannot be read (safe side)', async () => {
    const r = rig({ builtins: new Error('no list') })
    await started(r)
    await r.runner.send('/probe-skill go', [])
    await until(() => r.results.length === 2, 'the refused turn')
    expect(calls(r, 'commands.invoke')).toHaveLength(0)
    expect(r.fake.sessions[0]!.sent).toHaveLength(1)
  })
})

describe('B4.2: skills()', () => {
  it('is the note before the first send and the rows after it', async () => {
    const r = rig()
    expect(await r.runner.skills()).toEqual({ state: 'ready', commands: [], note: 'Skills appear after the first message.' })
    await started(r)
    const list = await r.runner.skills()
    expect(list.state).toBe('ready')
    expect(list.commands.map((c) => [c.name, c.group])).toEqual([['probe-skill', 'Copilot skills']])
    await r.runner.skills()
    expect(calls(r, 'skills.list')).toHaveLength(1) // kept per session
  })

  it('a skills.list failure is state failed and is asked again next time', async () => {
    const options: FakeSessionOptions = { failSkills: new Error('boom') }
    const r = rig(options)
    await started(r)
    expect(await r.runner.skills()).toEqual({ state: 'failed', commands: [] })
    options.failSkills = undefined
    const list = await r.runner.skills()
    expect(list.state).toBe('ready')
    expect(list.commands).toHaveLength(1)
  })
})
