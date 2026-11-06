import type { McpServerStatus, SlashCommand } from '@anthropic-ai/claude-agent-sdk'
import { describe, expect, it } from 'vitest'
import type { CommandRow } from '../src/shared/contracts'
import { COMMAND_LIST_TIMEOUT_MS, runCommandList, type CommandListDeps } from '../src/main/sessions/commandList'

// Slice 42a, B4: the list-only run, against a fake handle with a fake `sleep` and `now`.
const list = (n: number): SlashCommand[] => Array.from({ length: n }, (_, i) => ({ name: `c${i}`, description: '', argumentHint: '' }))
const status = (value: string): McpServerStatus[] => [{ name: 'fx', status: value, source: 'user' } as unknown as McpServerStatus]

type Step<T> = T | Error | 'never'

function setup(opts: { lists: Step<SlashCommand[]>[]; statuses?: McpServerStatus[][] }) {
  let clock = 0
  const timeouts: Array<() => void> = []
  const seen = { rows: [] as CommandRow[][], failed: [] as string[], close: 0, cleanup: 0, supported: 0, mcp: 0 }
  const lists = [...opts.lists]
  const statuses = [...(opts.statuses ?? [])]
  const deps: CommandListDeps = {
    run: {
      supportedCommands: async () => {
        seen.supported++
        const next = lists.shift() ?? []
        if (next === 'never') return new Promise<SlashCommand[]>(() => {})
        if (next instanceof Error) throw next
        return next
      },
      mcpServerStatus: async () => {
        seen.mcp++
        return statuses.length > 1 ? statuses.shift()! : (statuses[0] ?? [])
      },
      close: () => {
        seen.close++
      }
    },
    onRows: (rows) => seen.rows.push(rows),
    onFailed: (reason) => seen.failed.push(reason),
    // The 500 ms poll advances the clock at once; any other wait is the whole-run limit and fires only when the test says so.
    sleep: (ms) => {
      if (ms === 500) {
        clock += 500
        return Promise.resolve()
      }
      return new Promise<void>((resolve) => {
        timeouts.push(() => {
          clock += ms
          resolve()
        })
      })
    },
    now: () => clock,
    cleanup: () => {
      seen.cleanup++
    }
  }
  return { deps, seen, fireTimeout: () => timeouts.forEach((fire) => fire()), advance: (ms: number) => (clock += ms) }
}

describe('runCommandList (B4)', () => {
  it('T13: reads the list, polls until no server is pending, reads again: two onRows (46 then 47), close and cleanup once', async () => {
    const t = setup({ lists: [list(46), list(47)], statuses: [status('pending'), status('pending'), status('connected')] })
    await runCommandList(t.deps)
    expect(t.seen.rows.map((r) => r.length)).toEqual([46, 47])
    expect(t.seen.mcp).toBe(3)
    expect(t.seen.failed).toEqual([])
    expect(t.seen.close).toBe(1)
    expect(t.seen.cleanup).toBe(1)
  })

  it('T14: the first read rejects: onFailed with the reason, no onRows, close and cleanup still once', async () => {
    const t = setup({ lists: [new Error('boom')] })
    await runCommandList(t.deps)
    expect(t.seen.failed).toHaveLength(1)
    expect(t.seen.failed[0]).toContain('boom')
    expect(t.seen.rows).toEqual([])
    expect(t.seen.close).toBe(1)
    expect(t.seen.cleanup).toBe(1)
  })

  it('T15: the second read rejects: the first rows stay, no onFailed', async () => {
    const t = setup({ lists: [list(3), new Error('late')], statuses: [status('connected')] })
    await runCommandList(t.deps)
    expect(t.seen.rows.map((r) => r.length)).toEqual([3])
    expect(t.seen.failed).toEqual([])
    expect(t.seen.close).toBe(1)
  })

  it('T16: a server that stays pending ends the loop at 45,000 ms; the second read still runs', async () => {
    const t = setup({ lists: [list(1), list(2)], statuses: [status('pending')] })
    await runCommandList(t.deps)
    expect(COMMAND_LIST_TIMEOUT_MS).toBe(45_000)
    expect(t.seen.rows.map((r) => r.length)).toEqual([1, 2])
    expect(t.seen.mcp).toBeGreaterThan(10)
    expect(t.seen.supported).toBe(2)
    expect(t.seen.close).toBe(1)
    expect(t.seen.failed).toEqual([])
  })

  it('T17: a first read that never answers fails when the limit passes; cleanup once', async () => {
    const t = setup({ lists: ['never'] })
    const done = runCommandList(t.deps)
    await new Promise((resolve) => setTimeout(resolve, 0))
    t.fireTimeout()
    await done
    expect(t.seen.failed).toHaveLength(1)
    expect(t.seen.rows).toEqual([])
    expect(t.seen.close).toBe(1)
    expect(t.seen.cleanup).toBe(1)
  })

  it('maps the rows through toCommandRows (the hide list applies)', async () => {
    const t = setup({ lists: [[{ name: 'model', description: 'x', argumentHint: '', builtin: true }, { name: 'compact', description: 'y', argumentHint: '', builtin: true }], []], statuses: [status('connected')] })
    await runCommandList(t.deps)
    expect(t.seen.rows[0]!.map((r) => r.name)).toEqual(['compact'])
  })
})
