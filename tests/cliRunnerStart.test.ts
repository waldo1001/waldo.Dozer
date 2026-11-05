import { beforeEach, describe, expect, it, vi } from 'vitest'

const spawn = vi.fn(() => ({ fake: true }))
vi.mock('node:child_process', async (importOriginal) => ({ ...(await importOriginal<typeof import('node:child_process')>()), spawn }))

describe('cliRunner.start', () => {
  beforeEach(() => spawn.mockClear())

  it('spawns with a stdin pipe so a pasted login code can reach the process', async () => {
    const { cliRunner } = await import('../src/main/platform/cli')
    cliRunner.start(['auth', 'login', '--claudeai'], { A: 'b' })
    expect(spawn).toHaveBeenCalledTimes(1)
    const call = spawn.mock.calls[0] as unknown as [string, string[], { stdio: string[]; env: Record<string, string> }]
    expect(call[1]).toEqual(['auth', 'login', '--claudeai'])
    expect(call[2].stdio).toEqual(['pipe', 'pipe', 'pipe'])
    expect(call[2].env).toEqual({ A: 'b' })
  })
})
