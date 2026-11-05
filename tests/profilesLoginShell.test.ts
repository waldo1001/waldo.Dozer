import { describe, expect, it } from 'vitest'
import { captureLoginShellPath, getLoginShellPath } from '../src/main/profiles/loginShell'

describe('login shell PATH', () => {
  it('returns the PATH printed by the shell', async () => {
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
