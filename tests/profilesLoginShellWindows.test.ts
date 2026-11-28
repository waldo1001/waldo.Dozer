import { describe, expect, it, vi } from 'vitest'

const execFile = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ execFile }))

import { captureLoginShellPath } from '../src/main/profiles/loginShell'

describe('login shell PATH on Windows (slice 116, B6)', () => {
  it('resolves undefined and runs nothing', async () => {
    expect(await captureLoginShellPath(undefined, 'win32')).toBeUndefined()
    expect(execFile).not.toHaveBeenCalled()
  })
})
