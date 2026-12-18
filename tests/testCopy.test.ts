import { describe, expect, it } from 'vitest'
import { TEST_COPY_BANNER, TEST_COPY_TITLE, isTestCopy, testCopyFromSearch, windowTitle } from '../src/shared/testCopy'

describe('isTestCopy', () => {
  it('is true for DOZER_TEST_COPY=1 or DOZER_FAKE_SDK=1', () => {
    expect(isTestCopy({ DOZER_TEST_COPY: '1' })).toBe(true)
    expect(isTestCopy({ DOZER_FAKE_SDK: '1' })).toBe(true)
    expect(isTestCopy({ DOZER_TEST_COPY: '1', DOZER_FAKE_SDK: '1' })).toBe(true)
  })
  it('is false for a normal launch, and for values other than exactly 1', () => {
    expect(isTestCopy({})).toBe(false)
    expect(isTestCopy({ HOME: '/h', DOZER_HOME: '/x' })).toBe(false)
    expect(isTestCopy({ DOZER_TEST_COPY: '0' })).toBe(false)
    expect(isTestCopy({ DOZER_TEST_COPY: '', DOZER_FAKE_SDK: 'true' })).toBe(false)
    expect(isTestCopy({ DOZER_TEST_COPY: undefined })).toBe(false)
  })
})

describe('windowTitle', () => {
  it('is plain for the real app and says TEST COPY for a test copy', () => {
    expect(windowTitle(false)).toBe('Dozer')
    expect(windowTitle(true)).toBe('Dozer — TEST COPY')
    expect(TEST_COPY_TITLE).toBe('Dozer — TEST COPY')
  })
})

describe('testCopyFromSearch', () => {
  it('reads the flag the main process puts on the renderer URL', () => {
    expect(testCopyFromSearch('?testCopy=1')).toBe(true)
    expect(testCopyFromSearch('?x=2&testCopy=1')).toBe(true)
  })
  it('is false without it', () => {
    expect(testCopyFromSearch('')).toBe(false)
    expect(testCopyFromSearch('?testCopy=0')).toBe(false)
    expect(testCopyFromSearch('?other=1')).toBe(false)
  })
  it('has the banner text waldo asked for', () => {
    expect(TEST_COPY_BANNER).toBe('Test copy — not your real app')
  })
})
