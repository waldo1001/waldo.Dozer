import { mkdtempSync, readFileSync, realpathSync, rmSync, statSync, existsSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { argvExposure } from '../src/main/setups/argv'
import { createRunFiles } from '../src/main/setups/runFiles'
import { countCaffeinate, parseArgs, ROUTES, routeOptions, summarise, type RouteName } from '../scripts/probe-remote-control-core'
import { run } from '../scripts/probe-remote-control'

// Mode bits and a '/'-literal temp path are POSIX only (the probe itself is a Mac probe).
const posixOnly = process.platform === 'win32'

describe('probe-remote-control (slice 151a)', () => {
  let tmp: string
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-probe-rc-test-')))
  })
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  const build = (route: RouteName): ReturnType<typeof routeOptions> => {
    const runFiles = createRunFiles({ root: join(tmp, 'run') })
    return routeOptions(route, { scratch: tmp, configDir: join(tmp, 'config'), runFiles, env: { HOME: tmp } })
  }
  const settingsOf = (options: ReturnType<typeof routeOptions>): unknown => JSON.parse(readFileSync(options.settings as string, 'utf8'))

  it('the setting route passes a 0600 run file path holding remoteControlAtStartup and no extra args', () => {
    const options = build('setting')
    expect(options.settings).toBe(join(tmp, 'run', 'probe-rc', 'settings.json'))
    expect(settingsOf(options)).toEqual({ remoteControlAtStartup: true })
    if (!posixOnly) expect(statSync(options.settings as string).mode & 0o777).toBe(0o600)
    expect(options.extraArgs).toBeUndefined()
  })

  it('the flag route passes --remote-control through extraArgs and no settings', () => {
    const options = build('flag')
    expect(options.extraArgs).toEqual({ 'remote-control': null })
    expect(options.settings).toBeUndefined()
  })

  it('the disabled route writes disableRemoteControl true', () => {
    expect(settingsOf(build('disabled'))).toEqual({ disableRemoteControl: true })
  })

  it('the plain route has no settings and no extra args', () => {
    const options = build('plain')
    expect(options.settings).toBeUndefined()
    expect(options.extraArgs).toBeUndefined()
  })

  it('every route runs headless-safe: persistSession false, setting sources project and local, the given env', () => {
    for (const route of ROUTES) {
      const options = build(route)
      expect(options.persistSession).toBe(false)
      expect(options.settingSources).toEqual(['project', 'local'])
      expect(options.env).toEqual({ HOME: tmp })
      expect(options.cwd).toBe(tmp)
    }
  })

  it('no route puts a bridge key into the command line (decision 80)', () => {
    for (const route of ROUTES) {
      const text = argvExposure(build(route)).join(' ')
      expect(text).not.toContain('remoteControlAtStartup')
      expect(text).not.toContain('disableRemoteControl')
    }
  })

  it('parseArgs reads the live and fixture forms and rejects the bad ones', () => {
    expect(parseArgs(['--live', tmp, '--route', 'setting', '--hold', '30'])).toEqual({ mode: 'live', scratch: tmp, route: 'setting', holdSeconds: 30 })
    expect(parseArgs(['--live', tmp])).toEqual({ mode: 'live', scratch: tmp, route: 'setting', holdSeconds: 90 })
    expect(parseArgs(['--live', '--route', 'disabled'])).toMatchObject({ mode: 'live', route: 'disabled' })
    expect(parseArgs(['--fixture'])).toMatchObject({ mode: 'fixture' })
    expect(parseArgs(['--live', tmp, '--hold', '0'])).toMatchObject({ holdSeconds: 0 })
    expect(parseArgs(['--live', tmp, '--hold', '600'])).toMatchObject({ holdSeconds: 600 })
    for (const bad of [['--live', tmp, '--route', 'bogus'], ['--live', tmp, '--hold', '601'], ['--live', tmp, '--hold', '-1'], ['--live', tmp, '--hold', 'x'], ['--live', '--fixture'], ['--live', tmp, 'extra'], []]) {
      expect(parseArgs(bad), bad.join(' ')).toHaveProperty('error')
    }
  })

  it('summarise names the subtypes, the remote init fields and what arrives after the first result', () => {
    const summary = summarise([
      { type: 'system', subtype: 'init', remote_control_x: 'secret-value', model: 'm' },
      { type: 'assistant' },
      { type: 'result', is_error: false },
      { type: 'user' },
      { type: 'assistant' },
      { type: 'system', subtype: 'foo' }
    ])
    expect(summary.subtypes).toEqual(['init', 'foo'])
    expect(summary.initFieldNamesWithRemoteOrBridge).toEqual(['remote_control_x'])
    expect(summary.typesAfterResult).toEqual({ user: 1, assistant: 1, 'system/foo': 1 })
    expect(summary.resultOk).toBe(true)
    expect(JSON.stringify(summary)).not.toContain('secret-value')
    expect(summarise([{ type: 'result', is_error: true }]).resultOk).toBe(false)
    expect(summarise([{ type: 'system', subtype: 'init' }]).resultOk).toBe(false)
  })

  it('countCaffeinate counts the caffeinate lines of pmset output', () => {
    expect(countCaffeinate('pid 1(caffeinate): [0x1] PreventUserIdleSystemSleep named: "caffeinate"\n  pid 2(other): x\n  pid 3(Caffeinate): y')).toBe(2)
    expect(countCaffeinate('')).toBe(0)
  })

  describe('run', () => {
    const quiet = (): { logs: string[]; errs: string[]; restore: () => void } => {
      const logs: string[] = []
      const errs: string[] = []
      const l = vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void logs.push(a.join(' ')))
      const e = vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void errs.push(a.join(' ')))
      return { logs, errs, restore: () => (l.mockRestore(), e.mockRestore()) }
    }

    it('refuses a live run inside a session and spawns nothing', async () => {
      const cfg = join(tmp, 'cfg')
      const out = quiet()
      const query = vi.fn()
      try {
        const code = await run(['--live', tmp], { CLAUNES_AGENTS_SESSION: '1', PROBE_CONFIG_DIR: cfg }, { query: query as never })
        expect(code).not.toBe(0)
        expect(query).not.toHaveBeenCalled()
        expect(out.errs.join('\n')).toMatch(/CLAUNES_AGENTS_SESSION/)
        const codeCc = await run(['--live', tmp], { CLAUDECODE: '1', PROBE_CONFIG_DIR: cfg }, { query: query as never })
        expect(codeCc).not.toBe(0)
        expect(query).not.toHaveBeenCalled()
      } finally {
        out.restore()
      }
    })

    it('needs PROBE_CONFIG_DIR for a live run', async () => {
      const out = quiet()
      const query = vi.fn()
      try {
        expect(await run(['--live', tmp], {}, { query: query as never })).not.toBe(0)
        expect(query).not.toHaveBeenCalled()
      } finally {
        out.restore()
      }
    })

    it('the fixture mode prints the five routes and fixture: ok, exit 0, and writes nothing in the folder it is given', async () => {
      const out = quiet()
      try {
        expect(await run(['--fixture'], {})).toBe(0)
        const lines = out.logs
        expect(lines[lines.length - 1]).toBe('fixture: ok')
        const routes = lines.slice(0, -1).map((l) => JSON.parse(l) as { route: string; settingsKeys: string[]; extraArgKeys: string[]; argv: string[] })
        expect(routes.map((r) => r.route)).toEqual([...ROUTES])
        expect(routes.find((r) => r.route === 'setting')!.settingsKeys).toEqual(['remoteControlAtStartup'])
        expect(routes.find((r) => r.route === 'disabled')!.settingsKeys).toEqual(['disableRemoteControl'])
        expect(routes.find((r) => r.route === 'flag')!.extraArgKeys).toEqual(['remote-control'])
        expect(routes.find((r) => r.route === 'plain')!.settingsKeys).toEqual([])
        for (const r of routes) expect(r.argv.join(' ')).not.toMatch(/remoteControlAtStartup|disableRemoteControl/)
      } finally {
        out.restore()
      }
    })

    it('refuses a scratch folder or config dir inside a real home with exit 2', async () => {
      const out = quiet()
      const query = vi.fn()
      try {
        const real = join(homedir(), '.claude', 'x')
        expect(await run(['--live', real], { PROBE_CONFIG_DIR: join(tmp, 'cfg') }, { query: query as never })).toBe(2)
        expect(await run(['--live', tmp], { PROBE_CONFIG_DIR: real }, { query: query as never })).toBe(2)
        expect(await run(['--live', join(homedir(), '.claunes', 'y')], { PROBE_CONFIG_DIR: join(tmp, 'cfg') }, { query: query as never })).toBe(2)
        expect(query).not.toHaveBeenCalled()
      } finally {
        out.restore()
      }
    })

    it('removes the scratch folder it made itself when the path check refuses it (exit 2)', async () => {
      const out = quiet()
      const query = vi.fn()
      const made: string[] = []
      try {
        const code = await run(['--live'], { PROBE_CONFIG_DIR: join(tmp, 'cfg') }, {
          query: query as never,
          checkPath: (p) => {
            if (p.includes('claunes-remote-control-')) {
              made.push(p)
              expect(existsSync(p)).toBe(true)
              throw new Error('refusing: pretend it overlaps a real home')
            }
            return p
          }
        })
        expect(code).toBe(2)
        expect(made).toHaveLength(1)
        expect(existsSync(made[0]!)).toBe(false)
        expect(query).not.toHaveBeenCalled()
      } finally {
        out.restore()
      }
    })

    it('a live run (fake query, hold 0) prints one A2 line with the facts and never the prompt or an answer', async () => {
      const out = quiet()
      const seen: { prompt: string; settings: unknown; extraArgs: unknown }[] = []
      const fakeQuery = (args: { prompt: AsyncIterable<{ message: { content: unknown } }>; options: { settings?: string; extraArgs?: unknown } }): AsyncGenerator<Record<string, unknown>> => {
        async function* gen(): AsyncGenerator<Record<string, unknown>> {
          const it = args.prompt[Symbol.asyncIterator]()
          const first = await it.next()
          seen.push({ prompt: JSON.stringify(first.value?.message.content), settings: args.options.settings ? JSON.parse(readFileSync(args.options.settings, 'utf8')) : undefined, extraArgs: args.options.extraArgs })
          yield { type: 'system', subtype: 'init', remote_control_state: 'x' }
          yield { type: 'assistant', message: { content: 'ok-answer-text' } }
          yield { type: 'result', is_error: false, result: 'ok-answer-text' }
          while (!(await it.next()).done) {
            /* wait until the queue closes */
          }
          yield { type: 'user' }
        }
        return gen()
      }
      try {
        const code = await run(['--live', tmp, '--route', 'setting', '--hold', '0'], { PROBE_CONFIG_DIR: join(tmp, 'cfg'), HOME: tmp, PATH: '/usr/bin:/bin' }, { query: fakeQuery as never, ask: async () => 'y', pmset: () => 'pid 9(caffeinate): x' })
        expect(code).toBe(0)
        expect(seen).toHaveLength(1)
        expect(seen[0]!.settings).toEqual({ remoteControlAtStartup: true })
        expect(seen[0]!.prompt).toContain('Reply with the word ok.')
        const line = out.logs.find((l) => l.startsWith('{'))!
        const parsed = JSON.parse(line) as { probe: string; ok: boolean; facts: Record<string, unknown> }
        expect(parsed).toMatchObject({ probe: 'A2', ok: true })
        expect(parsed.facts).toEqual({
          route: 'setting',
          subtypes: ['init'],
          initFieldNamesWithRemoteOrBridge: ['remote_control_state'],
          typesAfterResult: { user: 1 },
          resultOk: true,
          listedByUser: 'y',
          caffeinateAssertions: 1,
          holdSeconds: 0
        })
        expect(out.logs.join('\n')).not.toContain('ok-answer-text')
        expect(out.logs.join('\n')).not.toContain('Reply with the word')
        expect(out.errs.join('\n')).toContain('check claude.ai/code and the Claude app (Code tab) now')
        expect(existsSync(join(tmp, 'run', 'probe-rc'))).toBe(false)
      } finally {
        out.restore()
      }
    })
  })
})
