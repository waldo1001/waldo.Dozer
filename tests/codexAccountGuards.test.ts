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
import { askUsageOnce } from '../src/main/usage/usageRun'
import type { ChatEvent, SessionSummary } from '../src/shared/contracts'
import { FakeCli } from './authFakes'
import { createFakeSdk } from './fakes/fakeSdk'
import { createHarness, makeAccount, makeProfile } from './fakes/sessionsHarness'

// Slice 66a, B7: what a Codex account must never start. Temp folders and fakes only.
const codex = makeAccount({ id: 'x1', label: 'Test-Codex', configDir: '/tmp/claunes-test/accounts/x1/codex', provider: 'codex' })
const claude = makeAccount({ id: 'c1', label: 'Test-Claude', configDir: '/tmp/claunes-test/accounts/c1/claude' })

describe('B7.1: sessions and chats', () => {
  // Slice 68a lifted the two refusals: a Codex account now starts sessions and chats through the Codex runner (tests/codexSessionGuards.test.ts).
  it('start and startChat no longer refuse a Codex account, and still start no Claude process', async () => {
    const h = createHarness([makeProfile({ id: 'p1', accountId: 'x1' })], [codex])
    await expect(h.manager.start({ profileId: 'p1', projectPath: '/tmp/p' })).resolves.toMatchObject({ accountId: 'x1' })
    await expect(h.manager.startChat({ accountId: 'x1' })).resolves.toMatchObject({ accountId: 'x1' })
    expect(h.runs).toHaveLength(0)
  })

  it('a Claude account next to it still starts', async () => {
    const h = createHarness([makeProfile({ id: 'p1', accountId: 'c1' })], [claude])
    await h.manager.start({ profileId: 'p1', projectPath: '/tmp/p', firstMessage: 'hello' })
    expect(h.runs).toHaveLength(1)
  })
})

describe('B7.2: handover targets', () => {
  it('lists only the Claude account', () => {
    const accounts = [makeAccount({ id: 'c2', label: 'Test-Claude-2' }), codex]
    const profiles = [makeProfile({ id: 'pc', name: 'On Claude', accountId: 'c2' }), makeProfile({ id: 'px', name: 'On Codex', accountId: 'x1' })]
    expect(handoverTargets(profiles, accounts, 'other')).toEqual([{ profileId: 'pc', accountId: 'c2' }])
    expect(chatHandoverTargets(accounts, 'other')).toEqual(['c2'])
  })
})

describe('B7.3: usage', () => {
  it('askUsageOnce on a Codex account fails at once and starts nothing', async () => {
    const { client, runs } = createFakeSdk()
    const root = mkdtempSync(join(tmpdir(), 'claunes-guards-run-'))
    try {
      const outcome = await askUsageOnce(
        { sdk: client, claudePath: '/opt/claude', getAccount: (id) => (id === 'x1' ? codex : undefined), runFiles: createRunFiles({ root }), cwd: () => '/fixture/chat-cwd' },
        'x1'
      )
      expect(outcome).toEqual({ kind: 'failed' })
      expect(runs).toHaveLength(0)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

describe('B7.4: plugins', () => {
  it('a plugin command on a Codex account is refused and claude never runs', async () => {
    const cli = new FakeCli()
    const service = createAccountPlugins({ cli, base: { PATH: '/usr/bin', HOME: '/home/x' }, neutralCwd: join(tmpdir(), 'claunes-guards-plugin-cwd') })
    await expect(service.available(codex)).rejects.toThrow('Plugins are not available for Codex accounts.')
    await expect(service.install(codex, 'p@m')).rejects.toThrow('Plugins are not available for Codex accounts.')
    expect(cli.runs).toHaveLength(0)
    expect(cli.starts).toHaveLength(0)
  })
})

describe('B7.5: the archive', () => {
  // Slice 77a (decision 808): a Codex home is an archive root with its own layout (rollouts and pictures only, tests/codexArchiveCopy.test.ts).
  it('has the root of a Claude account and, since slice 77a, the Codex root with its own layout', () => {
    const roots = archiveRoots({ CLAUNES_HOME: '/tmp/claunes-test' }, () => [claude, codex])
    expect(roots.map((r) => r.profileId)).toEqual(['c1', 'x1'])
    expect(roots.map((r) => r.layout)).toEqual([undefined, 'codex'])
  })
})

describe('B7.6: the file panel and ~/.codex', () => {
  let root: string
  let home: string
  let project: string
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-guards-files-')))
    home = join(root, 'home')
    project = join(root, 'proj')
    for (const dir of [join(home, '.codex'), join(home, 'notes'), project, join(root, 'claunes')]) mkdirSync(dir, { recursive: true })
    writeFileSync(join(home, '.codex', 'auth.json'), 'CODEX-TOKEN\n')
    writeFileSync(join(home, '.codex', 'config.toml'), 'model = "x"\n')
    writeFileSync(join(home, 'notes', 'a.txt'), 'plain\n')
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const mention = (...paths: string[]): ChatEvent => ({
    type: 'assistant_message',
    messageId: 'm',
    blocks: [{ type: 'text', text: paths.map((p) => `see \`${p}\``).join(' and ') }],
    model: 'm',
    at: '2026-11-13T00:00:00.000Z'
  })

  it('refuses every file of ~/.codex and still opens a sibling', async () => {
    const paths = [join(home, '.codex', 'auth.json'), join(home, '.codex', 'config.toml'), join(home, 'notes', 'a.txt')]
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
