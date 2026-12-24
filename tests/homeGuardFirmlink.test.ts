import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assertCodexHome } from '../src/main/codex/env'
import { FIRMLINK_DATA, homeRefusal, resolveDeep, stripFirmlink, testOldHomeRefusal } from '../src/main/platform/homeGuard'
import { TRASH_REFUSED, trashRefusal } from '../src/main/spaces/deleteGuard'

const same = (p: string): string => p
/** A fake `idOf` from a map of path to id. */
const ids =
  (map: Record<string, string>) =>
  (path: string): string | undefined =>
    map[path]
/** A fake `idOf` for a world where every path and its Data-volume spelling are one folder. */
const firmlinked = (path: string): string => (path.startsWith(`${FIRMLINK_DATA}/`) ? path.slice(FIRMLINK_DATA.length) : path)

const LONG = '/System/Volumes/Data/Users/u/.dozer'
const SHORT = '/Users/u/.dozer'

describe('stripFirmlink (slice 220a)', () => {
  it('F1 drops the Data volume prefix when both spellings are one folder', () => {
    expect(stripFirmlink(LONG, ids({ [LONG]: '1:2', [SHORT]: '1:2' }), 'darwin')).toBe(SHORT)
  })

  it('F2 keeps the path when the two spellings are two folders', () => {
    expect(stripFirmlink(LONG, ids({ [LONG]: '1:2', [SHORT]: '1:3' }), 'darwin')).toBe(LONG)
  })

  it('F3 keeps the path when an id cannot be read', () => {
    expect(stripFirmlink(LONG, ids({ [LONG]: '1:2' }), 'darwin')).toBe(LONG)
    expect(stripFirmlink(LONG, ids({}), 'darwin')).toBe(LONG)
  })

  it('F4 does nothing off macOS', () => {
    const idOf = ids({ [LONG]: '1:2', [SHORT]: '1:2' })
    expect(stripFirmlink(LONG, idOf, 'linux')).toBe(LONG)
    expect(stripFirmlink(LONG, idOf, 'win32')).toBe(LONG)
  })

  it('F5 never changes the Data volume itself or a look-alike folder', () => {
    const idOf = (): string => '1:2'
    expect(stripFirmlink('/System/Volumes/Data', idOf, 'darwin')).toBe('/System/Volumes/Data')
    expect(stripFirmlink('/System/Volumes/DataX/a', idOf, 'darwin')).toBe('/System/Volumes/DataX/a')
  })

  it('F6 matches the prefix in any case', () => {
    const long = '/system/volumes/data/Users/u'
    expect(stripFirmlink(long, ids({ [long]: '1:2', '/Users/u': '1:2' }), 'darwin')).toBe('/Users/u')
  })
})

// Skipped on Windows: `resolve` puts a drive and backslashes on these posix paths, and the rule is macOS only.
describe.skipIf(process.platform === 'win32')('the home guard on firmlink spellings (slice 220a)', () => {
  it('F7 resolveDeep drops the prefix on the deepest existing ancestor', () => {
    const realpath = (p: string): string => {
      if (p.startsWith(`${LONG}/`)) throw new Error('ENOENT')
      return p
    }
    expect(resolveDeep(`${LONG}/new/x`, realpath, ids({ [LONG]: '1:2', [SHORT]: '1:2' }), 'darwin')).toBe(`${SHORT}/new/x`)
  })

  it('F8 homeRefusal refuses the firmlink spelling of each real folder', () => {
    for (const name of ['.dozer', '.claunes', '.claude', '.clauth']) {
      const env = { DOZER_TEST_COPY: '1', DOZER_HOME: `/System/Volumes/Data/Users/u/${name}/x` }
      expect(homeRefusal(env, ['/Users/u'], same, firmlinked, 'darwin')).toBe(`DOZER_HOME overlaps ~/${name}`)
    }
  })

  it('F9 homeRefusal refuses the firmlink spelling of the home itself', () => {
    const env = { DOZER_TEST_COPY: '1', DOZER_HOME: '/System/Volumes/Data/Users/u' }
    expect(homeRefusal(env, ['/Users/u'], same, firmlinked, 'darwin')).toBe('DOZER_HOME overlaps ~/.dozer')
  })

  it('F10 testOldHomeRefusal refuses the firmlink spelling of a real folder', () => {
    const env = { DOZER_TEST_COPY: '1', DOZER_HOME: '/s/new', DOZER_TEST_OLD_HOME: '/System/Volumes/Data/Users/u/.claunes' }
    expect(testOldHomeRefusal(env, ['/Users/u'], same, firmlinked, 'darwin')).toBe('DOZER_TEST_OLD_HOME overlaps ~/.claunes')
  })

  it('F11 a firmlink spelling of a safe folder stays allowed', () => {
    const env = { DOZER_TEST_COPY: '1', DOZER_HOME: '/System/Volumes/Data/private/tmp/scratch' }
    expect(homeRefusal(env, ['/Users/u'], same, firmlinked, 'darwin')).toBeNull()
  })
})

describe.skipIf(process.platform !== 'darwin')('real firmlink spellings (slice 220a)', () => {
  function withHome(run: (home: string, tmp: string) => void): void {
    const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-firmlink-')))
    try {
      const home = join(tmp, 'home')
      for (const name of ['.dozer', '.claude', '.codex']) mkdirSync(join(home, name), { recursive: true })
      run(home, tmp)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  }

  it('F12 homeRefusal refuses a real folder through the Data volume, and allows a scratch folder', () => {
    withHome((home, tmp) => {
      const env = (dozerHome: string) => ({ DOZER_TEST_COPY: '1', DOZER_HOME: dozerHome })
      expect(homeRefusal(env(`${FIRMLINK_DATA}${home}/.dozer/x`), [home])).toBe('DOZER_HOME overlaps ~/.dozer')
      expect(homeRefusal(env(`${FIRMLINK_DATA}${tmp}/scratch`), [home])).toBeNull()
    })
  })

  it('F13 the Codex and Trash guards get the rule through resolveDeep', () => {
    withHome((home) => {
      expect(() => assertCodexHome(`${FIRMLINK_DATA}${home}/.codex`, [home])).toThrow('Refusing to run Codex on')
      expect(trashRefusal(`${FIRMLINK_DATA}${home}/.claude`, { home, protectedDirs: [join(home, '.claude')], appPaths: [] })).toBe(TRASH_REFUSED)
    })
  })
})
