import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseArgs, ROUTES, routeOptions, summarise } from '../scripts/probe-remote-control-core'
import { run } from '../scripts/probe-remote-control'
import { argvExposure } from '../src/main/setups/argv'

// Slice 151a (probe): no login, no network, no real claude. Temp dirs only; the live path runs on a fake `query`.
// The 0600 mode check needs POSIX file modes (decision 1302): skipped on Windows.
const posixOnly = process.platform === 'win32'

describe('probe-remote-control (slice 151a)', () => {
  let tmp: string
  let scratch: string
  let cfg: string
  const base = { HOME: '/nonexistent-home', PATH: '/usr/bin:/bin' }
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-probe-rc-test-')))
    scratch = join(tmp, 'scratch')
    cfg = join(tmp, 'config')
  })
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  const input = (): { scratch: string; configDir: string; base: Record<string, string> } => ({ scratch, configDir: cfg, base })

  describe('routeOptions', () => {
    it('setting: the settings option is the path of a run file holding {remoteControlAtStartup: true}, mode 0600; no extraArgs', () => {
      const options = routeOptions('setting', input())
      expect(options.settings).toBe(join(scratch, 'run', 'probe-rc', 'settings.json'))
      expect(JSON.parse(readFileSync(options.settings as string, 'utf8'))).toEqual({ remoteControlAtStartup: true })
      if (!posixOnly) expect(statSync(options.settings as string).mode & 0o777).toBe(0o600)
      expect(options.extraArgs).toBeUndefined()
    })

    it('flag: extraArgs is {remote-control: null} and there is no settings option', () => {
      const options = routeOptions('flag', input())
      expect(options.extraArgs).toEqual({ 'remote-control': null })
      expect(options.settings).toBeUndefined()
    })

    it('disabled: the run file holds {disableRemoteControl: true}', () => {
      const options = routeOptions('disabled', input())
      expect(options.settings).toBe(join(scratch, 'run', 'probe-rc', 'settings.json'))
      expect(JSON.parse(readFileSync(options.settings as string, 'utf8'))).toEqual({ disableRemoteControl: true })
    })

    it('plain: no settings and no extraArgs', () => {
      const options = routeOptions('plain', input())
      expect(options.settings).toBeUndefined()
      expect(options.extraArgs).toBeUndefined()
    })

    it('every route runs in the scratch folder on the given config dir, without setting sources and without a transcript', () => {
      for (const route of ROUTES) {
        const options = routeOptions(route, input())
        expect(options.cwd).toBe(scratch)
        expect(options.settingSources).toEqual([])
        expect(options.persistSession).toBe(false)
        expect(options.env?.['CLAUDE_CONFIG_DIR']).toBe(cfg)
      }
    })

    it('no route puts either key on the command line: they live in the file only (decision 80)', () => {
      for (const route of ROUTES) {
        const argv = argvExposure(routeOptions(route, input())).join(' ')
        expect(argv).not.toContain('remoteControlAtStartup')
        expect(argv).not.toContain('disableRemoteControl')
      }
    })

    it('ROUTES lists the four routes in order', () => {
      expect(ROUTES).toEqual(['setting', 'flag', 'plain', 'disabled'])
    })
  })

  describe('parseArgs', () => {
    it('reads a live run with its route and hold', () => {
      expect(parseArgs(['--live', scratch, '--route', 'setting', '--hold', '30'])).toEqual({ mode: 'live', scratch, route: 'setting', holdSeconds: 30 })
    })

    it('defaults to route setting and a 90 second hold, and the scratch folder is optional', () => {
      expect(parseArgs(['--live', scratch])).toEqual({ mode: 'live', scratch, route: 'setting', holdSeconds: 90 })
      expect(parseArgs(['--live'])).toEqual({ mode: 'live', route: 'setting', holdSeconds: 90 })
    })

    it('reads the fixture mode', () => {
      expect(parseArgs(['--fixture'])).toMatchObject({ mode: 'fixture' })
    })

    it('returns an error for a bad route, a hold outside 0..600 and no arguments', () => {
      for (const argv of [['--live', scratch, '--route', 'bogus'], ['--live', scratch, '--hold', '601'], ['--live', scratch, '--hold', '-1'], ['--live', scratch, '--hold', 'abc'], []]) {
        const parsed = parseArgs(argv)
        expect(parsed).toHaveProperty('error')
      }
    })

    it('accepts the hold limits 0 and 600', () => {
      expect(parseArgs(['--live', scratch, '--hold', '0'])).toMatchObject({ holdSeconds: 0 })
      expect(parseArgs(['--live', scratch, '--hold', '600'])).toMatchObject({ holdSeconds: 600 })
    })

    it('the error text of a bad route lists the routes', () => {
      const parsed = parseArgs(['--live', scratch, '--route', 'bogus'])
      for (const route of ROUTES) expect(JSON.stringify(parsed)).toContain(route)
    })
  })

  describe('summarise', () => {
    it('lists system subtypes, remote-ish init field names and what arrived after the first result', () => {
      const messages = [
        { type: 'system', subtype: 'init', remote_control_x: true, tools: [] },
        { type: 'assistant', message: {} },
        { type: 'result', subtype: 'success', is_error: false },
        { type: 'user', message: {} },
        { type: 'assistant', message: {} },
        { type: 'system', subtype: 'foo' }
      ]
      expect(summarise(messages)).toEqual({
        subtypes: ['init', 'foo'],
        initFieldNamesWithRemoteOrBridge: ['remote_control_x'],
        typesAfterResult: { user: 1, assistant: 1, 'system/foo': 1 },
        resultOk: true
      })
    })

    it('resultOk is false for an error result and for no result at all; it never keeps a text', () => {
      expect(summarise([{ type: 'result', is_error: true }]).resultOk).toBe(false)
      expect(summarise([{ type: 'assistant', message: { content: 'SECRET-TEXT' } }]).resultOk).toBe(false)
      expect(JSON.stringify(summarise([{ type: 'result', is_error: false }, { type: 'user', message: { content: 'SECRET-TEXT' } }]))).not.toContain('SECRET-TEXT')
    })
  })

  describe('run', () => {
    interface TestDeps {
      write: (line: string) => void
      err: (line: string) => void
      query: (args: never) => unknown
      pmset: () => Promise<string>
      ask: () => Promise<string>
      lines: string[]
      errs: string[]
      queries: number
    }
    const deps = (over: Partial<TestDeps> = {}): TestDeps => {
      const d: TestDeps = {
        lines: [],
        errs: [],
        queries: 0,
        write: (line) => d.lines.push(line),
        err: (line) => d.errs.push(line),
        query: () => {
          d.queries++
          throw new Error('no query expected')
        },
        pmset: async () => 'caffeinate x\nother',
        ask: async () => 'skip'
      }
      const given = over.query
      Object.assign(d, over)
      if (given) {
        d.query = (args) => {
          d.queries++
          return given(args)
        }
      }
      return d
    }

    it('--fixture resolves to 0, prints one line per route and then "fixture: ok", and spawns nothing', async () => {
      const d = deps()
      expect(await run(['--fixture'], {}, d as never)).toBe(0)
      const lines = d.lines
      expect(lines.at(-1)).toBe('fixture: ok')
      expect(lines).toHaveLength(ROUTES.length + 1)
      for (const [i, route] of ROUTES.entries()) {
        const row = JSON.parse(lines[i]!) as Record<string, unknown>
        expect(row['route']).toBe(route)
        expect(row).toHaveProperty('settingsKeys')
        expect(row).toHaveProperty('extraArgKeys')
        expect(String(row['argv'])).not.toContain('remoteControlAtStartup')
        expect(String(row['argv'])).not.toContain('disableRemoteControl')
      }
      expect(JSON.parse(lines[0]!)).toMatchObject({ route: 'setting', settingsKeys: ['remoteControlAtStartup'], extraArgKeys: [] })
      expect(JSON.parse(lines[1]!)).toMatchObject({ route: 'flag', settingsKeys: [], extraArgKeys: ['remote-control'] })
      expect(JSON.parse(lines[3]!)).toMatchObject({ route: 'disabled', settingsKeys: ['disableRemoteControl'] })
      expect(d.queries).toBe(0)
    })

    it('--live inside a Claunes session or a Claude Code session is refused with a non-zero code and spawns nothing', async () => {
      for (const marker of [{ CLAUNES_AGENTS_SESSION: '1' }, { CLAUDECODE: '1' }]) {
        const d = deps()
        const code = await run(['--live', scratch], { ...marker, PROBE_CONFIG_DIR: cfg }, d as never)
        expect(code).not.toBe(0)
        expect(d.queries).toBe(0)
        expect(existsSync(scratch)).toBe(false)
      }
    })

    it('--live without PROBE_CONFIG_DIR, and a bad argument list, give a non-zero code and spawn nothing', async () => {
      const d = deps()
      expect(await run(['--live', scratch], {}, d as never)).not.toBe(0)
      expect(await run([], {}, d as never)).not.toBe(0)
      expect(await run(['--live', scratch, '--route', 'bogus'], { PROBE_CONFIG_DIR: cfg }, d as never)).not.toBe(0)
      expect(d.queries).toBe(0)
    })

    it('a scratch folder or a config dir inside a real home makes run exit 2 and spawn nothing', async () => {
      const d = deps()
      expect(await run(['--live', join(homedir(), '.claude', 'x')], { PROBE_CONFIG_DIR: cfg }, d as never)).toBe(2)
      expect(await run(['--live', scratch], { PROBE_CONFIG_DIR: join(homedir(), '.claude') }, d as never)).toBe(2)
      expect(await run(['--live', scratch], { PROBE_CONFIG_DIR: join(homedir(), '.claunes', 'accounts', 'x') }, d as never)).toBe(2)
      expect(d.queries).toBe(0)
    })

    it('a live run on a fake query prints one A2 line with the facts, removes its run file, and never prints the prompt or an answer', async () => {
      let seenOptions: Record<string, unknown> | undefined
      const d = deps({
        query: ({ prompt, options }: { prompt: AsyncIterable<unknown>; options: Record<string, unknown> }) => {
          seenOptions = options
          return (async function* () {
            const first = await prompt[Symbol.asyncIterator]().next()
            expect(JSON.stringify(first.value)).toContain('Reply with the word ok.')
            yield { type: 'system', subtype: 'init', remote_session: 'x' }
            yield { type: 'assistant', message: { content: 'THE-ANSWER' } }
            yield { type: 'result', subtype: 'success', is_error: false }
            yield { type: 'user', message: { content: 'phone text' } }
          })()
        },
        ask: async () => 'y'
      })
      const code = await run(['--live', scratch, '--route', 'setting', '--hold', '0'], { PROBE_CONFIG_DIR: cfg, HOME: '/nonexistent-home', PATH: '/usr/bin:/bin' }, d as never)
      expect(code).toBe(0)
      const printed = d.lines.join('\n')
      const line = JSON.parse(d.lines.find((l) => l.startsWith('{'))!) as { probe: string; ok: boolean; facts: Record<string, unknown> }
      expect(line.probe).toBe('A2')
      expect(line.ok).toBe(true)
      expect(Object.keys(line.facts).sort()).toEqual(
        ['caffeinateAssertions', 'holdSeconds', 'initFieldNamesWithRemoteOrBridge', 'listedByUser', 'resultOk', 'route', 'subtypes', 'typesAfterResult'].sort()
      )
      expect(line.facts).toMatchObject({
        route: 'setting',
        subtypes: ['init'],
        initFieldNamesWithRemoteOrBridge: ['remote_session'],
        typesAfterResult: { user: 1 },
        resultOk: true,
        listedByUser: 'y',
        holdSeconds: 0
      })
      expect(printed).not.toContain('THE-ANSWER')
      expect(printed).not.toContain('phone text')
      expect(printed).not.toContain('Reply with the word ok.')
      expect(seenOptions?.['persistSession']).toBe(false)
      expect(existsSync(join(scratch, 'run', 'probe-rc'))).toBe(false)
    })

    it('a live run whose query throws still prints a line (ok false) and removes the run file', async () => {
      const d = deps({
        query: () => {
          throw new Error('boom: with a secret-looking text')
        }
      })
      const code = await run(['--live', scratch, '--route', 'setting', '--hold', '0'], { PROBE_CONFIG_DIR: cfg }, d as never)
      expect(code).not.toBe(0)
      const line = JSON.parse(d.lines.find((l) => l.startsWith('{'))!) as { ok: boolean; facts: { subtypes: string[] } }
      expect(line.ok).toBe(false)
      expect(line.facts.subtypes).toEqual(['threw: Error'])
      expect(existsSync(join(scratch, 'run', 'probe-rc'))).toBe(false)
    })

    it('the hold hint goes to stderr and the count of caffeinate lines comes from pmset', async () => {
      const d = deps({
        query: ({ prompt }: { prompt: AsyncIterable<unknown> }) =>
          (async function* () {
            await prompt[Symbol.asyncIterator]().next()
            yield { type: 'result', subtype: 'success', is_error: false }
          })(),
        pmset: async () => 'pid 1 caffeinate a\nother\npid 2 caffeinate b'
      })
      await run(['--live', scratch, '--hold', '0'], { PROBE_CONFIG_DIR: cfg }, d as never)
      expect(d.errs.join('\n')).toContain('check claude.ai/code and the Claude app')
      const line = JSON.parse(d.lines.find((l) => l.startsWith('{'))!) as { facts: { caffeinateAssertions: number | null; listedByUser: string } }
      if (process.platform === 'darwin') expect(line.facts.caffeinateAssertions).toBe(2)
      expect(line.facts.listedByUser).toBe('skip')
    })
  })
})
