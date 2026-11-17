import * as nodeFs from 'node:fs'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { archiveRoots } from '../src/main/archive/copy/roots'
import { createFilesService } from '../src/main/files/service'
import { chatHandoverTargets, handoverTargets } from '../src/main/handover/targets'
import { createAccountPlugins } from '../src/main/plugins/accountPlugins'
import { createRunFiles } from '../src/main/setups/runFiles'
import { buildShellEnv } from '../src/main/terminal/shellEnv'
import { askUsageOnce } from '../src/main/usage/usageRun'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { FakeCli } from './authFakes'
import { createFakeSdk } from './fakes/fakeSdk'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 70a, B7: what a Copilot account must never start. Temp folders and fakes only.
const copilot = makeAccount({ id: 'k1', label: 'Test-Copilot', configDir: '/tmp/claunes-test/accounts/k1/copilot', provider: 'copilot', lastAuthState: 'logged_in' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/claunes-test/accounts/c1/claude', lastAuthState: 'logged_in' })

describe('B7.1: sessions and chats', () => {
  it('start and startChat no longer refuse a Copilot account (slice 74a, B1): they start the Copilot runner and no Claude process', async () => {
    const h = createHarness([makeProfile({ id: 'p1', accountId: 'k1' })], [copilot], { openCopilot: () => { throw new Error('not reached by this test') } })
    await expect(h.manager.start({ profileId: 'p1', projectPath: '/tmp/p' })).resolves.toMatchObject({ accountId: 'k1', copilotMode: 'ask' })
    await expect(h.manager.startChat({ accountId: 'k1' })).resolves.toMatchObject({ accountId: 'k1' })
    expect(h.runs).toHaveLength(0)
  })

  it('a Claude account next to it still starts', async () => {
    const h = createHarness([makeProfile({ id: 'p1', accountId: 'c1' })], [claude, copilot])
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/p', firstMessage: 'hello' })
    expect(h.runs).toHaveLength(1)
  })

  it('chatModels and modelsFor start no Claude process; without a Copilot opener they answer the fallback note (slice 74b, B10.1)', async () => {
    const h = createHarness([makeProfile({ id: 'p1', accountId: 'k1' })], [copilot])
    expect(await h.manager.chatModels('k1')).toEqual({ models: [], source: 'fallback', note: 'Copilot default (the model list could not be read)' })
    expect(await h.manager.modelsFor('p1')).toEqual({ models: [], source: 'fallback', note: 'Copilot default (the model list could not be read)' })
    expect(h.runs).toHaveLength(0)
  })
})

describe('B7.2: handover targets', () => {
  it('lists only the Claude account', () => {
    const accounts = [makeAccount({ id: 'c2', label: 'Test-Claude-2', lastAuthState: 'logged_in' }), copilot]
    const profiles = [makeProfile({ id: 'pc', name: 'On Claude', accountId: 'c2' }), makeProfile({ id: 'pk', name: 'On Copilot', accountId: 'k1' })]
    expect(handoverTargets(profiles, accounts, 'other')).toEqual([{ profileId: 'pc', accountId: 'c2' }])
    expect(chatHandoverTargets(accounts, 'other')).toEqual(['c2'])
  })
})

describe('B7.3 to B7.5: usage, plugins, archive', () => {
  it('askUsageOnce on a Copilot account fails at once and starts nothing', async () => {
    const { client, runs } = createFakeSdk()
    const root = mkdtempSync(join(tmpdir(), 'claunes-copilot-guards-run-'))
    try {
      const outcome = await askUsageOnce(
        { sdk: client, claudePath: '/opt/claude', getAccount: (id) => (id === 'k1' ? copilot : undefined), runFiles: createRunFiles({ root }), cwd: () => '/fixture/chat-cwd' },
        'k1'
      )
      expect(outcome).toEqual({ kind: 'failed' })
      expect(runs).toHaveLength(0)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('a plugin command on a Copilot account is refused and claude never runs', async () => {
    const cli = new FakeCli()
    const service = createAccountPlugins({ cli, base: { PATH: '/usr/bin', HOME: '/home/x' }, neutralCwd: join(tmpdir(), 'claunes-copilot-guards-plugin-cwd') })
    await expect(service.available(copilot)).rejects.toThrow('Plugins are not available for Copilot accounts.')
    await expect(service.install(copilot, 'p@m')).rejects.toThrow('Plugins are not available for Copilot accounts.')
    expect(() => service.plugins(copilot)).toThrow('Plugins are not available for Copilot accounts.')
    expect(() => service.marketplaces(copilot)).toThrow('Plugins are not available for Copilot accounts.')
    expect(cli.runs).toHaveLength(0)
    expect(cli.starts).toHaveLength(0)
  })

  // Slice 80a: a Copilot home became a root too (decision 667 narrowed again), with its own layout.
  it('the archive has the root of a Claude account, the Copilot root (layout copilot) and the Codex root', () => {
    const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
    const roots = archiveRoots({ CLAUNES_HOME: '/tmp/claunes-test' }, () => [claude, copilot, codex])
    expect(roots.map((r) => r.profileId)).toEqual(['c1', copilot.id, 'x1'])
    expect(roots.find((r) => r.configDir === copilot.configDir)).toEqual({ profileId: copilot.id, configDir: copilot.configDir, layout: 'copilot' })
  })
})

describe('B7.6: the file panel and ~/.copilot, ~/.config/gh', () => {
  let root: string
  let home: string
  let project: string
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-copilot-guards-files-')))
    home = join(root, 'home')
    project = join(root, 'proj')
    for (const dir of [join(home, '.copilot'), join(home, '.config', 'gh'), join(home, 'notes'), project, join(root, 'claunes')]) mkdirSync(dir, { recursive: true })
    writeFileSync(join(home, '.copilot', 'config.json'), 'COPILOT-TOKEN\n')
    writeFileSync(join(home, '.config', 'gh', 'hosts.yml'), 'GH-TOKEN\n')
    writeFileSync(join(home, 'notes', 'a.txt'), 'plain\n')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const mention = (...paths: string[]): ChatEvent => ({
    type: 'assistant_message',
    messageId: 'm',
    blocks: [{ type: 'text', text: paths.map((p) => `see \`${p}\``).join(' and ') }],
    model: 'm',
    at: '2026-11-15T00:00:00.000Z'
  })

  it('refuses both and still opens a sibling', async () => {
    const paths = [join(home, '.copilot', 'config.json'), join(home, '.config', 'gh', 'hosts.yml'), join(home, 'notes', 'a.txt')]
    const svc = createFilesService({
      manager: { list: () => [{ id: 's1', projectPath: project } as SessionSummary], loadEvents: async () => [mention(...paths)] },
      accounts: () => [],
      home,
      claunesHome: join(root, 'claunes'),
      shell: { openPath: async () => '', showItemInFolder: () => undefined },
      fs: nodeFs,
      watch: () => ({ close: () => undefined }),
      emit: () => undefined
    })
    await expect(svc.read('s1', paths[0]!)).rejects.toThrow('not part of this session')
    await expect(svc.read('s1', paths[1]!)).rejects.toThrow('not part of this session')
    const ok = await svc.read('s1', paths[2]!)
    expect(JSON.stringify(ok)).toContain('plain')
  })
})

describe('B7.8: the Terminal shell', () => {
  it('is no longer refused (slice 74b, B11.3): a Copilot account gets the Copilot env, never a CLAUDE_CONFIG_DIR of its own folder', () => {
    const home = mkdtempSync(join(tmpdir(), 'claunes-copilot-guards-shell-'))
    try {
      const folder = join(home, 'accounts', 'k1', 'copilot')
      mkdirSync(folder, { recursive: true })
      const env = buildShellEnv({ base: { PATH: '/usr/bin', HOME: '/home/x', CLAUNES_HOME: home }, configDir: folder, initDir: join(home, 'init'), shellName: 'zsh', provider: 'copilot' })
      expect(env['COPILOT_HOME']).toBe(folder)
      expect(env['CLAUDE_CONFIG_DIR']).toBe('/dev/null/claunes-copilot-terminal')
      expect(Object.values(env)).not.toContain(folder.replace(/copilot$/, 'claude'))
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
