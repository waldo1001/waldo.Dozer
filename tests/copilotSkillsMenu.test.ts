import { describe, expect, it } from 'vitest'
import { codexGroups } from '../src/renderer/src/chat/codex/codexSkillsMenu'
import { menuGroups } from '../src/renderer/src/chat/copilot/copilotSkillsMenu'
import { matchCommands } from '../src/shared/slashCommands'
import type { CommandRow } from '../src/shared/contracts'

// Slice 82c (B7.2): the `/` menu of a Copilot session: the groups the rows carry, Claude menus unchanged.
const row = (name: string, group?: string, builtin = false): CommandRow => ({ name, description: `${name} skill`, argumentHint: '', builtin, aliases: [], ...(group ? { group } : {}) })

describe('menuGroups', () => {
  it('Copilot rows with groups show Your, Project, Copilot skills (empty query), rows sorted by name', () => {
    const rows = [row('z-sys', 'Copilot skills'), row('b', 'Your skills'), row('proj', 'Project skills'), row('a', 'Your skills')]
    const groups = menuGroups(matchCommands(rows, ''), false)
    expect(groups.map((g) => g.title)).toEqual(['Your skills', 'Project skills', 'Copilot skills'])
    expect(groups[0]?.rows.map((r) => r.name)).toEqual(['a', 'b'])
  })

  it('Claude rows without groups come back unchanged', () => {
    const matched = matchCommands([row('review'), row('init'), row('help', undefined, true)], '')
    expect(menuGroups(matched, false)).toEqual(matched)
    const typed = matchCommands([row('review'), row('init')], 'rev')
    expect(menuGroups(typed, false)).toEqual(typed)
  })

  it('a typed query over Copilot rows stays one untitled ranked group', () => {
    const groups = menuGroups(matchCommands([row('probe-skill', 'Your skills'), row('proj', 'Copilot skills')], 'pro'), false)
    expect(groups).toHaveLength(1)
    expect(groups[0]?.title).toBeNull()
  })

  it('with codex true it equals codexGroups', () => {
    const matched = matchCommands([row('a', 'Codex skills'), row('b', 'Your skills'), row('plain')], '')
    expect(menuGroups(matched, true)).toEqual(codexGroups(matched))
  })
})
