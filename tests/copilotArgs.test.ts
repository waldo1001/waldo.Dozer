import { describe, expect, it } from 'vitest'
import { copilotArgvExposure, copilotRuntimeArgs } from '../src/main/copilot/args'

describe('copilot runtime arguments (slice 69a, B5)', () => {
  it('is exactly the remote-sync switch, and the argv holds nothing else', () => {
    expect(copilotRuntimeArgs()).toEqual(['--no-remote-export'])
    expect(copilotArgvExposure(copilotRuntimeArgs())).toBe('--no-remote-export')
  })
})
