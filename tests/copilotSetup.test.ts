import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Account, ChatEvent, PermissionAnswer, SessionSummary } from '../src/shared/contracts'
import type { CopilotHost } from '../src/main/sessions/copilot/host'
import { createCopilotRunner } from '../src/main/sessions/copilot/runner'
import { copilotSetup, type CopilotSetup } from '../src/main/sessions/copilot/setup'
import { createFakeCopilotSessions } from './fakes/fakeCopilotSessions'
import { createHarness, fakeSetupDeps, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 82b, B1 and B3 (P1, P3, P5, P7, P8, P9, P14, P18): what a Copilot session gets. Temp folders and fakes only; no real ~/.claude.
const account = { id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot' } as Account

let base: string
let source: string
beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-copilot-setup-')))
  source = join(base, 'claude-home')
  mkdirSync(join(source, 'skills', 'probe-skill'), { recursive: true })
  writeFileSync(join(source, 'CLAUDE.md'), 'Line one.\nLine two.\n')
  writeFileSync(join(source, 'skills', 'probe-skill', 'SKILL.md'), '---\nname: probe-skill\n---\n')
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

const noServers = (): Record<string, unknown> => ({})
const input = (over: Partial<Parameters<typeof copilotSetup>[0]> = {}): Parameters<typeof copilotSetup>[0] => ({
  profile: { sharedItems: ['CLAUDE.md', 'skills'], mcpServerNames: [] },
  chat: false,
  sourceDir: source,
  readMcpServerConfigs: noServers,
  readAccountServers: noServers,
  ...over
})

describe('B1: copilotSetup', () => {
  it('ticks CLAUDE.md and skills give the instructions, the skill root, in-memory OAuth and no config discovery', () => {
    const setup = copilotSetup(input())
    expect(setup.session).toEqual({
      systemMessage: { mode: 'append', content: 'Line one.\nLine two.\n' },
      skillDirectories: [join(source, 'skills')],
      mcpOAuthTokenStorage: 'in-memory',
      enableConfigDiscovery: false
    })
    expect(setup.skillRoots).toEqual([join(source, 'skills')])
    expect(setup.notices).toEqual([])
  })

  it('no ticks give neither, and still in-memory and no discovery (P3, P18)', () => {
    const setup = copilotSetup(input({ profile: { sharedItems: [], mcpServerNames: [] } }))
    expect(setup.session).toEqual({ mcpOAuthTokenStorage: 'in-memory', enableConfigDiscovery: false })
    expect(setup.skillRoots).toEqual([])
    expect(setup.session).not.toHaveProperty('trustWorkingDirectory')
  })

  it('a missing CLAUDE.md or skills folder gives nothing', () => {
    rmSync(join(source, 'CLAUDE.md'))
    rmSync(join(source, 'skills'), { recursive: true })
    const setup = copilotSetup(input())
    expect(setup.session).not.toHaveProperty('systemMessage')
    expect(setup.session).not.toHaveProperty('skillDirectories')
    expect(setup.skillRoots).toEqual([])
  })

  it('a 70 KiB CLAUDE.md is cut at a line end to at most 64 KiB, with a warn notice', () => {
    writeFileSync(join(source, 'CLAUDE.md'), Array.from({ length: 70 * 1024 / 20 }, (_, i) => `Filler line ${String(i).padStart(5, '0')}.\n`).join(''))
    const setup = copilotSetup(input())
    const content = setup.session.systemMessage!.content
    expect(Buffer.byteLength(content)).toBeLessThanOrEqual(65_536)
    expect(content.endsWith('\n')).toBe(true)
    expect(setup.notices).toEqual([{ level: 'warn', text: 'The shared CLAUDE.md is larger than 64 KiB; Copilot got its first 64 KiB.' }])
  })

  it('the account wins a name clash, a chat gets the account servers only and nothing else, a corrupt account file gives a notice, an unknown type a skip notice', () => {
    const profileServers = { p: { command: 'from-profile' } }
    const accountServers = { p: { command: 'from-account' }, q: { type: 'http', url: 'https://q/mcp', headers: { K: 'v' } } }
    const withBoth = copilotSetup(input({ profile: { sharedItems: [], mcpServerNames: ['p'] }, readMcpServerConfigs: () => profileServers, readAccountServers: () => accountServers }))
    expect(withBoth.session.mcpServers).toEqual({ p: { type: 'stdio', command: 'from-account' }, q: { type: 'http', url: 'https://q/mcp', headers: { K: 'v' } } })

    const chat = copilotSetup(input({ chat: true, profile: null, readMcpServerConfigs: () => profileServers, readAccountServers: () => accountServers }))
    expect(Object.keys(chat.session.mcpServers ?? {})).toEqual(['p', 'q'])
    expect(chat.session.mcpServers!['p']).toEqual({ type: 'stdio', command: 'from-account' })
    expect(chat.session).not.toHaveProperty('systemMessage')
    expect(chat.session).not.toHaveProperty('skillDirectories')
    expect(chat.skillRoots).toEqual([])

    const corrupt = copilotSetup(input({ profile: { sharedItems: [], mcpServerNames: ['p'] }, readMcpServerConfigs: () => profileServers, readAccountServers: () => { throw new Error('Unexpected token') } }))
    expect(corrupt.session.mcpServers).toEqual({ p: { type: 'stdio', command: 'from-profile' } })
    expect(corrupt.notices).toEqual([{ level: 'warn', text: 'The MCP servers added to this account were left out of this session. Unexpected token' }])

    const unknown = copilotSetup(input({ profile: { sharedItems: [], mcpServerNames: [] }, readAccountServers: () => ({ w: { type: 'ws', url: 'x' } }) }))
    expect(unknown.session).not.toHaveProperty('mcpServers')
    expect(unknown.notices).toEqual([{ level: 'info', text: 'MCP server w has a setting Copilot cannot use; it was left out.' }])
  })
})

// ---- the runner ----

interface Rig {
  fake: ReturnType<typeof createCopilotSessions>
  notices: Array<{ level: string; text: string }>
  results: Array<Extract<ChatEvent, { type: 'turn_result' }>>
  setupCalls: number
  runner: ReturnType<typeof createCopilotRunner>
}
const createCopilotSessions = createFakeCopilotSessions

async function until(condition: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (condition()) return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

function rig(setup: (() => CopilotSetup) | undefined): Rig {
  const fake = createCopilotSessions()
  const summary = { id: 's1', profileId: 'p1', accountId: 'k1', projectPath: join(base, 'project'), title: 't', titleSource: 'first_message', origin: 'claunes', status: 'working', waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '', endedAt: null, turns: 0, effort: null, copilotMode: 'ask' } as SessionSummary
  const r = { fake, notices: [], results: [], setupCalls: 0 } as unknown as Rig
  const host: CopilotHost = {
    summary: () => summary,
    append: () => undefined,
    turnResult: (event) => r.results.push(event),
    apply: () => undefined,
    notice: (level, text) => r.notices.push({ level, text }),
    update: (changes) => {
      Object.assign(summary, changes)
    },
    requestPermission: () => Promise.resolve({ kind: 'allow_once' } as PermissionAnswer),
    authFailed: () => undefined,
    setTitle: () => undefined
  }
  r.runner = createCopilotRunner({
    host,
    account,
    open: fake.open,
    folder: join(base, 'project'),
    run: () => 'ask',
    now: () => new Date('2026-11-17T10:00:00.000Z'),
    ...(setup ? { setup: () => { r.setupCalls += 1; return setup() } } : {})
  })
  return r
}

const fullSetup = (): CopilotSetup => ({
  session: {
    mcpServers: { fx: { type: 'stdio', command: 'x', env: { K: 'v' } } },
    systemMessage: { mode: 'append', content: 'Be brief.' },
    skillDirectories: ['/tmp/skills'],
    mcpOAuthTokenStorage: 'in-memory',
    enableConfigDiscovery: false
  },
  skillRoots: ['/tmp/skills'],
  notices: [{ level: 'info', text: 'one notice' }, { level: 'warn', text: 'two notice' }]
})

describe('B3: the runner hands the setup over', () => {
  it('the create config and, after a crash, the resume config both hold the setup next to the 74 fields; setup() runs once per client; notices once per client', async () => {
    const r = rig(fullSetup)
    await r.runner.send('hello', [])
    await until(() => r.results.length === 1, 'turn one')
    const first = r.fake.sessions[0]!.config
    expect(first).toMatchObject({ mcpServers: { fx: { type: 'stdio', command: 'x', env: { K: 'v' } } }, systemMessage: { mode: 'append', content: 'Be brief.' }, skillDirectories: ['/tmp/skills'], mcpOAuthTokenStorage: 'in-memory', workingDirectory: join(base, 'project'), streaming: true })
    expect(typeof first['onPermissionRequest']).toBe('function')
    expect(r.setupCalls).toBe(1)
    expect(r.notices).toEqual([{ level: 'info', text: 'one notice' }, { level: 'warn', text: 'two notice' }])

    await r.runner.send('again', [])
    await until(() => r.results.length === 2, 'turn two')
    expect(r.setupCalls).toBe(1)
    expect(r.notices).toHaveLength(2)

    r.fake.crashAll()
    await r.runner.send('lost in the crash', []) // the runtime is gone: this send ends it
    await r.runner.send('after the crash', [])
    await until(() => r.fake.sessions.length === 2, 'the resumed session')
    expect(r.fake.clientCalls).toContain('resumeSession')
    expect(r.fake.sessions[1]!.config).toMatchObject({ mcpServers: { fx: { type: 'stdio', command: 'x' } }, systemMessage: { content: 'Be brief.' }, skillDirectories: ['/tmp/skills'], mcpOAuthTokenStorage: 'in-memory' })
    expect(r.setupCalls).toBe(2)
    expect(r.notices.filter((n) => n.text.endsWith(' notice')).map((n) => n.text)).toEqual(['one notice', 'two notice', 'one notice', 'two notice'])
  })

  it('a throwing setup fails the start like any start error', async () => {
    const r = rig(() => {
      throw new Error('setup broke')
    })
    await r.runner.send('hello', [])
    expect(r.notices).toEqual([{ level: 'error', text: 'Copilot could not start: setup broke.' }])
    expect(r.results[0]).toMatchObject({ success: false })
    expect(r.fake.sessions).toHaveLength(0)
  })

  it('onMcpAuthRequest answers cancelled and adds one hint per server (P3)', async () => {
    const r = rig(fullSetup)
    await r.runner.send('hello', [])
    await until(() => r.results.length === 1, 'turn one')
    const handler = r.fake.sessions[0]!.config['onMcpAuthRequest'] as (request: unknown, context: unknown) => Promise<unknown>
    const ask = (serverName: string): Promise<unknown> => handler({ requestId: 'r', serverName, serverUrl: 'u', reason: 'initial' }, { sessionId: 'x' })
    const before = r.notices.length
    await expect(ask('fxo')).resolves.toEqual({ kind: 'cancelled' })
    expect(r.notices.slice(before)).toEqual([{ level: 'info', text: 'MCP server fxo needs a login, which Claunes cannot do for Copilot yet; its tools will fail until then.' }])
    await expect(ask('fxo')).resolves.toEqual({ kind: 'cancelled' })
    expect(r.notices).toHaveLength(before + 1)
    await ask('fxp')
    expect(r.notices).toHaveLength(before + 2)
    expect(r.notices[before + 1]!.text).toContain('MCP server fxp needs a login')
  })

  it('P18: create and resume both send enableConfigDiscovery false explicitly and never trustWorkingDirectory, whatever the setup says', async () => {
    const hostile = (): CopilotSetup => {
      const setup = fullSetup()
      Object.assign(setup.session, { enableConfigDiscovery: true, trustWorkingDirectory: 'user' })
      return setup
    }
    for (const setup of [undefined, fullSetup, hostile]) {
      const r = rig(setup)
      await r.runner.send('hello', [])
      await until(() => r.results.length === 1, 'turn one')
      r.fake.crashAll()
      await r.runner.send('lost in the crash', [])
      await r.runner.send('again', [])
      await until(() => r.fake.sessions.length === 2, 'the resumed session')
      expect(r.fake.clientCalls.filter((c) => c === 'createSession' || c === 'resumeSession')).toEqual(['createSession', 'resumeSession'])
      for (const session of r.fake.sessions) {
        expect(session.config['enableConfigDiscovery']).toBe(false)
        expect(Object.prototype.hasOwnProperty.call(session.config, 'enableConfigDiscovery')).toBe(true)
        expect(session.config).not.toHaveProperty('trustWorkingDirectory')
        expect(session.config['mcpOAuthTokenStorage']).toBe('in-memory')
      }
    }
  })
})

// ---- the manager ----

describe('B1.6: the manager builds the setup per session (decision 789)', () => {
  const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })

  function managerRig(profile = makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1', sharedItems: ['CLAUDE.md', 'skills'], mcpServerNames: ['p'] })) {
    const fake = createFakeCopilotSessions()
    const setup = fakeSetupDeps([copilot]).deps.setup
    const h = createHarness([profile], [copilot], {
      openCopilot: fake.open,
      setup: { ...setup, sourceDir: source },
      readMcpServerConfigs: (names) => Object.fromEntries(names.map((n) => [n, { command: `profile-${n}` }])),
      readAccountMcpServers: () => ({ q: { type: 'http', url: 'https://q/mcp' } })
    })
    return { ...h, fake }
  }

  it('a session gets the profile and account servers, the shared CLAUDE.md and the skills folder; a chat gets the account servers only', async () => {
    const h = managerRig()
    const started = await h.manager.start({ profileId: 'pk', projectPath: join(base, 'project'), firstMessage: 'hello' })
    await until(() => h.fake.sessions.length === 1, 'the session')
    expect(h.fake.sessions[0]!.config).toMatchObject({
      mcpServers: { p: { type: 'stdio', command: 'profile-p' }, q: { type: 'http', url: 'https://q/mcp' } },
      systemMessage: { mode: 'append', content: 'Line one.\nLine two.\n' },
      skillDirectories: [join(source, 'skills')],
      mcpOAuthTokenStorage: 'in-memory',
      enableConfigDiscovery: false
    })
    expect(started.id).toBeTruthy()
    await until(() => h.manager.list().find((s) => s.id === started.id)?.status === 'idle', 'idle')
  })

  it('a deleted profile gives the account only and the notice', async () => {
    const h = managerRig()
    const started = await h.manager.start({ profileId: 'pk', projectPath: join(base, 'project') })
    h.profiles.splice(0, h.profiles.length)
    await h.manager.send(started.id, 'hello', [])
    await until(() => h.fake.sessions.length === 1, 'the session')
    const config = h.fake.sessions[0]!.config
    expect(config).not.toHaveProperty('mcpServers')
    expect(config).not.toHaveProperty('systemMessage')
    expect(config['mcpOAuthTokenStorage']).toBe('in-memory')
    expect(config['enableConfigDiscovery']).toBe(false)
    await until(() => h.events(started.id).some((e) => e.type === 'notice' && e.text.startsWith('The profile of this session was deleted')), 'the notice')
  })

  it('the / menu lists the skills Copilot reports after the first send and announces it once; a chat announces nothing', async () => {
    const fake = createFakeCopilotSessions({ skills: { skills: [{ name: 'probe-skill', source: 'custom', path: join(source, 'skills', 'probe-skill', 'SKILL.md'), enabled: true, userInvocable: true }] } })
    const profile = makeProfile({ id: 'pk', name: 'Test-On-Copilot', accountId: 'k1', sharedItems: ['skills'] })
    const h = createHarness([profile], [copilot], { openCopilot: fake.open, setup: { ...fakeSetupDeps([copilot]).deps.setup, sourceDir: source } })
    const started = await h.manager.start({ profileId: 'pk', projectPath: join(base, 'project') })
    expect(await h.manager.commands(started.id, true)).toEqual({ state: 'ready', commands: [], note: 'Skills appear after the first message.' })
    await h.manager.send(started.id, 'hello', [])
    await until(() => h.emitted.some((e) => e.event === 'sessions:commands-changed'), 'the announcement')
    await until(() => h.manager.list().find((s) => s.id === started.id)?.status === 'idle', 'idle')
    const list = await h.manager.commands(started.id, true)
    expect(list.commands.map((c) => [c.name, c.group])).toEqual([['probe-skill', 'Your skills']])
    await h.manager.send(started.id, 'again', [])
    await until(() => h.manager.list().find((s) => s.id === started.id)?.turns === 2, 'turn two')
    expect(h.emitted.filter((e) => e.event === 'sessions:commands-changed')).toHaveLength(1)
  })
})
