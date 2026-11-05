import { describe, expect, it } from 'vitest'
import { LEGACY_DEFAULT_NAMES, isSourceOnly, migrateDefaultProfile, sourceOnlyMessage } from '../src/shared/sourceOnly'

describe('isSourceOnly (decision 60)', () => {
  it('is true only for an explicit sessionsAllowed: false; absent means sessions are allowed', () => {
    expect(isSourceOnly({ sessionsAllowed: false })).toBe(true)
    expect(isSourceOnly({ sessionsAllowed: true })).toBe(false)
    expect(isSourceOnly({})).toBe(false)
  })
})

describe('sourceOnlyMessage', () => {
  it('names the profile and says what Claunes will not do', () => {
    expect(sourceOnlyMessage('~/.claude', 'sessions')).toMatch(/"~\/\.claude".*source-only.*clauth.*does not start, resume or send/s)
    expect(sourceOnlyMessage('~/.claude', 'login')).toMatch(/log in or log out/)
    expect(sourceOnlyMessage('~/.claude', 'mcp')).toMatch(/MCP/)
    expect(sourceOnlyMessage('~/.claude', 'cleanup')).toMatch(/settings/)
  })
})

describe('migrateDefaultProfile', () => {
  const legacy = { name: 'Dynex', lastAuthState: 'logged_in' as const, lastAccountEmail: 'a@b.c', lastAuthCheckedAt: '2026-11-05T10:00:00.000Z', pendingAccountChange: null }

  it('renames the legacy names with the new icon and color and goes source-only', () => {
    for (const name of LEGACY_DEFAULT_NAMES) {
      expect(migrateDefaultProfile({ ...legacy, name })).toMatchObject({ name: '~/.claude', icon: '~', color: '#8a8a8a', sessionsAllowed: false })
    }
  })

  it('resets the account state it stored, so a stale needs_login can never reach Needs me', () => {
    expect(migrateDefaultProfile({ ...legacy, lastAuthState: 'needs_login', pendingAccountChange: { from: 'a', to: 'b', since: 'x' } })).toMatchObject({
      lastAuthState: 'unknown',
      lastAccountEmail: null,
      lastAuthCheckedAt: null,
      pendingAccountChange: null
    })
  })

  it('keeps a name the user chose (and its icon and color) but still goes source-only', () => {
    const changes = migrateDefaultProfile({ ...legacy, name: 'My home folder' })!
    expect(changes.sessionsAllowed).toBe(false)
    expect(changes).not.toHaveProperty('name')
    expect(changes).not.toHaveProperty('icon')
    expect(changes).not.toHaveProperty('color')
  })

  it('is idempotent: a migrated profile needs nothing', () => {
    expect(migrateDefaultProfile({ name: '~/.claude', sessionsAllowed: false, lastAuthState: 'unknown', lastAccountEmail: null, lastAuthCheckedAt: null, pendingAccountChange: null })).toBeNull()
  })
})
