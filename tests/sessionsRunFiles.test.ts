import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { generateTitle } from '../src/main/overview/titles'
import { secretsInArgv } from '../src/main/setups/argv'
import { createRunFiles } from '../src/main/setups/runFiles'
import { resultSuccess, systemInit, createFakeSdk, assistantText } from './fakes/fakeSdk'
import { TEST_SOURCE_DIR, createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'

// Decision 80: settings and MCP configs reach the claude process as files, never as arguments, and the files go with the process.
const SECRETS = ['FAKE-SECRET-ENV', 'FAKE-SECRET-HEADER', 'FAKE-SECRET-SETTINGS']

function secretHarness(over: Parameters<typeof makeProfile>[0] = {}) {
  const h = createHarness([makeProfile({ sharedItems: ['settings.json'], mcpServerNames: ['atlassian', 'remote'], telemetryEnabled: false, ...over })])
  h.mcp['atlassian'] = { type: 'stdio', command: 'npx', env: { JIRA_TOKEN: SECRETS[0] } }
  h.mcp['remote'] = { type: 'http', url: 'https://example.invalid/mcp', headers: { Authorization: `Bearer ${SECRETS[1]}` } }
  h.files[`${TEST_SOURCE_DIR}/settings.json`] = { env: { SOME_TOKEN: SECRETS[2] } }
  return h
}
const start = (h: ReturnType<typeof createHarness>, over: Record<string, unknown> = {}) => h.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hello', ...over })

describe('a session start', () => {
  it('passes paths, not secrets: no secret in the arguments, the files hold the content, the telemetry override is there', async () => {
    const h = secretHarness()
    const s = await start(h)
    const o = h.runs[0]!.options
    expect(secretsInArgv(o, SECRETS)).toEqual([])
    expect(o.settings).toBe(join(h.runRoot, s.id, 'settings.json'))
    expect(o.extraArgs).toEqual({ 'mcp-config': join(h.runRoot, s.id, 'mcp.json') })
    expect(o.mcpServers).toBeUndefined()
    expect(h.runFile(s.id, 'settings.json')).toEqual({ env: { SOME_TOKEN: SECRETS[2], CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    expect(h.runFile(s.id, 'mcp.json')).toEqual({ mcpServers: { atlassian: h.mcp['atlassian'], remote: h.mcp['remote'] } })
    if (process.platform !== 'win32') expect(statSync(join(h.runRoot, s.id)).mode & 0o777).toBe(0o700) // Unix file modes do not exist on Windows
    if (process.platform !== 'win32') expect(statSync(join(h.runRoot, s.id, 'settings.json')).mode & 0o777).toBe(0o600) // Unix file modes do not exist on Windows
    if (process.platform !== 'win32') expect(statSync(join(h.runRoot, s.id, 'mcp.json')).mode & 0o777).toBe(0o600) // Unix file modes do not exist on Windows
  })

  it('the bare resume of a session whose profile is gone keeps the telemetry override off the command line too', async () => {
    const h = secretHarness()
    h.repository.upsert({
      id: 'old-1', profileId: 'gone', accountId: 'a1', projectPath: '/tmp/project', title: 'Old', titleSource: 'first_message', origin: 'claunes', status: 'interrupted',
      waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', startedAt: '2026-11-05T09:00:00.000Z', endedAt: null, turns: 1
    })
    await h.manager.send('old-1', 'continue')
    const o = h.runs[0]!.options
    expect(o.settings).toBe(join(h.runRoot, 'old-1', 'settings.json'))
    expect(h.runFile('old-1', 'settings.json')).toEqual({ env: { CLAUDE_CODE_ENABLE_TELEMETRY: '0' } })
    expect(secretsInArgv(o, SECRETS)).toEqual([])
  })
})

describe('the files are removed when the process ends', () => {
  it('when the stream ends (the process exited)', async () => {
    const h = secretHarness()
    const s = await start(h)
    expect(existsSync(join(h.runRoot, s.id))).toBe(true)
    h.runs[0]!.emit(systemInit('t'))
    h.runs[0]!.emit(resultSuccess('t'))
    h.runs[0]!.end()
    await flush()
    await flush()
    expect(existsSync(join(h.runRoot, s.id))).toBe(false)
  })

  it('when the app quits and closes the runs', async () => {
    const h = secretHarness()
    const s = await start(h)
    await h.manager.quitAll()
    expect(h.runs[0]!.closed).toBe(true)
    expect(existsSync(join(h.runRoot, s.id))).toBe(false)
  })

  it('when the SDK cannot start the process (nothing will read them)', async () => {
    const h = secretHarness()
    const failing = createHarnessWithFailingSdk()
    await expect(failing.manager.start({ profileId: 'p1', projectPath: '/tmp/project', firstMessage: 'hello' })).rejects.toThrow(/spawn failed/)
    expect(existsSync(failing.runRoot) ? readdirSync(failing.runRoot) : []).toEqual([])
    expect(h.runs).toHaveLength(0)
  })

  it('a closed run that ends later does not delete the files of the run that replaced it', async () => {
    const h = secretHarness()
    const s = await start(h)
    await h.manager.quitAll() // closes run 0
    await h.manager.send(s.id, 'again') // a resume starts run 1 and writes the files again
    expect(h.runs).toHaveLength(2)
    h.runs[0]!.end() // the old stream finishes only now
    await flush()
    await flush()
    expect(h.runFile(s.id, 'settings.json')).toBeDefined()
    expect(existsSync(join(h.runRoot, s.id, 'mcp.json'))).toBe(true)
  })
})

describe('the title run', () => {
  const base = (sdk: ReturnType<typeof createFakeSdk>['client'], runFiles = createRunFiles({ root: join(mkdtempSync(join(tmpdir(), 'claunes-title-run-')), 'run') })) => ({
    sdk, profile: makeProfile({ telemetryEnabled: false }), account: makeAccount(), claudePath: '/opt/claude', projectPath: '/work/p', loginShellPath: async () => '/usr/bin', runFiles
  })

  it('gets its telemetry override as a file path, and the file is gone afterwards', async () => {
    const root = join(mkdtempSync(join(tmpdir(), 'claunes-title-run-')), 'run')
    const { client, runs } = createFakeSdk()
    const pending = generateTitle(base(client, createRunFiles({ root })), 'Fix the build', 'Done.')
    await vi.waitFor(() => expect(runs).toHaveLength(1))
    const options = runs[0]!.options
    expect(typeof options.settings).toBe('string')
    expect(String(options.settings).startsWith(root)).toBe(true)
    expect(existsSync(String(options.settings))).toBe(true)
    runs[0]!.emit(assistantText('t', 'A title'))
    runs[0]!.emit(resultSuccess('t'))
    expect(await pending).toBe('A title')
    expect(existsSync(String(options.settings))).toBe(false)
    expect(readdirSync(root)).toEqual([])
  })

  it('cleans up when the SDK throws', async () => {
    const root = join(mkdtempSync(join(tmpdir(), 'claunes-title-run-')), 'run')
    const throwing = { start: () => { throw new Error('spawn failed') } }
    expect(await generateTitle(base(throwing, createRunFiles({ root })), 'a', 'b')).toBeNull()
    expect(existsSync(root) ? readdirSync(root) : []).toEqual([])
  })
})

function createHarnessWithFailingSdk() {
  const h = secretHarness()
  const failing = { start: () => { throw new Error('spawn failed') } }
  // Same deps as the harness, but a client that fails to start.
  const manager = new (h.manager.constructor as new (deps: unknown) => typeof h.manager)({
    sdk: failing,
    getProfile: () => makeProfile({ sharedItems: ['settings.json'], mcpServerNames: ['atlassian'], telemetryEnabled: false }),
    ...h.deps,
    runFiles: createRunFiles({ root: h.runRoot }),
    repository: h.repository,
    emit: () => undefined,
    claudePath: '/opt/test/claude'
  })
  return { manager, runRoot: h.runRoot }
}
