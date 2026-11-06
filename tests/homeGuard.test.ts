import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { homeRefusal } from '../src/main/platform/homeGuard'

const HOME = '/h'
const same = (p: string): string => p
const tc = (home: string | undefined) => ({ CLAUNES_TEST_COPY: '1', CLAUNES_HOME: home })

describe('homeRefusal (slice 40)', () => {
  it('T1 the normal app is never refused, whatever CLAUNES_HOME holds', () => {
    expect(homeRefusal({}, HOME, same)).toBeNull()
    expect(homeRefusal({ CLAUNES_HOME: '/h/.claunes' }, HOME, same)).toBeNull()
  })

  it('T2 a test copy, the fake SDK and an agent session need CLAUNES_HOME', () => {
    for (const env of [{ CLAUNES_TEST_COPY: '1' }, { CLAUNES_FAKE_SDK: '1' }, { CLAUNES_AGENTS_SESSION: '1' }]) {
      expect(homeRefusal(env, HOME, same)).toBe('CLAUNES_HOME is not set')
    }
  })

  it('T3 only the exact marker values count', () => {
    expect(homeRefusal({ CLAUNES_AGENTS_SESSION: '0' }, HOME, same)).toBeNull()
    expect(homeRefusal({ CLAUNES_AGENTS_SESSION: '' }, HOME, same)).toBeNull()
    expect(homeRefusal({ CLAUNES_TEST_COPY: 'true' }, HOME, same)).toBeNull()
  })

  it('T4 an empty or blank CLAUNES_HOME is refused', () => {
    expect(homeRefusal(tc(''), HOME, same)).toBe('CLAUNES_HOME is empty')
    expect(homeRefusal(tc('   '), HOME, same)).toBe('CLAUNES_HOME is empty')
  })

  it('T5 a real folder, or something inside it, is refused', () => {
    expect(homeRefusal(tc('/h/.claunes'), HOME, same)).toBe('CLAUNES_HOME overlaps ~/.claunes')
    expect(homeRefusal(tc('/h/.claunes/x'), HOME, same)).toBe('CLAUNES_HOME overlaps ~/.claunes')
    expect(homeRefusal(tc('/h/.claude/y'), HOME, same)).toBe('CLAUNES_HOME overlaps ~/.claude')
    expect(homeRefusal(tc('/h/.clauth'), HOME, same)).toBe('CLAUNES_HOME overlaps ~/.clauth')
  })

  it('T6 a folder that contains the real ones is refused', () => {
    expect(homeRefusal(tc('/h'), HOME, same)).toBe('CLAUNES_HOME overlaps ~/.claunes')
    expect(homeRefusal(tc('/'), HOME, same)).toBe('CLAUNES_HOME overlaps ~/.claunes')
  })

  it('T7 only a whole path segment counts', () => {
    expect(homeRefusal(tc('/h/.claunes-test'), HOME, same)).toBeNull()
    expect(homeRefusal(tc('/tmp/x'), HOME, same)).toBeNull()
    expect(homeRefusal(tc('/h/work/x'), HOME, same)).toBeNull()
  })

  it('T8 the comparison ignores case', () => {
    expect(homeRefusal(tc('/h/.CLAUNES'), HOME, same)).toBe('CLAUNES_HOME overlaps ~/.claunes')
  })

  it('T9 a link into a real folder is refused', () => {
    const real = (p: string): string => (p === '/tmp/link' ? '/h/.claude' : p)
    expect(homeRefusal(tc('/tmp/link'), HOME, real)).toBe('CLAUNES_HOME overlaps ~/.claude')
  })

  it('T10 dots in the path are resolved', () => {
    expect(homeRefusal(tc('/h/./.claunes/../.claunes'), HOME, same)).toBe('CLAUNES_HOME overlaps ~/.claunes')
  })

  it('the default realpath copes with a folder that does not exist yet', () => {
    expect(homeRefusal(tc('/tmp/claunes-40-does-not-exist/x'), '/nonexistent-home')).toBeNull()
  })
})

describe('src/main/index.ts (slice 40)', () => {
  const src = readFileSync(resolve(__dirname, '../src/main/index.ts'), 'utf8')

  it('T11 the guard is the first statement and refuses with exit 78 and the literal line', () => {
    const guard = src.indexOf('homeRefusal(process.env')
    expect(guard).toBeGreaterThan(-1)
    expect(guard).toBeLessThan(src.indexOf('const testCopy'))
    expect(guard).toBeLessThan(src.indexOf('requestSingleInstanceLock('))
    expect(src).toContain('app.exit(78)')
    expect(src).toContain('Refused: a test copy or agent session needs a scratch CLAUNES_HOME (${refusal}). Nothing was started.\\n')
    const branch = src.slice(src.indexOf('if (refusal !== null) {'), src.indexOf('app.exit(78)'))
    expect(branch.length).toBeGreaterThan(0)
    expect(branch).not.toContain('log(')
  })
})
