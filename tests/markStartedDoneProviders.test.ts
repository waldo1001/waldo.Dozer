import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TargetDeps } from '../src/main/assistant/targets'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { createDevFakeCopilot } from '../src/main/copilot/devFakeCopilot'
import { openDatabase, type DozerDb } from '../src/main/db/database'
import { makeLinkGrants } from '../src/main/sessionLinks/grants'
import { createSessionLinks } from '../src/main/sessionLinks/instance'
import { answerLinkCall, answerToolCall, linkInstruction, linkToolSpecs, type CodexLinks, type LinkToolDeps } from '../src/main/sessions/codex/linkTools'
import { translateCopilotEvent } from '../src/main/sessions/copilot/translate'
import type { SessionManager } from '../src/main/sessions/manager'
import type { SessionSummary, Space } from '../src/shared/contracts'
import { ASSISTANT_SERVER } from '../src/shared/assistant'
import { assistantText, resultSuccess } from './fakes/fakeSdk'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 232b (B6): Codex and Copilot starters mark the sessions they started Done. Dev fake Codex and Copilot, temp folders, Test-* names only.
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex' })
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/dozer-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/dozer-test/accounts/c1/claude' })
const profiles = [makeProfile({ id: 'px', name: 'Test-On-Codex', accountId: 'x1' }), makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1' }), makeProfile({ id: 'pc', name: 'Test-On-Claude', accountId: 'c1' })]

let dir: string
let cdb: DozerDb
let spaceB: string
beforeEach(() => {
  dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-mark-done-prov-')))
  cdb = openDatabase(join(dir, 'dozer.db'))
  spaceB = join(dir, 'space-b')
  mkdirSync(spaceB)
})
afterEach(() => {
  cdb.close()
  rmSync(dir, { recursive: true, force: true })
})

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

const space = (path: string, name: string, defaultProfileId: string): Space => ({ path, name, lastActivityAt: '2026-12-15T10:00:00.000Z', lastProfileId: null, defaultProfileId, active: [], done: [], historyCount: 0, hidden: false })

function setup() {
  const env = { DOZER_HOME: join(dir, 'home') }
  const devCodex = createDevFakeCodex({ loginMs: 1, slowMs: 1, env })
  const devCopilot = createDevFakeCopilot({ loginMs: 1, env })
  const holder: { manager?: SessionManager } = {}
  const links = createSessionLinks({ grants: makeLinkGrants(cdb), getSummary: (id) => holder.manager!.list().find((s) => s.id === id), manager: () => holder.manager!, now: () => Date.now() })
  const targets: TargetDeps = { spaces: () => [space(spaceB, 'space-b', 'pc')], profiles: () => profiles, getAccount: (id) => [codex, copilot, claude].find((a) => a.id === id), isDirectory: () => true }
  const h = createHarness(profiles.map((p) => ({ ...p })), [codex, copilot, claude], {
    sessionLinks: links,
    chatFolder: () => '/tmp/dozer-test/chat-cwd',
    assistant: { serverFor: () => ({ type: 'sdk', name: ASSISTANT_SERVER, instance: {} }) as never, targets: () => targets },
    openCopilot: ((account: never) => devCopilot.open(account)) as never,
    connectCodex: (account) => devCodex.connect(account)
  })
  holder.manager = h.manager
  const current = (id: string): SessionSummary => h.manager.list().find((s) => s.id === id)!
  const said = (id: string): string => h.events(id).flatMap((e) => (e.type === 'assistant_message' ? e.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])) : [])).join('\n')
  return { ...h, current, said }
}
type H = ReturnType<typeof setup>

async function approve(h: H, id: string): Promise<void> {
  await until(() => h.requests(id).length > 0, 'the start card')
  await h.manager.answer(id, h.requests(id).at(-1)!.id, { kind: 'allow_once' })
}

describe('Codex and Copilot starters mark the sessions they started Done', () => {
  it('a Codex parent marks its idle nested Codex child done', async () => {
    const h = setup()
    const parent = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'call-start' })
    await approve(h, parent.id)
    await until(() => h.manager.list().some((s) => s.parentSessionId === parent.id), 'the nested session')
    const child = h.manager.list().find((s) => s.parentSessionId === parent.id)!
    await until(() => h.current(child.id).status === 'idle' && h.current(parent.id).status === 'idle', 'both idle')
    await h.manager.send(parent.id, `call-done dozer://session/${child.id}`)
    await until(() => h.said(parent.id).includes('Marked done: "Fake nested".'), 'the answer')
    expect(h.current(child.id).status).toBe('done')
  })

  it('a Copilot starter marks its idle linked Claude session done', async () => {
    const h = setup()
    const starter = await h.manager.start({ profileId: 'pk', projectPath: '/tmp/project', firstMessage: `call-start-linked ${spaceB}` })
    await approve(h, starter.id)
    await until(() => h.manager.list().some((s) => s.linkedFromSessionId === starter.id), 'the linked session')
    const linked = h.manager.list().find((s) => s.linkedFromSessionId === starter.id)!
    await until(() => h.runs.some((r) => r.options.sessionId === linked.id), 'the Claude run')
    const run = h.runs.find((r) => r.options.sessionId === linked.id)!
    run.emit(assistantText(linked.id, 'done'))
    run.emit(resultSuccess(linked.id))
    await until(() => h.current(linked.id).status === 'idle' && h.current(starter.id).status === 'idle', 'both idle')
    await h.manager.send(starter.id, `call-done dozer://session/${linked.id}`)
    await until(() => h.said(starter.id).includes('Marked done: "Fake linked".'), 'the answer')
    expect(h.current(linked.id).status).toBe('done')
  })
})

describe('the shapes', () => {
  it('mark_session_done follows list_profiles only with nest, with a required link', () => {
    expect(linkToolSpecs({ nest: true, message: true }).map((s) => s.name)).toEqual(['read_session', 'wait_for_session', 'start_session', 'list_spaces', 'list_profiles', 'mark_session_done', 'send_to_session', 'list_sessions'])
    expect(linkToolSpecs({ nest: false, message: true }).map((s) => s.name)).not.toContain('mark_session_done')
    const spec = linkToolSpecs({ nest: true }).find((s) => s.name === 'mark_session_done')!
    expect(spec.description).toBe(
      "Mark a Dozer session Done, given by its dozer://session/ link: only a nested or linked session this session started. Use it when that session's work is finished and you no longer need it. A working or waiting session is refused. Done only hides it; it stays in the archive."
    )
    expect(spec.inputSchema).toEqual({ type: 'object', properties: { link: { type: 'string' } }, required: ['link'], additionalProperties: false })
  })

  it('the instruction names mark_session_done only with nest', () => {
    expect(linkInstruction({ nest: true })).toContain(' Use mark_session_done on a nested or linked session you started once its work is finished.')
    expect(linkInstruction({ nest: false })).not.toContain('mark_session_done')
  })

  it('without nest the call answers that Dozer has no such tool, and the service is not reached', async () => {
    const calls: string[] = []
    const links: CodexLinks = { nest: false, message: false, call: async (tool) => (calls.push(tool), { text: 'x', isError: false }) }
    const answer = await answerLinkCall({ tool: 'mark_session_done', arguments: { link: 'dozer://session/a' } }, links)
    expect(answer).toEqual({ contentItems: [{ type: 'inputText', text: 'Dozer has no tool mark_session_done.' }], success: false })
    expect(calls).toEqual([])
  })

  it('a link that is not text is refused', async () => {
    const answer = await answerToolCall({ tool: 'mark_session_done', arguments: { link: 7 } }, { markDone: async () => ({ text: 'x', isError: false }) } as unknown as LinkToolDeps)
    expect(answer).toEqual({ contentItems: [{ type: 'inputText', text: 'mark_session_done needs a link as text.' }], success: false })
  })

  it('Copilot shows the call with the tool and the link', () => {
    const events = translateCopilotEvent({ type: 'tool.execution_start', data: { toolCallId: 't1', toolName: 'mark_session_done', arguments: { link: 'dozer://session/a' } } }, { model: null, now: () => new Date() })
    expect((events[0] as unknown as { blocks: Array<{ input: unknown }> }).blocks[0]!.input).toEqual({ tool: 'mark_session_done', link: 'dozer://session/a' })
  })
})
