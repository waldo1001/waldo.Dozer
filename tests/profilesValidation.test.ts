import { describe, expect, it } from 'vitest'
import { SHARED_ITEMS, type McpServerOption } from '../src/shared/contracts'
import { DEFAULT_SHARED_ITEMS, SHARED_PREFIX, blankProfileValues, sharedPrefixApplies, mcpChoices, toggleInList, validateProfileForm, type ProfileFormValues } from '../src/renderer/src/profiles/validation'
import { makeAccount, makeProfile } from './authFakes'

const accounts = [makeAccount({ id: 'a1', label: 'Test-A' }), makeAccount({ id: 'a2', label: 'Test-B', deletedAt: '2026-11-05T00:00:00.000Z' })]
const values = (overrides: Partial<ProfileFormValues> = {}): ProfileFormValues => ({
  name: 'Test-A',
  color: '#336699',
  icon: 'A',
  accountId: 'a1',
  sharedItems: [...SHARED_ITEMS],
  mcpServerNames: [],
  telemetryEnabled: true,
  chromeEnabled: false,
  browserMode: 'standard',
  defaultModel: '',
  defaultPermissionMode: 'default',
  ...overrides
})
const others = [makeProfile({ id: 'x', name: 'Test-D', accountId: 'a1' })]

describe('validateProfileForm', () => {
  it('accepts a good form', () => {
    expect(validateProfileForm(values(), others, accounts, null)).toEqual({})
  })

  it('name: 1 to 40 characters, trimmed', () => {
    expect(validateProfileForm(values({ name: '   ' }), others, accounts, null).name).toMatch(/1 to 40/)
    expect(validateProfileForm(values({ name: 'x'.repeat(41) }), others, accounts, null).name).toMatch(/1 to 40/)
    expect(validateProfileForm(values({ name: 'x'.repeat(40) }), others, accounts, null).name).toBeUndefined()
  })

  it('name: unique among profiles, ignoring case, but not against itself when editing', () => {
    expect(validateProfileForm(values({ name: 'test-d' }), others, accounts, null).name).toMatch(/already exists/)
    expect(validateProfileForm(values({ name: 'Test-D' }), others, accounts, 'x').name).toBeUndefined()
  })

  it('color must look like #rrggbb', () => {
    expect(validateProfileForm(values({ color: 'red' }), others, accounts, null).color).toBeDefined()
    expect(validateProfileForm(values({ color: '#abc' }), others, accounts, null).color).toBeDefined()
    expect(validateProfileForm(values({ color: '#AbCdEf' }), others, accounts, null).color).toBeUndefined()
  })

  it('icon is exactly one grapheme (emoji with joiners counts as one)', () => {
    expect(validateProfileForm(values({ icon: '' }), others, accounts, null).icon).toBeDefined()
    expect(validateProfileForm(values({ icon: 'AB' }), others, accounts, null).icon).toBeDefined()
    expect(validateProfileForm(values({ icon: '🧑‍💻' }), others, accounts, null).icon).toBeUndefined()
  })

  it('the account is required (decision 62) and must be a live one', () => {
    expect(validateProfileForm(values({ accountId: null }), others, accounts, null).accountId).toMatch(/choose an account/i)
    expect(validateProfileForm(values({ accountId: 'nope' }), others, accounts, null).accountId).toMatch(/does not exist/i)
    expect(validateProfileForm(values({ accountId: 'a2' }), others, accounts, null).accountId).toMatch(/does not exist/i)
    expect(validateProfileForm(values({ accountId: 'a1' }), others, accounts, null).accountId).toBeUndefined()
  })

  it('bypassPermissions is refused', () => {
    expect(validateProfileForm(values({ defaultPermissionMode: 'bypassPermissions' }), others, accounts, null).defaultPermissionMode).toBeDefined()
  })
})

describe('shared items (decision 9)', () => {
  it('a new profile shares all six items from ~/.claude', () => {
    expect(DEFAULT_SHARED_ITEMS).toEqual([...SHARED_ITEMS])
    expect(DEFAULT_SHARED_ITEMS).toHaveLength(6)
  })
  it('toggleInList adds or removes one entry without touching the others or the input', () => {
    const list = ['a', 'b']
    expect(toggleInList(list, 'b')).toEqual(['a'])
    expect(toggleInList(list, 'c')).toEqual(['a', 'b', 'c'])
    expect(list).toEqual(['a', 'b'])
  })
})

describe('blankProfileValues (the ordinary New profile form)', () => {
  it('shares all six items, selects no MCP server, leaves telemetry on and takes the given account', () => {
    expect(blankProfileValues('a1')).toMatchObject({ name: '', icon: '', accountId: 'a1', mcpServerNames: [], telemetryEnabled: true, defaultModel: '', defaultPermissionMode: 'default' })
    expect(blankProfileValues(null).accountId).toBeNull()
    expect(blankProfileValues('a1').sharedItems).toEqual([...SHARED_ITEMS])
  })
  it('hands out its own list, so a form cannot change the shared default', () => {
    blankProfileValues('a1').sharedItems.pop()
    expect(DEFAULT_SHARED_ITEMS).toHaveLength(6)
  })
})

describe('mcpChoices (the checklist behind accounts.mcpServers())', () => {
  const options: McpServerOption[] = [
    { name: 'files', source: '~/.claude.json', transport: 'stdio', hasSecrets: false },
    { name: 'crm', source: '~/.claude.json', transport: 'http', hasSecrets: true }
  ]
  it('lists every server with its secrets marker and whether it is selected', () => {
    expect(mcpChoices(options, ['crm'])).toEqual([
      { name: 'crm', source: '~/.claude.json', transport: 'http', hasSecrets: true, selected: true, missing: false },
      { name: 'files', source: '~/.claude.json', transport: 'stdio', hasSecrets: false, selected: false, missing: false }
    ])
  })
  it('keeps a selected server that is no longer configured, marked missing, so it can be unchecked', () => {
    const choices = mcpChoices(options, ['old-one'])
    expect(choices.find((c) => c.name === 'old-one')).toMatchObject({ selected: true, missing: true, hasSecrets: false })
    expect(choices).toHaveLength(3)
  })
  it('is empty without servers and selection', () => {
    expect(mcpChoices([], [])).toEqual([])
  })
})

describe('the shared: prefix (decision 64)', () => {
  it('applies when skills, agents or commands are shared, and only then', () => {
    expect(SHARED_PREFIX).toBe('shared:')
    expect(sharedPrefixApplies(['skills'])).toBe(true)
    expect(sharedPrefixApplies(['plugins', 'commands'])).toBe(true)
    expect(sharedPrefixApplies(['agents'])).toBe(true)
    expect(sharedPrefixApplies(['plugins', 'CLAUDE.md', 'settings.json'])).toBe(false)
    expect(sharedPrefixApplies([])).toBe(false)
  })
})
