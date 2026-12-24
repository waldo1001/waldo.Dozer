import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Account, ChatEvent, PermissionAnswer, SessionSummary, SharedItem } from '../src/shared/contracts'
import { transition } from '../src/shared/sessionState'
import { AccountServersCorruptError } from '../src/main/mcp/accountServers'
import { codexSetup, MAX_INSTRUCTIONS_BYTES, type CodexSetup, type CodexSetupInput } from '../src/main/sessions/codex/setup'
import { createDevFakeCodex } from '../src/main/codex/devFakeCodex'
import { createCodexRunner, type CodexRunner } from '../src/main/sessions/codex/runner'
import type { CodexHost } from '../src/main/sessions/codex/host'
import type { UserInput } from '../src/main/sessions/codex/translate'
import { createFakeCodex, type FakeCodex } from './fakes/fakeCodex'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { scriptThreads, type ThreadScript, type ThreadsHandle } from './fakes/fakeCodexThreads'

// Slice 73a, B1 and B2: what a Codex session gets (instructions, skills, MCP servers) and how the runner hands it over.

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A temp `~/.claude`: `CLAUDE.md` and a `skills` folder, optionally. */
function claudeDir(options: { claudeMd?: string; skills?: boolean } = {}): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-codex-setup-')))
  dirs.push(dir)
  if (options.claudeMd !== undefined) writeFileSync(join(dir, 'CLAUDE.md'), options.claudeMd)
  if (options.skills) mkdirSync(join(dir, 'skills', 'probe-skill'), { recursive: true })
  return dir
}

function input(sourceDir: string, sharedItems: SharedItem[], extra: Partial<CodexSetupInput> = {}): CodexSetupInput {
  return {
    profile: { sharedItems, mcpServerNames: [] },
    chat: false,
    sourceDir,
    readMcpServerConfigs: () => ({}),
    readAccountServers: () => ({}),
    ...extra
  }
}

describe('codexSetup: instructions and skills', () => {
  it('with CLAUDE.md and skills ticked: the file, the real skills path and the fallback name', () => {
    const dir = claudeDir({ claudeMd: 'be kind\n' })
    mkdirSync(join(dir, 'elsewhere', 'probe-skill'), { recursive: true })
    symlinkSync(join(dir, 'elsewhere'), join(dir, 'skills')) // ~/.claude/skills is often a link
    const setup = codexSetup(input(dir, ['CLAUDE.md', 'skills']))
    expect(setup.developerInstructions).toBe('be kind\n')
    expect(setup.skillRoots).toEqual([join(dir, 'elsewhere')])
    expect(setup.config.project_doc_fallback_filenames).toEqual(['CLAUDE.md'])
    expect(setup.notices).toEqual([])
  })

  it('without the ticks all three are absent', () => {
    const dir = claudeDir({ claudeMd: 'be kind\n', skills: true })
    const setup = codexSetup(input(dir, ['agents']))
    expect(setup.developerInstructions).toBeNull()
    expect(setup.skillRoots).toEqual([])
    expect(setup.config.project_doc_fallback_filenames).toBeUndefined()
  })

  it('ticked but missing in ~/.claude: nothing, no notice', () => {
    const dir = claudeDir()
    const setup = codexSetup(input(dir, ['CLAUDE.md', 'skills']))
    expect(setup.developerInstructions).toBeNull()
    expect(setup.skillRoots).toEqual([])
    expect(setup.notices).toEqual([])
  })

  it('a 70 KiB CLAUDE.md is cut to 64 KiB at a line end, with the warning', () => {
    const line = `${'x'.repeat(99)}\n`
    const dir = claudeDir({ claudeMd: line.repeat(Math.ceil((70 * 1024) / 100)) })
    const setup = codexSetup(input(dir, ['CLAUDE.md']))
    const text = setup.developerInstructions ?? ''
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(MAX_INSTRUCTIONS_BYTES)
    expect(Buffer.byteLength(text)).toBeGreaterThan(MAX_INSTRUCTIONS_BYTES - 200)
    expect(text.endsWith('\n')).toBe(true)
    expect(setup.notices).toEqual([{ level: 'warning', text: 'The shared CLAUDE.md is larger than 64 KiB; Codex got its first 64 KiB.' }])
  })

  it('a CLAUDE.md of exactly 64 KiB is not cut', () => {
    const dir = claudeDir({ claudeMd: 'a'.repeat(MAX_INSTRUCTIONS_BYTES) })
    const setup = codexSetup(input(dir, ['CLAUDE.md']))
    expect(Buffer.byteLength(setup.developerInstructions ?? '')).toBe(MAX_INSTRUCTIONS_BYTES)
    expect(setup.notices).toEqual([])
  })

  it('a chat gets neither instructions nor skills', () => {
    const dir = claudeDir({ claudeMd: 'be kind\n', skills: true })
    const setup = codexSetup(input(dir, ['CLAUDE.md', 'skills'], { chat: true, profile: null }))
    expect(setup.developerInstructions).toBeNull()
    expect(setup.skillRoots).toEqual([])
    expect(setup.config.project_doc_fallback_filenames).toBeUndefined()
  })
})

describe('codexSetup: MCP servers', () => {
  const stdio = (command: string): Record<string, unknown> => ({ command })

  it('the account wins a name clash with the profile; both sets of servers come', () => {
    const dir = claudeDir()
    const setup = codexSetup(
      input(dir, [], {
        profile: { sharedItems: [], mcpServerNames: ['p'] },
        readMcpServerConfigs: () => ({ p: stdio('from-profile') }),
        readAccountServers: () => ({ p: stdio('from-account'), q: { type: 'http', url: 'https://q/mcp' } })
      })
    )
    expect(setup.config.mcp_servers).toEqual({ p: { command: 'from-account' }, q: { url: 'https://q/mcp' } })
  })

  it('a chat gets the account servers only', () => {
    const dir = claudeDir()
    const setup = codexSetup(input(dir, [], { chat: true, profile: null, readMcpServerConfigs: () => ({ p: stdio('from-profile') }), readAccountServers: () => ({ q: stdio('from-account') }) }))
    expect(setup.config.mcp_servers).toEqual({ q: { command: 'from-account' } })
  })

  it('a corrupt account file gives the notice and no account servers', () => {
    const dir = claudeDir()
    const setup = codexSetup(
      input(dir, [], {
        profile: { sharedItems: [], mcpServerNames: ['p'] },
        readMcpServerConfigs: () => ({ p: stdio('from-profile') }),
        readAccountServers: () => {
          throw new AccountServersCorruptError('is not valid JSON')
        }
      })
    )
    expect(setup.config.mcp_servers).toEqual({ p: { command: 'from-profile' } })
    expect(setup.notices).toHaveLength(1)
    expect(setup.notices[0]).toMatchObject({ level: 'warning' })
    expect(setup.notices[0]?.text.startsWith('The MCP servers added to this account were left out of this session. ')).toBe(true)
  })

  it('a skipped server gives its notice and stays out; no servers means no mcp_servers key', () => {
    const dir = claudeDir()
    const setup = codexSetup(input(dir, [], { readAccountServers: () => ({ s: { type: 'sse', url: 'https://s/sse' } }) }))
    expect(setup.config.mcp_servers).toBeUndefined()
    expect(setup.notices).toEqual([{ level: 'info', text: 'MCP server s uses SSE, which Codex does not support; it was left out.' }])
  })

  it('a selected server that is not found is left out without a notice', () => {
    const dir = claudeDir()
    const setup = codexSetup(input(dir, [], { profile: { sharedItems: [], mcpServerNames: ['gone'] } }))
    expect(setup.config.mcp_servers).toBeUndefined()
  })
})

// ---- the runner hands it over (B2) ----

const account: Account = {
  id: 'x1',
  label: 'Test-Codex',
  configDir: '/tmp/dozer-test/accounts/x1/codex',
  provider: 'codex',
  lastAccountEmail: null,
  lastAuthState: 'logged_in',
  lastAuthCheckedAt: null,
  createdAt: '2026-11-14T10:00:00.000Z',
  deletedAt: null
}
const text = (value: string): UserInput[] => [{ type: 'text', text: value, text_elements: [] }]

function rig(options: { setup?: CodexSetup; script?: Partial<ThreadScript>; summary?: Partial<SessionSummary> } = {}) {
  const summary: SessionSummary = {
    id: 's1', profileId: 'p1', accountId: 'x1', projectPath: '/tmp/project', title: 'T', titleSource: 'first_message', origin: 'dozer', status: 'working',
    waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', codexMode: 'workspace', startedAt: '2026-11-14T10:00:00.000Z', endedAt: null, turns: 0,
    ...options.summary
  }
  const log = { appended: [] as ChatEvent[], notices: [] as Array<{ level: string; text: string }> }
  const host: CodexHost = {
    summary: () => summary,
    append: (event) => void log.appended.push(event),
    turnResult: (event) => void (summary.status = transition(summary.status, event.success ? 'turn_finished' : 'turn_failed')),
    apply: (event) => void (summary.status = transition(summary.status, event)),
    notice: (level, noticeText) => void log.notices.push({ level, text: noticeText }),
    update: (changes) => void Object.assign(summary, changes),
    requestPermission: () => new Promise<PermissionAnswer>(() => undefined),
    authFailed: () => undefined,
    setTitle: () => undefined
  }
  const fakes: Array<{ fake: FakeCodex; threads: ThreadsHandle }> = []
  const runner: CodexRunner = createCodexRunner({
    host,
    account,
    version: '9.9.9',
    ...(options.setup ? { setup: () => options.setup! } : {}),
    connect: () => {
      const fake = createFakeCodex()
      fakes.push({ fake, threads: scriptThreads(fake, options.script) })
      return { transport: fake.transport, stop: async () => fake.end('exit 0') }
    }
  })
  return { runner, log, summary, fakes, first: () => fakes[0]! }
}

const SETUP: CodexSetup = {
  config: { mcp_servers: { fx: { command: 'node', args: ['fx.js'] } }, project_doc_fallback_filenames: ['CLAUDE.md'] },
  developerInstructions: 'be kind\n',
  skillRoots: ['/home/u/.claude/skills'],
  notices: [{ level: 'warning', text: 'The shared CLAUDE.md is larger than 64 KiB; Codex got its first 64 KiB.' }]
}

describe('B2: the runner hands the setup over', () => {
  it('the first send sets the skill roots, then thread/start carries config and developerInstructions', async () => {
    const r = rig({ setup: SETUP })
    await r.runner.send(text('hello'))
    const { fake, threads } = r.first()
    const methods = fake.received.filter((m) => m.kind !== 'response').map((m) => m.method)
    expect(methods).toEqual(['initialize', 'initialized', 'skills/extraRoots/set', 'thread/start', 'turn/start'])
    expect(threads.extraRoots).toEqual([{ extraRoots: ['/home/u/.claude/skills'] }])
    expect(threads.threadStarts[0]).toEqual({
      cwd: '/tmp/project',
      sandbox: 'workspace-write',
      approvalPolicy: 'on-request',
      approvalsReviewer: 'user',
      config: SETUP.config,
      developerInstructions: 'be kind\n'
    })
    await r.runner.close()
  })

  it('a resume carries them too', async () => {
    const r = rig({ setup: SETUP, summary: { codexThreadId: 'thr-1' } })
    await r.runner.send(text('hello'))
    const resume = r.first().threads.threadResumes[0]
    expect(resume).toMatchObject({ threadId: 'thr-1', config: SETUP.config, developerInstructions: 'be kind\n' })
    await r.runner.close()
  })

  it('the notices of the setup are appended once, when the process starts', async () => {
    const r = rig({ setup: SETUP })
    await r.runner.send(text('one'))
    await r.runner.send(text('two'))
    expect(r.log.notices.filter((n) => n.text.startsWith('The shared CLAUDE.md'))).toEqual([{ level: 'warn', text: SETUP.notices[0]!.text }])
    await r.runner.close()
  })

  it('without skill roots there is no extraRoots call; without instructions the field is left out', async () => {
    const r = rig({ setup: { config: {}, developerInstructions: null, skillRoots: [], notices: [] } })
    await r.runner.send(text('hello'))
    const { fake, threads } = r.first()
    expect(fake.received.some((m) => m.method === 'skills/extraRoots/set')).toBe(false)
    expect(threads.threadStarts[0]).toEqual({ cwd: '/tmp/project', sandbox: 'workspace-write', approvalPolicy: 'on-request', approvalsReviewer: 'user' })
    await r.runner.close()
  })

  it('a failing extraRoots call gives the notice and the session goes on', async () => {
    const r = rig({ setup: SETUP, script: { extraRootsError: 'no such folder' } })
    await r.runner.send(text('hello'))
    expect(r.log.notices).toContainEqual({ level: 'warn', text: 'Codex could not load your skills: no such folder.' })
    expect(r.first().threads.turnStarts).toHaveLength(1)
    await r.runner.close()
  })

  it('a runner without a setup works as before', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    expect(r.first().threads.threadStarts[0]).toEqual({ cwd: '/tmp/project', sandbox: 'workspace-write', approvalPolicy: 'on-request', approvalsReviewer: 'user' })
    await r.runner.close()
  })
})

describe('B4.5: a server that needs a login', () => {
  it('a startup status with reauthenticationRequired gives the notice once per server', async () => {
    const r = rig({ setup: SETUP, script: { hold: true } })
    await r.runner.send(text('hello'))
    const { fake } = r.first()
    fake.notify('mcpServer/startupStatus/updated', { threadId: 'thr-1', name: 'fx', status: 'failed', error: 'login needed', failureReason: 'reauthenticationRequired' })
    fake.notify('mcpServer/startupStatus/updated', { threadId: 'thr-1', name: 'fx', status: 'failed', error: 'login needed', failureReason: 'reauthenticationRequired' })
    fake.notify('mcpServer/startupStatus/updated', { threadId: 'thr-1', name: 'codex_apps', status: 'failed', error: null, failureReason: 'reauthenticationRequired' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    const text73 = 'MCP server fx needs a login, which Dozer cannot do for Codex yet; its tools will fail until then.'
    expect(r.log.notices.filter((n) => n.text === text73)).toEqual([{ level: 'info', text: text73 }])
    expect(r.log.notices.some((n) => n.text.includes('codex_apps'))).toBe(false)
    await r.runner.close()
  })
})

describe('the dev fake Codex records the setup and runs an MCP call (smoke support)', () => {
  it('records config, instructions, roots and skill inputs; lists the skills of the roots; mcp-call asks one card', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-codex-devfake-')))
    dirs.push(home)
    const skills = join(home, 'skills')
    mkdirSync(join(skills, 'probe-skill'), { recursive: true })
    writeFileSync(join(skills, 'probe-skill', 'SKILL.md'), '---\nname: probe-skill\ndescription: Says the code word\n---\nSay PINEAPPLE.\n')
    const dev = createDevFakeCodex({ slowMs: 5, env: { DOZER_HOME: home } })
    const permissions: Array<(a: PermissionAnswer) => void> = []
    const summary = { id: 's1', profileId: 'p1', accountId: 'x1', projectPath: '/tmp/project', title: 'T', titleSource: 'first_message', origin: 'dozer', status: 'working', waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', codexMode: 'workspace', startedAt: '2026-11-14T10:00:00.000Z', endedAt: null, turns: 0 } as SessionSummary
    const results: boolean[] = []
    const host: CodexHost = {
      summary: () => summary,
      append: () => undefined,
      turnResult: (event) => {
        results.push(event.success)
        summary.status = transition(summary.status, event.success ? 'turn_finished' : 'turn_failed')
      },
      apply: (event) => void (summary.status = transition(summary.status, event)),
      notice: () => undefined,
      update: (changes) => void Object.assign(summary, changes),
      requestPermission: () => new Promise<PermissionAnswer>((resolve) => void permissions.push(resolve)),
      authFailed: () => undefined,
      setTitle: () => undefined
    }
    const runner = createCodexRunner({ host, account, version: '1', connect: dev.connect, setup: () => ({ config: { mcp_servers: { fx: { command: 'node' } } }, developerInstructions: 'be kind', skillRoots: [skills], notices: [] }) })
    await runner.send(text('mcp-call and $probe-skill'))
    for (let i = 0; i < 200 && permissions.length < 1; i++) await new Promise((resolve) => setTimeout(resolve, 5))
    permissions[0]!({ kind: 'allow_once' } as PermissionAnswer)
    for (let i = 0; i < 200 && results.length === 0; i++) await new Promise((resolve) => setTimeout(resolve, 5))
    expect(results).toEqual([true])
    const list = await runner.skills()
    expect(list.commands.map((c) => [c.name, c.description, c.group])).toEqual([
      ['probe-skill', 'Says the code word', 'Your skills'],
      ['fake-system-skill', 'A skill of Codex itself', 'Codex skills']
    ])
    const recorded = JSON.parse(readFileSync(join(home, 'fake-codex', `setup-${account.id}.json`), 'utf8')) as Record<string, unknown>
    expect(recorded).toMatchObject({ config: { mcp_servers: { fx: { command: 'node' } } }, developerInstructions: 'be kind', extraRoots: [skills] })
    expect(recorded['skillInputs']).toEqual([{ type: 'skill', name: 'probe-skill', path: join(skills, 'probe-skill', 'SKILL.md') }])
    await runner.close()
  })
})

describe('the session manager hands the setup to the runner (B1, B5)', () => {
  const codexAccount = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex' })

  function managerRig(profile: Partial<ReturnType<typeof makeProfile>>, skillsDir: string | null) {
    const source = claudeDir({ claudeMd: 'Say PINEAPPLE\n', skills: skillsDir !== null })
    const threads: ThreadsHandle[] = []
    const h = createHarness([makeProfile({ id: 'px', accountId: 'x1', ...profile })], [codexAccount], {
      setup: { sourceDir: source, prepare: () => '/tmp/x', readJson: () => undefined },
      readMcpServerConfigs: (names) => Object.fromEntries(names.map((n) => [n, { command: `profile-${n}` }])),
      readAccountMcpServers: () => ({ acct: { type: 'http', url: 'https://a/mcp' } }),
      connectCodex: () => {
        const fake = createFakeCodex()
        threads.push(
          scriptThreads(fake, {
            skills: { data: [{ cwd: '/tmp/project', errors: [], skills: [{ name: 'probe-skill', description: 'code word', path: join(source, 'skills', 'probe-skill', 'SKILL.md'), scope: 'user', enabled: true }] }] }
          })
        )
        return { transport: fake.transport, stop: async () => fake.end('exit 0') }
      }
    })
    return { ...h, threads, source }
  }
  const until = async (condition: () => boolean): Promise<void> => {
    for (let i = 0; i < 400 && !condition(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
  }

  it('a session gets the ticked servers, the account servers, CLAUDE.md, the skills root; the menu lists the skills after the first message', async () => {
    const r = managerRig({ sharedItems: ['CLAUDE.md', 'skills'], mcpServerNames: ['fx'] }, 'skills')
    const s = await r.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    await expect(r.manager.commands(s.id, true)).resolves.toEqual({ state: 'ready', commands: [], note: 'Skills appear after the first message.' })
    await r.manager.send(s.id, 'hello')
    await until(() => r.threads[0]?.threadStarts.length === 1)
    expect(r.threads[0]!.threadStarts[0]).toMatchObject({
      developerInstructions: 'Say PINEAPPLE\n',
      config: { mcp_servers: { fx: { command: 'profile-fx' }, acct: { url: 'https://a/mcp' } }, project_doc_fallback_filenames: ['CLAUDE.md'] }
    })
    expect(r.threads[0]!.extraRoots).toEqual([{ extraRoots: [join(r.source, 'skills')] }])
    const list = await r.manager.commands(s.id, false)
    expect(list.commands.map((c) => [c.name, c.group])).toEqual([['probe-skill', 'Your skills']])
    expect(r.emitted.some((e) => e.event === 'sessions:commands-changed')).toBe(true)
  })

  it('without ticks only the account servers come', async () => {
    const r = managerRig({ sharedItems: [], mcpServerNames: [] }, 'skills')
    const s = await r.manager.start({ profileId: 'px', projectPath: '/tmp/project', firstMessage: 'hello' })
    await until(() => r.threads[0]?.threadStarts.length === 1)
    expect(r.threads[0]!.threadStarts[0]).toMatchObject({ config: { mcp_servers: { acct: { url: 'https://a/mcp' } } } })
    expect(r.threads[0]!.threadStarts[0]).not.toHaveProperty('developerInstructions')
    expect(r.threads[0]!.extraRoots).toEqual([])
    expect(s.id).toBeTruthy()
  })

  it('a chat gets the account servers only and no skills menu', async () => {
    const r = managerRig({ sharedItems: ['CLAUDE.md', 'skills'], mcpServerNames: ['fx'] }, 'skills')
    const chat = await r.manager.startChat({ accountId: 'x1', firstMessage: 'hi' })
    await until(() => r.threads[0]?.threadStarts.length === 1)
    expect(r.threads[0]!.threadStarts[0]).toMatchObject({ config: { mcp_servers: { acct: { url: 'https://a/mcp' } } } })
    expect(r.threads[0]!.threadStarts[0]).not.toHaveProperty('developerInstructions')
    expect(r.threads[0]!.extraRoots).toEqual([])
    await expect(r.manager.commands(chat.id, true)).resolves.toEqual({ state: 'ready', commands: [] })
  })
})

describe('FIX 1: the dev fake never writes a secret to disk', () => {
  it('the record keeps names, command, the number of args, the url origin and the env and header keys only', async () => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-codex-redact-')))
    dirs.push(home)
    const dev = createDevFakeCodex({ slowMs: 5, env: { DOZER_HOME: home } })
    const summary = { id: 's1', profileId: 'p1', accountId: 'x1', projectPath: '/tmp/project', title: 'T', titleSource: 'first_message', origin: 'dozer', status: 'working', waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', codexMode: 'workspace', startedAt: '2026-11-14T10:00:00.000Z', endedAt: null, turns: 0 } as SessionSummary
    const host: CodexHost = {
      summary: () => summary,
      append: () => undefined,
      turnResult: (event) => void (summary.status = transition(summary.status, event.success ? 'turn_finished' : 'turn_failed')),
      apply: (event) => void (summary.status = transition(summary.status, event)),
      notice: () => undefined,
      update: (changes) => void Object.assign(summary, changes),
      requestPermission: () => new Promise<PermissionAnswer>(() => undefined),
      authFailed: () => undefined,
      setTitle: () => undefined
    }
    const config = {
      mcp_servers: {
        fx: { command: 'node', args: ['srv', '--api-key', 'SECRET-ARG-1'], env: { API_KEY: 'SECRET-ENV-123' } },
        fxh: { url: 'https://u:SECRET-URL-1@h/mcp?token=SECRET-URL-2', http_headers: { Authorization: 'Bearer SECRET-HDR-456' } },
        bad: { url: 'not a url with SECRET-URL-3' }
      }
    }
    const runner = createCodexRunner({ host, account, version: '1', connect: dev.connect, setup: () => ({ config, developerInstructions: 'be kind', skillRoots: [], notices: [] }) })
    await runner.send(text('hello'))
    await runner.close()
    const file = readFileSync(join(home, 'fake-codex', `setup-${account.id}.json`), 'utf8')
    expect(file).not.toContain('SECRET-ENV-123')
    expect(file).not.toContain('SECRET-HDR-456')
    for (const secret of ['SECRET-ARG-1', 'SECRET-URL-1', 'SECRET-URL-2', 'SECRET-URL-3']) expect(file).not.toContain(secret)
    const recorded = JSON.parse(file) as { config: { mcp_servers: Record<string, unknown> }; developerInstructions: string }
    expect(recorded.config.mcp_servers).toEqual({
      fx: { command: 'node', argsCount: 3, env: { API_KEY: '<redacted>' } },
      fxh: { url: 'https://h', http_headers: { Authorization: '<redacted>' } },
      bad: { url: '<redacted>' }
    })
    expect(recorded.developerInstructions).toBe('be kind')
  })
})

describe('FIX 2 and 3: the login notice', () => {
  const login = (name: string): string => `MCP server ${name} needs a login, which Dozer cannot do for Codex yet; its tools will fail until then.`
  const completed = (server: string, message: string, id: string): Record<string, unknown> => ({
    threadId: 'thr-1',
    turnId: 'turn-1',
    completedAtMs: 2,
    item: { type: 'mcpToolCall', id, server, tool: 't', status: 'failed', arguments: {}, appContext: null, result: null, error: { message } }
  })

  it('an inherited name (constructor, toString) is never a configured server', async () => {
    const r = rig({ setup: SETUP, script: { hold: true } })
    await r.runner.send(text('hello'))
    for (const name of ['constructor', 'toString', '__proto__']) r.first().fake.notify('mcpServer/startupStatus/updated', { threadId: 'thr-1', name, status: 'failed', error: null, failureReason: 'reauthenticationRequired' })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(r.log.notices.filter((n) => n.text.includes('needs a login'))).toEqual([])
    await r.runner.close()
  })

  it('a completed mcpToolCall whose error says Unauthorized gives the notice once for a configured server, none for codex_apps', async () => {
    const r = rig({ setup: SETUP, script: { hold: true } })
    await r.runner.send(text('hello'))
    const { fake } = r.first()
    fake.notify('item/completed', completed('fx', 'Unauthorized', 'm1'))
    fake.notify('item/completed', completed('fx', 'Unauthorized', 'm2'))
    fake.notify('item/completed', completed('codex_apps', 'Unauthorized', 'm3'))
    fake.notify('item/completed', completed('fx', 'timed out', 'm4'))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(r.log.notices.filter((n) => n.text.includes('needs a login'))).toEqual([{ level: 'info', text: login('fx') }])
    await r.runner.close()
  })
})

describe('FIX 5: a Codex session whose profile was deleted', () => {
  it('gets no account servers, no instructions, no skills and the Claude path notice', async () => {
    const codexAccount = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/dozer-test/accounts/x1/codex', provider: 'codex' })
    const source = claudeDir({ claudeMd: 'Say PINEAPPLE\n', skills: true })
    const threads: ThreadsHandle[] = []
    const profiles = [makeProfile({ id: 'px', accountId: 'x1', sharedItems: ['CLAUDE.md', 'skills'], mcpServerNames: ['fx'] })]
    const h = createHarness(profiles, [codexAccount], {
      setup: { sourceDir: source, prepare: () => '/tmp/x', readJson: () => undefined },
      readMcpServerConfigs: (names) => Object.fromEntries(names.map((n) => [n, { command: `profile-${n}` }])),
      readAccountMcpServers: () => ({ acct: { type: 'http', url: 'https://a/mcp' } }),
      connectCodex: () => {
        const fake = createFakeCodex()
        threads.push(scriptThreads(fake))
        return { transport: fake.transport, stop: async () => fake.end('exit 0') }
      }
    })
    const s = await h.manager.start({ profileId: 'px', projectPath: '/tmp/project' })
    profiles.splice(0, profiles.length) // the profile is deleted before the session sends
    await h.manager.send(s.id, 'hello')
    for (let i = 0; i < 400 && threads[0]?.threadStarts.length !== 1; i++) await new Promise((resolve) => setTimeout(resolve, 5))
    expect(threads[0]!.threadStarts[0]).toEqual({ cwd: '/tmp/project', sandbox: 'workspace-write', approvalPolicy: 'on-request', approvalsReviewer: 'user' })
    expect(threads[0]!.extraRoots).toEqual([])
    const notices = h.events(s.id).filter((e) => e.type === 'notice')
    expect(notices).toContainEqual(expect.objectContaining({ level: 'info', text: 'The profile of this session was deleted. It resumes with the account only: no shared skills, agents, commands, memory or MCP servers.' }))
  })
})
