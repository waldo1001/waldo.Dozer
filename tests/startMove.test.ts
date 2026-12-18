import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { currentLegacy, legacyOption, moveContext, runStartMove } from '../src/main/platform/startMove'

// Slice 190e (rule 5 and the review of 190c): what `src/main/index.ts` asks before it opens anything, as plain functions.

describe('moveContext: which folders the start may move', () => {
  const where = { home: '/Users/w', appData: '/Users/w/Library/Application Support' }

  it('a real launch (no DOZER_HOME): ~/.claunes to ~/.dozer, and the app data folder of the old app', () => {
    expect(moveContext({}, where)).toEqual({
      oldHome: join('/Users/w', '.claunes'),
      newHome: join('/Users/w', '.dozer'),
      oldAppData: join('/Users/w/Library/Application Support', 'waldo-claunes-agents')
    })
  })

  it('DOZER_HOME set: nothing moves', () => {
    expect(moveContext({ DOZER_HOME: '/s/home' }, where)).toBeNull()
    expect(moveContext({ DOZER_HOME: '/s/home', DOZER_TEST_COPY: '1' }, where)).toBeNull()
  })

  it('a test copy with DOZER_TEST_OLD_HOME: that folder moves to DOZER_HOME, the old app data sits beside it', () => {
    const env = { DOZER_HOME: '/s/new', DOZER_TEST_COPY: '1', DOZER_TEST_OLD_HOME: '/s/old' }
    expect(moveContext(env, where)).toEqual({ oldHome: '/s/old', newHome: '/s/new', oldAppData: '/s/old.user-data' })
    expect(moveContext({ DOZER_HOME: '/s/new', DOZER_FAKE_SDK: '1', DOZER_TEST_OLD_HOME: '/s/old' }, where)).not.toBeNull()
  })

  it('DOZER_TEST_OLD_HOME means nothing outside a test copy', () => {
    expect(moveContext({ DOZER_HOME: '/s/new', DOZER_TEST_OLD_HOME: '/s/old' }, where)).toBeNull()
  })
})

describe('legacyOption: what deleteAccount, deleteProfile and the archive indexer get', () => {
  it('the two folders of the context, or nothing', () => {
    expect(legacyOption({ oldHome: '/o', newHome: '/n', oldAppData: '/a' })).toEqual({ oldHome: '/o', newHome: '/n' })
    expect(legacyOption(null)).toBeUndefined()
  })
})

describe.skipIf(process.platform === 'win32')('runStartMove: the start catches what moveDataFolder throws (review of 190c)', () => {
  let root: string
  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'claunes-startmove-')))
  })
  afterEach(() => rmSync(root, { recursive: true, force: true }))

  const ctx = () => ({ oldHome: join(root, '.claunes'), newHome: join(root, '.dozer'), oldAppData: join(root, 'appdata') })
  const base = { platform: 'darwin' as const, isAlive: () => false, now: () => new Date('2026-12-20T10:00:00.000Z') }

  it('an unexpected error in step 6 becomes a refusal with its reason, never a throw', () => {
    mkdirSync(join(root, '.claunes'))
    writeFileSync(join(root, '.claunes', 'profiles.json'), '{}')
    const result = runStartMove(ctx(), {
      ...base,
      inject: {
        afterStep: (step) => {
          if (step === 5) throw new Error('disk exploded')
        }
      }
    })
    expect(result.kind).toBe('refused')
    if (result.kind === 'refused') {
      expect(result.text).toContain('The data folder could not be moved')
      expect(result.text).toContain('disk exploded')
      expect(result.text).toContain('Dozer tries again at the next start')
    }
    // The data is where step 3 put it, and the link is there: the next start finishes the job.
    expect(lstatSync(join(root, '.claunes')).isSymbolicLink()).toBe(true)
    expect(existsSync(join(root, '.dozer', 'profiles.json'))).toBe(true)
  })

  it('a clean move gives the result of moveDataFolder as it is', () => {
    mkdirSync(join(root, '.claunes'))
    expect(runStartMove(ctx(), base)).toEqual({ kind: 'moved' })
    expect(readFileSync(join(root, '.dozer', 'moved.json'), 'utf8')).toContain('"noticeDismissed":false')
  })

  it('nothing to move is fresh', () => {
    expect(runStartMove(ctx(), base)).toEqual({ kind: 'fresh' })
  })
})

describe('currentLegacy: the option of the callers, from the environment', () => {
  it('a real launch gives the two real folders, a scratch run gives nothing', () => {
    expect(currentLegacy({}, '/Users/w')).toEqual({ oldHome: join('/Users/w', '.claunes'), newHome: join('/Users/w', '.dozer') })
    expect(currentLegacy({ DOZER_HOME: '/s/home' }, '/Users/w')).toBeUndefined()
    expect(currentLegacy({ DOZER_HOME: '/s/new', DOZER_TEST_COPY: '1', DOZER_TEST_OLD_HOME: '/s/old' }, '/Users/w')).toEqual({ oldHome: '/s/old', newHome: '/s/new' })
  })
})

// What src/main/index.ts does and in which order, read from the source as tests/homeGuard.test.ts does (Electron is not started here).
describe('src/main/index.ts (slice 190e)', () => {
  const src = readFileSync(resolve(__dirname, '../src/main/index.ts'), 'utf8')
  const at = (needle: string): number => {
    const i = src.indexOf(needle)
    expect(i, needle).toBeGreaterThan(-1)
    return i
  }

  it('refuses the old variables first, then the unsafe home, both with exit 78', () => {
    expect(at('oldVariablesRefusal(process.env')).toBeLessThan(at('homeRefusal(process.env'))
    expect(at('homeRefusal(process.env')).toBeLessThan(at('requestSingleInstanceLock('))
    expect(src).toContain('process.stderr.write(`${OLD_VARIABLES_REFUSAL}\\n`)')
  })

  it('moves the data after the lock and before the private folders, the log and the database; the layout comes along once the move is not refused', () => {
    const lock = at('requestSingleInstanceLock(')
    const move = at('runStartMove(')
    const layout = at('copyLayout(')
    const priv = at('ensurePrivateFolders(')
    expect(lock).toBeLessThan(move)
    expect(move).toBeLessThan(layout)
    expect(layout).toBeLessThan(priv)
    expect(move).toBeLessThan(at('    main()'))
  })

  it('shows a refused move in an error box titled "Dozer did not start" and exits with 78', () => {
    expect(src).toContain("dialog.showErrorBox('Dozer did not start'")
    const branch = src.slice(src.indexOf('runStartMove('))
    expect(branch).toContain('app.exit(78)')
  })

  it('hands the legacy option to the archive indexer', () => {
    expect(src).toContain('legacy: currentLegacy()')
  })

  it('the account and profile deletes get the same option', () => {
    expect(readFileSync(resolve(__dirname, '../src/main/ipc/accounts.ts'), 'utf8')).toContain('legacy: currentLegacy()')
    expect(readFileSync(resolve(__dirname, '../src/main/ipc/profiles.ts'), 'utf8')).toContain('legacy: currentLegacy()')
  })
})
