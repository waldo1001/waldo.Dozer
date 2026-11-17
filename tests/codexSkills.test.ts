import { describe, expect, it } from 'vitest'
import type { Account, PermissionAnswer, SessionSummary } from '../src/shared/contracts'
import { transition } from '../src/shared/sessionState'
import { createCodexRunner } from '../src/main/sessions/codex/runner'
import type { CodexHost } from '../src/main/sessions/codex/host'
import type { CodexSetup } from '../src/main/sessions/codex/setup'
import type { UserInput } from '../src/main/sessions/codex/translate'
import { createFakeCodex } from './fakes/fakeCodex'
import { scriptThreads, type ThreadsHandle } from './fakes/fakeCodexThreads'
import { skillInputs, skillRows } from '../src/main/sessions/codex/skills'

// Slice 73a, B5: the skills Codex reports, as `/` menu rows, and the `$name` inputs of a message.

const entry = (name: string, path: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ name, description: `about ${name}`, path, scope: 'user', enabled: true, ...extra })

describe('skillRows', () => {
  const roots = { user: ['/home/u/.claude/skills'], system: '/codex/skills/.system' }
  const data = {
    data: [
      { cwd: '/proj', skills: [entry('zed', '/codex/skills/.system/zed/SKILL.md'), entry('proj', '/proj/.codex/skills/proj/SKILL.md'), entry('mine', '/home/u/.claude/skills/mine/SKILL.md'), entry('off', '/home/u/.claude/skills/off/SKILL.md', { enabled: false })], errors: [] }
    ]
  }

  it('gives Your, Project and Codex rows in that order; a disabled skill is left out', () => {
    const rows = skillRows(data, roots)
    expect(rows.map((r) => [r.name, r.group])).toEqual([
      ['mine', 'Your skills'],
      ['proj', 'Project skills'],
      ['zed', 'Codex skills']
    ])
    expect(rows[0]).toEqual({ name: 'mine', description: 'about mine', argumentHint: '', builtin: false, aliases: [], group: 'Your skills' })
  })

  it('sorts by name inside a group and de-duplicates by name', () => {
    const rows = skillRows({ data: [{ skills: [entry('b', '/home/u/.claude/skills/b/SKILL.md'), entry('a', '/home/u/.claude/skills/a/SKILL.md'), entry('a', '/home/u/.claude/skills/a/SKILL.md')] }] }, roots)
    expect(rows.map((r) => r.name)).toEqual(['a', 'b'])
  })

  it('anything that is not a skills answer gives no rows', () => {
    expect(skillRows(null, roots)).toEqual([])
    expect(skillRows({ data: 'x' }, roots)).toEqual([])
  })

  it('a path that only starts like a root is not under it', () => {
    const rows = skillRows({ data: [{ skills: [entry('x', '/home/u/.claude/skills-other/x/SKILL.md')] }] }, roots)
    expect(rows[0]?.group).toBe('Project skills')
  })
})

describe('skillInputs', () => {
  it('gives one item for a skill named twice; unknown names stay plain text', () => {
    const items = skillInputs('use $a and $a, not $zz', [{ name: 'a', path: '/s/a/SKILL.md' }])
    expect(items).toEqual([{ type: 'skill', name: 'a', path: '/s/a/SKILL.md' }])
  })

  it('finds names with a dash and no skill without a dollar', () => {
    expect(skillInputs('run $probe-skill now', [{ name: 'probe-skill', path: '/p' }])).toEqual([{ type: 'skill', name: 'probe-skill', path: '/p' }])
    expect(skillInputs('nothing here', [{ name: 'probe-skill', path: '/p' }])).toEqual([])
  })

  it('does not take a longer word for a shorter skill name', () => {
    expect(skillInputs('see $probe-skill-two', [{ name: 'probe', path: '/p' }])).toEqual([])
  })
})

// ---- the runner: `skills()` and the `$name` inputs ----

const account: Account = {
  id: 'x1', label: 'Test-Codex', configDir: '/codex-home', provider: 'codex', lastAccountEmail: null, lastAuthState: 'logged_in', lastAuthCheckedAt: null,
  createdAt: '2026-11-14T10:00:00.000Z', deletedAt: null
}
const SETUP: CodexSetup = { config: {}, developerInstructions: null, skillRoots: ['/home/u/.claude/skills'], notices: [] }
const SKILLS = {
  data: [{ cwd: '/tmp/project', errors: [], skills: [entry('probe-skill', '/home/u/.claude/skills/probe-skill/SKILL.md'), entry('imagegen', '/codex-home/skills/.system/imagegen/SKILL.md', { scope: 'system' })] }]
}
const text = (value: string): UserInput[] => [{ type: 'text', text: value, text_elements: [] }]

function rig() {
  const summary: SessionSummary = {
    id: 's1', profileId: 'p1', accountId: 'x1', projectPath: '/tmp/project', title: 'T', titleSource: 'first_message', origin: 'claunes', status: 'working',
    waitingKind: null, unread: false, needsMeSince: null, model: null, permissionMode: 'default', codexMode: 'workspace', startedAt: '2026-11-14T10:00:00.000Z', endedAt: null, turns: 0
  }
  const host: CodexHost = {
    summary: () => summary,
    append: () => undefined,
    turnResult: (event) => void (summary.status = transition(summary.status, event.success ? 'turn_finished' : 'turn_failed')),
    apply: (event) => void (summary.status = transition(summary.status, event)),
    notice: () => undefined,
    update: (changes) => void Object.assign(summary, changes),
    requestPermission: () => new Promise<PermissionAnswer>(() => undefined),
    authFailed: () => undefined,
    setTitle: () => undefined
  }
  let threads: ThreadsHandle | undefined
  const runner = createCodexRunner({
    host, account, version: '9.9.9', setup: () => SETUP,
    connect: () => {
      const fake = createFakeCodex()
      threads = scriptThreads(fake, { skills: SKILLS })
      return { transport: fake.transport, stop: async () => fake.end('exit 0') }
    }
  })
  return { runner, threads: () => threads! }
}

describe('runner.skills()', () => {
  it('before the first message: no list, a note', async () => {
    const r = rig()
    await expect(r.runner.skills()).resolves.toEqual({ state: 'ready', commands: [], note: 'Skills appear after the first message.' })
  })

  it('after the first message: the rows, asked once for the process', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    const list = await r.runner.skills()
    expect(list.state).toBe('ready')
    expect(list.commands.map((c) => [c.name, c.group])).toEqual([
      ['probe-skill', 'Your skills'],
      ['imagegen', 'Codex skills']
    ])
    await r.runner.skills()
    expect(r.threads().skillLists).toEqual([{ cwds: ['/tmp/project'] }])
    await r.runner.close()
  })

  it('a failing list is state failed', async () => {
    const r = rig()
    await r.runner.send(text('hello'))
    r.threads().failSkillsList()
    await expect(r.runner.skills()).resolves.toEqual({ state: 'failed', commands: [] })
    await r.runner.close()
  })

  it('a message with $probe-skill gets one skill input after its text; unknown names stay text', async () => {
    const r = rig()
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 30)) // the first turn ends, so the next message starts a turn instead of steering
    await r.runner.send(text('use $probe-skill and $nope'))
    const inputs = r.threads().turnStarts.map((t) => t['input'])
    expect(inputs[0]).toEqual([{ type: 'text', text: 'first', text_elements: [] }])
    expect(inputs[1]).toEqual([
      { type: 'text', text: 'use $probe-skill and $nope', text_elements: [] },
      { type: 'skill', name: 'probe-skill', path: '/home/u/.claude/skills/probe-skill/SKILL.md' }
    ])
    await r.runner.close()
  })
})

describe('FIX 4: a failed skills list is kept for the process', () => {
  it('the second message with a dollar sign does not ask again; the menu still says failed', async () => {
    const r = rig()
    await r.runner.send(text('first'))
    await new Promise((resolve) => setTimeout(resolve, 30))
    r.threads().failSkillsList()
    await r.runner.send(text('echo $HOME'))
    await new Promise((resolve) => setTimeout(resolve, 30))
    await r.runner.send(text('echo $PATH'))
    expect(r.threads().skillLists).toHaveLength(1)
    const turns = r.threads().turnStarts.map((t) => t['input'])
    expect(turns[1]).toEqual([{ type: 'text', text: 'echo $HOME', text_elements: [] }])
    await expect(r.runner.skills()).resolves.toEqual({ state: 'failed', commands: [] })
    expect(r.threads().skillLists).toHaveLength(1)
    await r.runner.close()
  })
})
