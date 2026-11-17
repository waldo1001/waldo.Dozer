import { describe, expect, it } from 'vitest'
import { builtinNames, copilotSkillRows, DANGEROUS_COPILOT_COMMANDS, isDangerousCommand, looseSlashName, slashOf } from '../src/main/sessions/copilot/skills'

// Slice 82b, B4.1, B4.3, B4.4 (P10, P12, P17): the skills Copilot reports as rows, the built-in names, and the slash token.
const root = '/tmp/claunes-test/source/skills'

describe('B4.1: copilotSkillRows', () => {
  it('orders Your skills, Project skills and Copilot skills, leaves out disabled and not user-invocable skills, and lets commandName win', () => {
    const data = {
      skills: [
        { name: 'zeta', description: 'Z', source: 'custom', path: `${root}/zeta/SKILL.md`, enabled: true, userInvocable: true },
        { name: 'proj', description: 'P', source: 'project', path: '/tmp/work/.claude/skills/proj/SKILL.md', enabled: true, userInvocable: true },
        { name: 'built', description: 'B', source: 'builtin', enabled: true, userInvocable: true },
        { name: 'alpha', commandName: 'alpha-cmd', description: 'A', source: 'personal-agents', enabled: true, userInvocable: true },
        { name: 'off', source: 'custom', path: `${root}/off/SKILL.md`, enabled: false, userInvocable: true },
        { name: 'hidden', source: 'custom', path: `${root}/hidden/SKILL.md`, enabled: true, userInvocable: false }
      ]
    }
    const rows = copilotSkillRows(data, [root])
    expect(rows.map((r) => [r.group, r.name])).toEqual([
      ['Your skills', 'alpha-cmd'],
      ['Your skills', 'zeta'],
      ['Project skills', 'proj'],
      ['Copilot skills', 'built']
    ])
    expect(rows[1]).toEqual({ name: 'zeta', description: 'Z', argumentHint: '', builtin: false, aliases: [], group: 'Your skills' })
  })

  it('a path next to the root (not below it) is not Your skills; the first of a duplicate row name wins; garbage gives no rows', () => {
    const rows = copilotSkillRows({ skills: [{ name: 'a', source: 'custom', path: `${root}-x/a/SKILL.md` }, { name: 'a', source: 'project' }, { name: '', source: 'project' }, 'x', null] }, [root])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: 'a', group: 'Copilot skills' })
    expect(copilotSkillRows(null, [root])).toEqual([])
    expect(copilotSkillRows({ skills: 'x' }, [root])).toEqual([])
  })
})

describe('B4.4: slashOf', () => {
  it('reads the first token and the rest', () => {
    expect(slashOf('/probe-skill go now')).toEqual({ name: 'probe-skill', input: 'go now' })
    expect(slashOf('  /help')).toEqual({ name: 'help', input: '' })
    expect(slashOf('/ns:skill_1 x')).toEqual({ name: 'ns:skill_1', input: 'x' })
  })

  it('a path, a slash in the middle and a double slash are not slash messages', () => {
    expect(slashOf('/Users/x.ts fails')).toBeNull()
    expect(slashOf('a /help')).toBeNull()
    expect(slashOf('//x')).toBeNull()
    expect(slashOf('')).toBeNull()
    expect(slashOf('/')).toBeNull()
  })
})

describe('B4.3: builtinNames', () => {
  it('holds the names and aliases of the built-in commands, lower case', () => {
    const names = builtinNames({ commands: [{ name: 'Logout', kind: 'builtin' }, { name: 'allow-all', aliases: ['yolo'], kind: 'builtin' }, { name: 's', kind: 'skill' }] })
    expect([...names].sort()).toEqual(['allow-all', 'logout', 'yolo'])
    expect(builtinNames(null).size).toBe(0)
  })
})

describe('the deny set and the loose name', () => {
  it('the deny set is the fixed lower-case list and matches in any case', () => {
    expect([...DANGEROUS_COPILOT_COMMANDS]).toEqual(['logout', 'login', 'allow-all', 'yolo', 'user', 'add-dir', 'mcp', 'agent', 'delegate', 'share', 'reset-allowed-tools', 'experimental', 'feedback', 'exit', 'quit'])
    expect(isDangerousCommand('LogOut')).toBe(true)
    expect(isDangerousCommand('probe-skill')).toBe(false)
  })

  it('looseSlashName strips trailing punctuation and rejects paths and plain text', () => {
    expect(looseSlashName('/logout.')).toBe('logout')
    expect(looseSlashName('  /allow-all! now')).toBe('allow-all')
    expect(looseSlashName('/exit?')).toBe('exit')
    expect(looseSlashName('/probe-skill go')).toBe('probe-skill')
    expect(looseSlashName('/Users/x.ts fails')).toBeNull()
    expect(looseSlashName('//x')).toBeNull()
    expect(looseSlashName('logout')).toBeNull()
    expect(looseSlashName('/.')).toBeNull()
    expect(looseSlashName('')).toBeNull()
  })
})
