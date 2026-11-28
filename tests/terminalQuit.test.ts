import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { endShellsOnQuit } from '../src/main/terminal/quit'
import { createTerminalService } from '../src/main/terminal/service'
import { createFakeSpawn, makeAccount, makeSummary } from './fakes/fakePty'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

describe('endShellsOnQuit (T22)', () => {
  it('T15: calls endAll once for exit, however often it fires, and does nothing without a service', () => {
    const proc = new EventEmitter()
    const endAll = vi.fn()
    endShellsOnQuit(proc, () => ({ endAll }))
    proc.emit('exit', 0)
    proc.emit('exit', 0)
    expect(endAll).toHaveBeenCalledTimes(1)

    const proc2 = new EventEmitter()
    endShellsOnQuit(proc2, () => null)
    expect(() => proc2.emit('exit', 0)).not.toThrow()
  })

  it('endAll sends SIGHUP to each running shell and leaves exited ones alone', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'claunes-quit-'))
    const { spawn, ptys } = createFakeSpawn()
    const sessions = [makeSummary({ id: 's1', projectPath: dir }), makeSummary({ id: 's2', projectPath: dir })]
    const service = createTerminalService({
      platform: 'darwin',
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
