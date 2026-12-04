import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { parseArgs, removeRouteFiles, ROUTES, routeOptions, type RouteName } from '../scripts/probe-remote-control-core'
import { run } from '../scripts/probe-remote-control'

// Slice 151d (the probe sees what a session sees): no login, no network, no real claude. Temp dirs only.

describe('probe-remote-control setting sources and route local-false (slice 151d)', () => {
  let tmp: string
  let scratch: string
  let cfg: string
  const base = { HOME: '/nonexistent-home', PATH: '/usr/bin:/bin' }
  beforeEach(() => {
    tmp = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-probe-rc-sources-test-')))
    scratch = join(tmp, 'scratch')
    cfg = join(tmp, 'config')
  })
  afterEach(() => rmSync(tmp, { recursive: true, force: true }))

  const input = (): { scratch: string; configDir: string; base: Record<string, string> } => ({ scratch, configDir: cfg, base })
  const localFile = (): string => join(scratch, '.claude', 'settings.local.json')

  it('1. all five routes use the setting sources of a real session', () => {
    expect(ROUTES).toHaveLength(5)
    for (const route of ROUTES) expect(routeOptions(route, input()).settingSources, route).toEqual(['project', 'local'])
  })

  it('2. local-false writes {remoteControlAtStartup: false} to the local settings of the scratch folder; no run-file settings, no extraArgs', () => {
    const options = routeOptions('local-false', input())
    expect(JSON.parse(readFileSync(localFile(), 'utf8'))).toEqual({ remoteControlAtStartup: false })
    expect(options.settings).toBeUndefined()
    expect(options.extraArgs).toBeUndefined()
  })

  it('3. setting, flag, plain and disabled write no .claude folder', () => {
    for (const route of ['setting', 'flag', 'plain', 'disabled'] as RouteName[]) {
      routeOptions(route, input())
      expect(existsSync(join(scratch, '.claude')), route).toBe(false)
    }
  })

  it('4. the routes are named and ordered, local-false parses, and a bad route lists all five', () => {
    expect(ROUTES).toEqual(['setting', 'flag', 'plain', 'disabled', 'local-false'])
    expect(parseArgs(['--live', scratch, '--route', 'local-false'])).toMatchObject({ mode: 'live', route: 'local-false' })
    const bad = JSON.stringify(parseArgs(['--live', scratch, '--route', 'bogus']))
    for (const route of ['setting', 'flag', 'plain', 'disabled', 'local-false']) expect(bad).toContain(route)
  })

  it('5. --fixture prints five route lines (local-false with localSettingsKeys) and fixture: ok, with no bridge key in any argv', async () => {
    const lines: string[] = []
    const code = await run(['--fixture'], {}, { write: (line) => lines.push(line), err: () => undefined })
    expect(code).toBe(0)
    expect(lines).toHaveLength(6)
    expect(lines.at(-1)).toBe('fixture: ok')
    const rows = lines.slice(0, 5).map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(rows.map((row) => row['route'])).toEqual(['setting', 'flag', 'plain', 'disabled', 'local-false'])
    expect(rows[4]).toMatchObject({ route: 'local-false', settingsKeys: [], extraArgKeys: [], localSettingsKeys: ['remoteControlAtStartup'] })
    for (const row of rows.slice(0, 4)) expect(row).not.toHaveProperty('localSettingsKeys')
    for (const row of rows) {
      expect(String(row['argv'])).not.toContain('remoteControlAtStartup')
      expect(String(row['argv'])).not.toContain('disableRemoteControl')
    }
  })

  // P1 of this part: the probe takes its own local settings file away again, so a later route in the same scratch folder is not run with `false` in it.
  it('removeRouteFiles takes away the local settings file the probe wrote, and leaves one it did not write', () => {
    routeOptions('local-false', input())
    expect(existsSync(localFile())).toBe(true)
    removeRouteFiles(scratch)
    expect(existsSync(localFile())).toBe(false)
    mkdirSync(join(scratch, '.claude'), { recursive: true })
    writeFileSync(localFile(), '{"permissions":{}}')
    removeRouteFiles(scratch)
    expect(readFileSync(localFile(), 'utf8')).toBe('{"permissions":{}}')
  })
})
