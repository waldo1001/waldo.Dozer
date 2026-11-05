import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { endShellsOnQuit } from '../src/main/terminal/quit'
import { createTerminalService } from '../src/main/terminal/service'
import { createFakeSpawn, makeAccount, makeSummary } from './fakes/fakePty'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

describe('endShellsOnQuit (T22)', () => {
  it('calls endAll once for will-quit and exit, and does nothing without a service', () => {
    const app = new EventEmitter()
    const proc = new EventEmitter()
    const endAll = vi.fn()
    endShellsOnQuit(app, proc, () => ({ endAll }))
    app.emit('will-quit')
    proc.emit('exit', 0)
    expect(endAll).toHaveBeenCalledTimes(1)

    const app2 = new EventEmitter()
    endShellsOnQuit(app2, new EventEmitter(), () => null)
    expect(() => app2.emit('will-quit')).not.toThrow()
  })

  it('endAll sends SIGHUP to each running shell and leaves exited ones alone', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-quit-'))
    const { spawn, ptys } = createFakeSpawn()
    const sessions = [makeSummary({ id: 's1', projectPath: dir }), makeSummary({ id: 's2', projectPath: dir })]
    const service = createTerminalService({
      spawnPty: spawn,
      sessions: () => sessions,
      profileAccountId: () => 'a1',
      getAccount: () => makeAccount(join(dir, 'acc')),
      loginShellPath: async () => undefined,
      base: { HOME: dir, SHELL: '/bin/zsh', PATH: '/usr/bin' },
      initDir: join(dir, 'init'),
      emit: () => undefined
    })
    await service.attach('s1')
    await service.attach('s2')
    ptys[1]!.exit(0)
    service.endAll()
    expect(ptys[0]!.kills).toEqual(['SIGHUP'])
    expect(ptys[1]!.kills).toEqual([])
  })
})
