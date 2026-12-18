import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OLD_VARIABLES_REFUSAL, homeRefusal, loginHomes, oldVariablesRefusal, testOldHomeRefusal } from '../src/main/platform/homeGuard'

const HOME = ['/h']
const same = (p: string): string => p
// The fake paths below are posix-style; on Windows `resolve` puts a drive and backslashes on them, so a fake realpath sees the posix form and answers with a resolved path (no-op elsewhere)
const fake =
  (fn: (p: string) => string) =>
  (p: string): string =>
    resolve(fn(p.replace(/^[A-Za-z]:/, '').replaceAll('\\', '/')))
const tc = (home: string | undefined) => ({ DOZER_TEST_COPY: '1', DOZER_HOME: home })

describe('homeRefusal (slice 40)', () => {
  it('T1 the normal app is never refused, whatever DOZER_HOME holds', () => {
    expect(homeRefusal({}, HOME, same)).toBeNull()
    expect(homeRefusal({ DOZER_HOME: '/h/.dozer' }, HOME, same)).toBeNull()
  })

  it('T2 a test copy, the fake SDK and an agent session need DOZER_HOME', () => {
    for (const env of [{ DOZER_TEST_COPY: '1' }, { DOZER_FAKE_SDK: '1' }, { DOZER_SESSION: '1' }]) {
      expect(homeRefusal(env, HOME, same)).toBe('DOZER_HOME is not set')
    }
  })

  it('T3 only the exact marker values count', () => {
    expect(homeRefusal({ DOZER_SESSION: '0' }, HOME, same)).toBeNull()
    expect(homeRefusal({ DOZER_SESSION: '' }, HOME, same)).toBeNull()
    expect(homeRefusal({ DOZER_TEST_COPY: 'true' }, HOME, same)).toBeNull()
  })

  it('T4 an empty or blank DOZER_HOME is refused', () => {
    expect(homeRefusal(tc(''), HOME, same)).toBe('DOZER_HOME is empty')
    expect(homeRefusal(tc('   '), HOME, same)).toBe('DOZER_HOME is empty')
  })

  it('T5 a real folder, or something inside it, is refused', () => {
    expect(homeRefusal(tc('/h/.dozer'), HOME, same)).toBe('DOZER_HOME overlaps ~/.dozer')
    expect(homeRefusal(tc('/h/.dozer/x'), HOME, same)).toBe('DOZER_HOME overlaps ~/.dozer')
    expect(homeRefusal(tc('/h/.claude/y'), HOME, same)).toBe('DOZER_HOME overlaps ~/.claude')
    // Slice 190b: the data folder of Dozer is a real folder too.
    expect(homeRefusal(tc('/h/.dozer/x'), HOME, same)).toBe('DOZER_HOME overlaps ~/.dozer')
    expect(homeRefusal(tc('/h/.dozer'), HOME, same)).toBe('DOZER_HOME overlaps ~/.dozer')
    expect(homeRefusal(tc('/h/.clauth'), HOME, same)).toBe('DOZER_HOME overlaps ~/.clauth')
  })

  it('T6 a folder that contains the real ones is refused', () => {
    expect(homeRefusal(tc('/h'), HOME, same)).toBe('DOZER_HOME overlaps ~/.dozer')
    expect(homeRefusal(tc('/'), HOME, same)).toBe('DOZER_HOME overlaps ~/.dozer')
  })

  it('T7 only a whole path segment counts', () => {
    expect(homeRefusal(tc('/h/.dozer-test'), HOME, same)).toBeNull()
    expect(homeRefusal(tc('/tmp/x'), HOME, same)).toBeNull()
    expect(homeRefusal(tc('/h/work/x'), HOME, same)).toBeNull()
  })

  it('T8 the comparison ignores case', () => {
    expect(homeRefusal(tc('/h/.DOZER'), HOME, same)).toBe('DOZER_HOME overlaps ~/.dozer')
  })

  it('T9 a link into a real folder is refused', () => {
    const real = fake((p) => (p === '/tmp/link' ? '/h/.claude' : p))
    expect(homeRefusal(tc('/tmp/link'), HOME, real)).toBe('DOZER_HOME overlaps ~/.claude')
  })

  it('T10 dots in the path are resolved', () => {
    expect(homeRefusal(tc('/h/./.dozer/../.dozer'), HOME, same)).toBe('DOZER_HOME overlaps ~/.dozer')
  })

  it('T9a a missing leaf under a link is resolved through the link', () => {
    const real = fake((p) => {
      if (p === '/x/link') return '/h/.dozer'
      if (p === '/x' || p === '/') return p
      throw new Error('ENOENT')
    })
    expect(homeRefusal(tc('/x/link/new'), HOME, real)).toBe('DOZER_HOME overlaps ~/.dozer')
  })

  it('T9b /tmp against /private/tmp compares equal', () => {
    const real = fake((p) => {
      if (p === '/') return '/'
      if (p === '/tmp') return '/private/tmp'
      throw new Error('ENOENT')
    })
    expect(homeRefusal(tc('/tmp/ref'), ['/tmp/ref/fake'], real)).toBe('DOZER_HOME overlaps ~/.dozer')
  })

  it('T9c a home that is a link and a value that is its target', () => {
    const real = fake((p) => {
      if (p === '/') return '/'
      if (p === '/sym') return '/real'
      if (p === '/real') return '/real'
      throw new Error('ENOENT')
    })
    expect(homeRefusal(tc('/real/.dozer/x'), ['/sym'], real)).toBe('DOZER_HOME overlaps ~/.dozer')
  })

  it('T9d every login home counts', () => {
    expect(homeRefusal(tc('/h/.claude'), ['/scratch', '/h'], same)).toBe('DOZER_HOME overlaps ~/.claude')
    expect(homeRefusal(tc('/tmp/x'), ['/scratch', '/h'], same)).toBeNull()
  })

  it('T9e loginHomes holds no empty value, no duplicate, and the passwd home', () => {
    const homes = loginHomes()
    expect(homes.every((h) => h !== '')).toBe(true)
    expect(new Set(homes).size).toBe(homes.length)
    expect(homes).toContain(userInfo().homedir)
  })

  it('the default realpath copes with a folder that does not exist yet', () => {
    expect(homeRefusal(tc('/tmp/dozer-40-does-not-exist/x'), ['/nonexistent-home'])).toBeNull()
  })

  it('the default realpath resolves a real link above a missing leaf', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dozer-guard-'))
    try {
      mkdirSync(join(dir, '.claude'))
      symlinkSync(join(dir, '.claude'), join(dir, 'l'))
      expect(homeRefusal(tc(join(dir, 'l', 'new')), [dir])).toBe('DOZER_HOME overlaps ~/.claude')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('src/main/index.ts (slice 40)', () => {
  const src = readFileSync(resolve(__dirname, '../src/main/index.ts'), 'utf8')

  it('T11 the guard comes before the lock and the first use of the test-copy flag, and refuses with exit 78 and the literal line', () => {
    const guard = src.indexOf('homeRefusal(process.env')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(src.indexOf('const testCopy'))
    expect(guard).toBeLessThan(src.indexOf('requestSingleInstanceLock('))
    expect(src).toContain('app.exit(78)')
    expect(src).toContain('Refused: a test copy or agent session needs a scratch DOZER_HOME (${refusal}). Nothing was started.\\n')
    const branch = src.slice(src.indexOf('if (refusal !== null) {'), src.indexOf('app.exit(78)'))
    expect(branch.length).toBeGreaterThan(0)
    expect(branch).not.toContain('log(')
  })
})

// Slice 190e, rule 4 and P14: the old variables never open real data. Lines that name an old variable on purpose end in `// old name`.
describe('old variables (slice 190e, rule 4)', () => {
  const OLD_NAMES = ['CLAUNES_HOME', 'CLAUNES_TEST_COPY', 'CLAUNES_FAKE_SDK', 'CLAUNES_AGENTS_SESSION'] // old name
  const TEXT = 'Refused: this launch uses the old CLAUNES_ variables. Use DOZER_HOME and DOZER_TEST_COPY. Nothing was started.' // old name

  it('each of the four old variables alone gives the refusal, and the text is the one of the spec', () => {
    expect(OLD_VARIABLES_REFUSAL).toBe(TEXT)
    for (const name of OLD_NAMES) expect(oldVariablesRefusal({ [name]: '1' })).toBe(TEXT)
  })

  it('an old variable with any value counts, an empty one too', () => {
    expect(oldVariablesRefusal({ CLAUNES_AGENTS_SESSION: '0' })).toBe(TEXT) // old name
    expect(oldVariablesRefusal({ CLAUNES_HOME: '' })).toBe(TEXT) // old name
  })

  it('DOZER_HOME set: the old variables are ignored (a scratch run on the new names)', () => {
    for (const name of OLD_NAMES) expect(oldVariablesRefusal({ DOZER_HOME: '/tmp/s', [name]: '1' })).toBeNull()
  })

  it('no old variable: no refusal', () => {
    expect(oldVariablesRefusal({})).toBeNull()
    expect(oldVariablesRefusal({ DOZER_TEST_COPY: '1', DOZER_HOME: '/tmp/s' })).toBeNull()
    expect(oldVariablesRefusal({ CLAUNES_ELSE: '1' })).toBeNull() // old name
  })

  it('with DOZER_HOME in scratch and DOZER_TEST_COPY=1 the launch starts', () => {
    const env = { DOZER_TEST_COPY: '1', DOZER_HOME: '/tmp/x' }
    expect(oldVariablesRefusal(env)).toBeNull()
    expect(homeRefusal(env, HOME, same)).toBeNull()
  })

  it('a test copy with only DOZER_TEST_COPY is refused for the missing DOZER_HOME', () => {
    expect(homeRefusal({ DOZER_TEST_COPY: '1' }, HOME, same)).toBe('DOZER_HOME is not set')
  })

  it('the old data folder is still a real folder', () => {
    expect(homeRefusal({ DOZER_TEST_COPY: '1', DOZER_HOME: '/h/.claunes/x' }, HOME, same)).toBe('DOZER_HOME overlaps ~/.claunes') // old name
    expect(homeRefusal({ DOZER_TEST_COPY: '1', DOZER_HOME: '/h/.claunes' }, HOME, same)).toBe('DOZER_HOME overlaps ~/.claunes') // old name
    expect(homeRefusal({ DOZER_TEST_COPY: '1', DOZER_HOME: '/h/.dozer/x' }, HOME, same)).toBe('DOZER_HOME overlaps ~/.dozer')
    expect(homeRefusal({ DOZER_TEST_COPY: '1', DOZER_HOME: '/h/.clauth' }, HOME, same)).toBe('DOZER_HOME overlaps ~/.clauth')
  })
})

describe('DOZER_TEST_OLD_HOME (slice 190e, rule 5)', () => {
  const env = (old: string | undefined, home = '/tmp/s/new') => ({ DOZER_TEST_COPY: '1', DOZER_HOME: home, DOZER_TEST_OLD_HOME: old })

  it('not set: nothing to check', () => {
    expect(testOldHomeRefusal({ DOZER_TEST_COPY: '1', DOZER_HOME: '/tmp/s/new' }, HOME, same)).toBeNull()
  })

  it('a folder next to DOZER_HOME is fine', () => {
    expect(testOldHomeRefusal(env('/tmp/s/old'), HOME, same)).toBeNull()
  })

  it('a real folder is refused, so a test copy can never move the real data', () => {
    expect(testOldHomeRefusal(env('/h/.claunes'), HOME, same)).toBe('DOZER_TEST_OLD_HOME overlaps ~/.claunes') // old name
    expect(testOldHomeRefusal(env('/h/.claude/x'), HOME, same)).toBe('DOZER_TEST_OLD_HOME overlaps ~/.claude')
    expect(testOldHomeRefusal(env('/h'), HOME, same)).toBe('DOZER_TEST_OLD_HOME overlaps ~/.dozer')
  })

  it('empty, or not next to DOZER_HOME, is refused', () => {
    expect(testOldHomeRefusal(env('  '), HOME, same)).toBe('DOZER_TEST_OLD_HOME is empty')
    expect(testOldHomeRefusal(env('/tmp/other/old'), HOME, same)).toBe('DOZER_TEST_OLD_HOME must be a folder next to DOZER_HOME')
    expect(testOldHomeRefusal(env('/tmp/s/new'), HOME, same)).toBe('DOZER_TEST_OLD_HOME must be a folder next to DOZER_HOME')
  })

  it('a link to DOZER_HOME beside it is fine: the state after a move, at a restart with the same variables', () => {
    const root = mkdtempSync(join(tmpdir(), 'dozer-oldhome-'))
    try {
      mkdirSync(join(root, 'new'))
      symlinkSync(join(root, 'new'), join(root, 'old'), 'dir')
      expect(testOldHomeRefusal({ DOZER_TEST_COPY: '1', DOZER_HOME: join(root, 'new'), DOZER_TEST_OLD_HOME: join(root, 'old') }, [join(root, 'nohome')])).toBeNull()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('outside a test copy it is ignored (the move never reads it)', () => {
    expect(testOldHomeRefusal({ DOZER_HOME: '/tmp/s/new', DOZER_TEST_OLD_HOME: '/h/.claunes' }, HOME, same)).toBeNull() // old name
  })
})
