import { describe, expect, it } from 'vitest'
import { codexArgvExposure, codexServerArgs } from '../src/main/codex/startArgs'

describe('codexServerArgs', () => {
  it('is exactly the eleven elements of the spec', () => {
    expect(codexServerArgs()).toEqual([
      'app-server',
      '-c', 'analytics.enabled=false',
      '-c', 'feedback.enabled=false',
      '-c', 'check_for_update_on_startup=false',
      '-c', 'cli_auth_credentials_store="file"',
      '-c', 'mcp_oauth_credentials_store="file"'
    ])
  })

  it('exposes only those literals on the command line (decision 80)', () => {
    expect(codexArgvExposure(codexServerArgs())).toBe(
      'app-server -c analytics.enabled=false -c feedback.enabled=false -c check_for_update_on_startup=false -c cli_auth_credentials_store="file" -c mcp_oauth_credentials_store="file"'
    )
  })
})
