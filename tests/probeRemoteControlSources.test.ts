import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRunFiles } from '../src/main/setups/runFiles'
import { parseArgs, ROUTES, routeOptions, type RouteName } from '../scripts/probe-remote-control-core'
import { run } from '../scripts/probe-remote-control'

// Slice 151d: the probe's routes see what a session sees (setting sources project and local) and gain the route `local-false`.
describe('probe-remote-control setting sources and local-false (slice 151d)', () => {
  let tmp: string
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-probe-rc-src-test-')))
  })
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  const build = (route: RouteName): ReturnType<typeof routeOptions> => {
    const runFiles = createRunFiles({ root: join(tmp, 'run') })
    return routeOptions(route, { scratch: tmp, configDir: join(tmp, 'config'), runFiles, env: { HOME: tmp } })
  }
  const quiet = (): { logs: string[]; errs: string[]; restore: () => void } => {
    const logs: string[] = []
    const errs: string[] = []
    const l = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.join(' ')))
    const e = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void errs.push(a.join(' ')))
    return { logs, errs, restore: () => (l.mockRestore(), e.mockRestore()) }
  }

  it('1. every one of the five routes has the settingSources of a real session', () => {
    expect([...ROUTES]).toHaveLength(5)
    for (const route of ROUTES) expect(build(route).settingSources, route).toEqual(['project', 'local'])
  })

  it('2. local-false writes <scratch>/.claude/settings.local.json with remoteControlAtStartup false and passes no settings or extraArgs', () => {
    const options = build('local-false')
    const file = join(tmp, '.claude', 'settings.local.json')
    expect(existsSync(file)).toBe(true)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ remoteControlAtStartup: false })
    expect(options.settings).toBeUndefined()
    expect(options.extraArgs).toBeUndefined()
  })

  it('3. setting, flag, plain and disabled write no <scratch>/.claude folder', () => {
    for (const route of ['setting', 'flag', 'plain', 'disabled'] as const) {
      build(route)
      expect(existsSync(join(tmp, '.claude')), route).toBe(false)
    }
  })

  it('4. ROUTES has five entries in order, parseArgs reads local-false, a bad route lists all five', () => {
    expect([...ROUTES]).toEqual(['setting', 'flag', 'plain', 'disabled', 'local-false'])
    expect(parseArgs(['--live', tmp, '--route', 'local-false'])).toMatchObject({ mode: 'live', scratch: tmp, route: 'local-false' })
    const bad = parseArgs(['--live', tmp, '--route', 'bogus'])
    expect(bad).toHaveProperty('error')
    for (const route of ROUTES) expect((bad as { error: string }).error).toContain(route)
    const usage = parseArgs([])
    expect((usage as { error: string }).error).toContain('local-false')
  })

  it('5. the fixture mode prints five route lines, the local-false line with localSettingsKeys, then fixture: ok, and no bridge key in any argv', async () => {
    const out = quiet()
    try {
      expect(await run(['--fixture'], {})).toBe(0)
      const lines = out.logs
      expect(lines[lines.length - 1]).toBe('fixture: ok')
      const routes = lines.slice(0, -1).map((l) => JSON.parse(l) as { route: string; settingsKeys: string[]; argv: string[]; localSettingsKeys?: string[] })
      expect(routes).toHaveLength(5)
      expect(routes.map((r) => r.route)).toEqual(['setting', 'flag', 'plain', 'disabled', 'local-false'])
      expect(routes.find((r) => r.route === 'local-false')!.localSettingsKeys).toEqual(['remoteControlAtStartup'])
      expect(routes.find((r) => r.route === 'local-false')!.settingsKeys).toEqual([])
      for (const r of routes) expect(r.argv.join(' '), r.route).not.toMatch(/remoteControlAtStartup|disableRemoteControl/)
      for (const r of routes) expect(r.argv.join(' '), r.route).toContain('--setting-sources=project,local')
    } finally {
      out.restore()
    }
  })

  it('7. a live local-false run leaves no settings.local.json behind in a scratch folder it was given', async () => {
    const out = quiet()
    const seen: unknown[] = []
    const fakeQuery = (args: { prompt: AsyncIterable<unknown> }): AsyncGenerator<Record<string, unknown>> => {
      async function* gen(): AsyncGenerator<Record<string, unknown>> {
        const it = args.prompt[Symbol.asyncIterator]()
        await it.next()
        seen.push(JSON.parse(readFileSync(join(tmp, '.claude', 'settings.local.json'), 'utf8')))
        yield { type: 'result', is_error: false }
        while (!(await it.next()).done) {
          /* wait until the queue closes */
        }
      }
      return gen()
    }
    try {
      const code = await run(['--live', tmp, '--route', 'local-false', '--hold', '0'], { PROBE_CONFIG_DIR: join(tmp, 'cfg'), HOME: tmp, PATH: '/usr/bin:/bin' }, { query: fakeQuery as never, ask: async () => 'n', pmset: () => null })
      expect(code).toBe(0)
      expect(seen).toEqual([{ remoteControlAtStartup: false }])
      expect(existsSync(join(tmp, '.claude', 'settings.local.json'))).toBe(false)
    } finally {
      out.restore()
    }
  })
})
