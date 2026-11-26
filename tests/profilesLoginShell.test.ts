import { describe, expect, it } from 'vitest'
import { captureLoginShellPath, getLoginShellPath } from '../src/main/profiles/loginShell'

describe('login shell PATH', () => {
  // No /bin/sh on Windows; a Windows login shell is a later slice.
  it.skipIf(process.platform === 'win32')('returns the PATH printed by the shell', async () => {
    const path = await captureLoginShellPath('/bin/sh')
    expect(path).toBeDefined()
    expect(path).toContain('/usr/bin')
  })

  it('returns undefined when the shell cannot be run', async () => {
    expect(await captureLoginShellPath('/nonexistent/shell')).toBeUndefined()
  })

  it('caches the first capture', async () => {
    expect(getLoginShellPath()).toBe(getLoginShellPath())
  })
})
