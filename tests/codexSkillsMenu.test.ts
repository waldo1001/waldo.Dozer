import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { codexGroups, groupRows, pickText, skillPickText } from '../src/renderer/src/chat/codex/codexSkillsMenu'
import { SlashMenu } from '../src/renderer/src/chat/SlashMenu'
import { matchCommands } from '../src/shared/slashCommands'
import type { CommandRow } from '../src/shared/contracts'

// Slice 73b (B6): the `/` menu of a Codex session: the three skill groups, `$name` picks, the note of an empty list.
const row = (name: string, group?: string, builtin = false): CommandRow => ({ name, description: `${name} skill`, argumentHint: '', builtin, aliases: [], ...(group ? { group } : {}) })
const noop = (): void => undefined

describe('skillPickText', () => {
  it('a pick inserts $name and a space', () => {
    expect(skillPickText('probe')).toBe('$probe ')
    expect(skillPickText('probe-skill')).toBe('$probe-skill ')
  })
})

describe('pickText (what the Composer inserts)', () => {
  it('a Codex pick is $name, a Claude pick stays /name', () => {
    expect(pickText('probe', true)).toBe('$probe ')
    expect(pickText('probe', false)).toBe('/probe ')
  })
})

describe('groupRows', () => {
  it('orders the groups Your skills, Project skills, Codex skills and sorts the rows by name', () => {
    const groups = groupRows([row('z', 'Codex skills'), row('b', 'Project skills'), row('y', 'Your skills'), row('a', 'Your skills')])
    expect(groups.map((g) => g.title)).toEqual(['Your skills', 'Project skills', 'Codex skills'])
    expect(groups[0]?.rows.map((r) => r.name)).toEqual(['a', 'y'])
  })

  it('leaves out an empty group and keeps rows without a group in the groups of today', () => {
    const groups = groupRows([row('mine', 'Your skills'), row('plain'), row('built', undefined, true)])
    expect(groups.map((g) => g.title)).toEqual(['Your skills', 'Skills and commands', 'Built-in'])
    expect(groups[1]?.rows.map((r) => r.name)).toEqual(['plain'])
    expect(groups[2]?.rows.map((r) => r.name)).toEqual(['built'])
  })

  it('an unknown group title comes after the known ones, as given', () => {
    expect(groupRows([row('a', 'Other'), row('b', 'Codex skills')]).map((g) => g.title)).toEqual(['Codex skills', 'Other'])
  })
})

describe('codexGroups', () => {
  const rows = [row('b-sys', 'Codex skills'), row('proj', 'Project skills'), row('probe-skill', 'Your skills')]

  it('an empty query shows the three groups in order', () => {
    expect(codexGroups(matchCommands(rows, '')).map((g) => g.title)).toEqual(['Your skills', 'Project skills', 'Codex skills'])
  })

  it('a typed query stays one untitled group in rank order', () => {
    const groups = codexGroups(matchCommands(rows, 'pro'))
    expect(groups).toHaveLength(1)
    expect(groups[0]?.title).toBeNull()
    expect(groups[0]?.rows.map((r) => r.name)).toEqual(['probe-skill', 'proj'])
  })
})

describe('SlashMenu in a Codex session', () => {
  const render = (props: Record<string, unknown>): string =>
    renderToStaticMarkup(createElement(SlashMenu, { highlight: 0, onHighlight: noop, onPick: noop, ...props } as never))

  it('shows the note of an empty list instead of "No matching commands"', () => {
    const out = render({ list: { state: 'ready', commands: [], note: 'Skills appear after the first message.' }, groups: [] })
    expect(out).toContain('Skills appear after the first message.')
    expect(out).not.toContain('No matching commands')
  })

  it('names rows with the sigil it is given', () => {
    const r = row('probe-skill', 'Your skills')
    const out = render({ list: { state: 'ready', commands: [r] }, groups: groupRows([r]), sigil: '$' })
    expect(out).toContain('Your skills')
    expect(out).toContain('<b class="slash-name">$probe-skill</b>')
  })

  it('keeps the slash without a sigil', () => {
    const r = row('review')
    expect(render({ list: { state: 'ready', commands: [r] }, groups: groupRows([r]) })).toContain('<b class="slash-name">/review</b>')
  })
})
