import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { HANDOVER_CHECK_IDS, eventsFileFacts, liveModeConflict, syntheticHandoverBody } from '../scripts/probe-copilot-handover'

// Slice 84a, B8: the pure parts of the handover probe. The live run (--live-handover) is waldo's (M1, decision 114); nothing here starts a runtime.
describe('probe-copilot-handover: HANDOVER_CHECK_IDS', () => {
  it('is H-1, H-2, H-3', () => {
    expect([...HANDOVER_CHECK_IDS]).toEqual(['H-1', 'H-2', 'H-3'])
  })
})

describe('probe-copilot-handover: liveModeConflict', () => {
  it('--live-handover with --live-sessions (or any other live flag) is a conflict: usage line, exit 2', () => {
    expect(liveModeConflict(['--live-handover', '--live-sessions', '/tmp/s'])).toBe(true)
    expect(liveModeConflict(['--live', '--live-handover', '/tmp/s'])).toBe(true)
    expect(liveModeConflict(['--live-setup', '--live-handover', '/tmp/s'])).toBe(true)
  })

  it('one live flag, or none, is not a conflict', () => {
    expect(liveModeConflict(['--live-handover', '/tmp/s'])).toBe(false)
    expect(liveModeConflict(['--live-sessions', '/tmp/s'])).toBe(false)
    expect(liveModeConflict(['/tmp/s'])).toBe(false)
  })
})

describe('probe-copilot-handover: syntheticHandoverBody (H-2)', () => {
  it('holds the code word in the first user message and fills the 120,000-character budget without leaving anything out', () => {
    const { body, entries } = syntheticHandoverBody()
    expect(body).toContain('PLOVER')
    expect(entries.startsWith('You:\n')).toBe(true)
    expect(entries.split('\n\n')[0]).toContain('PLOVER')
    expect(entries.length).toBeGreaterThan(110_000)
    expect(entries.length).toBeLessThanOrEqual(120_000)
    expect(body).not.toContain('earlier entries left out')
  })
})

describe('probe-copilot-handover: eventsFileFacts (H-1, H-3)', () => {
  const line = (type: string, data: Record<string, unknown>, extra: Record<string, unknown> = {}): string => JSON.stringify({ id: 'e', parentId: null, timestamp: '2026-11-17T10:00:00.000Z', type, data, ...extra })

  it('counts lines, tells the unparsable ones and finds the first user message content', () => {
    const text = [
      line('session.start', {}),
      line('user.message', { content: 'Reply with the code word only.', transformedContent: 'HERON ...' }),
      line('assistant.message_delta', { deltaContent: 'x' }, { ephemeral: true }),
      '',
      line('session.idle', {}, { ephemeral: true }),
      'not json at all'
    ].join('\n')
    expect(eventsFileFacts(text)).toEqual({ lines: 5, unparsable: 1, firstUserContent: 'Reply with the code word only.' })
  })

  it('a file with no user message has none', () => {
    expect(eventsFileFacts(line('session.start', {}))).toEqual({ lines: 1, unparsable: 0, firstUserContent: null })
  })
})

describe('probe-copilot --live-handover refuses a wrong command line before anything is created', () => {
  // The probe is bundled like waldo runs it (into out/, gitignored) and started with argument errors that are checked before the in-session
  // refusal and before the scratch tree: nothing is created, no login is touched, no runtime starts.
  const USAGE = 'usage: node out/probe/copilot.cjs [--live | --live-sessions [--only S-1,S-3] | --live-setup [--only C-1,C-3]] <scratch folder under /tmp>\n       node out/probe/copilot.cjs --live-handover <scratch folder under /tmp>'
  const bundle = join(process.cwd(), 'out', 'probe', `test-copilot-handover-${process.pid}.cjs`)
  let tmp: string
  const run = (...args: string[]) => spawnSync(process.execPath, [bundle, ...args, tmp], { cwd: tmp, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, encoding: 'utf8', timeout: 30_000 })

  beforeAll(() => {
    tmp = mkdtempSync(join(tmpdir(), 'claunes-copilot-handover-test-'))
    mkdirSync(join(process.cwd(), 'out', 'probe'), { recursive: true })
    // The JS entry of rolldown, run by node: the .bin shim is a .cmd on Windows, which spawnSync cannot start without a shell.
    const built = spawnSync(process.execPath, [join(process.cwd(), 'node_modules', 'rolldown', 'bin', 'cli.mjs'), 'scripts/probe-copilot.ts', '--platform', 'node', '--format', 'cjs', '--file', bundle, '--no-codeSplitting'], { encoding: 'utf8' })
    expect(built.status).toBe(0)
  }, 120_000)
  afterAll(() => {
    rmSync(bundle, { force: true })
    rmSync(tmp, { recursive: true, force: true })
  })

  it('--live-handover with --live-sessions exits 2 with the usage line and creates nothing', () => {
    const out = run('--live-handover', '--live-sessions')
    expect(out.status).toBe(2)
    expect(out.stderr).toContain(USAGE)
    expect(readdirSync(tmp)).toEqual([])
  })

  it('--live-handover with --live-setup exits 2, and --live-handover takes no --only', () => {
    expect(run('--live-handover', '--live-setup').status).toBe(2)
    const out = run('--live-handover', '--only', 'H-1')
    expect(out.status).toBe(2)
    expect(out.stderr).toContain(USAGE)
    expect(readdirSync(tmp)).toEqual([])
  })
})
