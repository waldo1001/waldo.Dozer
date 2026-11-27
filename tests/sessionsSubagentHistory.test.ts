import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChatEvent } from '../src/shared/contracts'
import { reduceEvents } from '../src/renderer/src/chat/model'
import { linesToEvents } from '../src/main/archive/replay'
import { historyEvents, loadSessionHistory, type HistoryLoad, type HistorySubject } from '../src/main/sessions/history'
import { agentLinks, loadSubagents } from '../src/main/sessions/subagentHistory'
import type { SessionManagerDeps } from '../src/main/sessions/manager'
import { createHarness, flush, makeAccount, makeProfile } from './fakes/sessionsHarness'
import { summary } from './overviewHelpers'

// A toggle to make `loadSubagents` throw (R8: the main history must survive it). Off by default: the real function runs.
const toggle = vi.hoisted(() => ({ throwNext: false }))
vi.mock('../src/main/sessions/subagentHistory', async (importActual) => {
  const actual = await importActual<typeof import('../src/main/sessions/subagentHistory')>()
  return {
    ...actual,
    loadSubagents: (args: Parameters<typeof actual.loadSubagents>[0]) => {
      if (toggle.throwNext) throw new Error('subagent boom')
      return actual.loadSubagents(args)
    }
  }
})

const ID = '11111111-2222-3333-4444-555555555555'
const AT = '2026-11-06T10:00:00.000Z'
let dir: string
let protectedFile: string | undefined

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'claunes-subagents-'))
})
afterEach(() => {
  if (protectedFile) chmodSync(protectedFile, 0o644)
  protectedFile = undefined
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
})

let counter = 0
function line(type: string, fields: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type,
    uuid: `u-${String(++counter).padStart(6, '0')}`,
    sessionId: ID,
    timestamp: AT,
    isSidechain: false,
    ...fields
  })
}
const userText = (text: string, fields: Record<string, unknown> = {}): string => line('user', { message: { role: 'user', content: text }, ...fields })
const assistantText = (id: string, text: string, fields: Record<string, unknown> = {}): string =>
  line('assistant', {
    message: {
      id,
      role: 'assistant',
      model: 'fake',
      content: [{ type: 'text', text }]
    },
    ...fields
  })
const assistantTool = (id: string, toolId: string, fields: Record<string, unknown> = {}): string =>
  line('assistant', {
    message: {
      id,
      role: 'assistant',
      model: 'fake',
      content: [{ type: 'tool_use', id: toolId, name: 'Agent', input: {} }]
    },
    ...fields
  })
const resultLine = (toolId: string, content: string, fields: Record<string, unknown> = {}): string =>
  line('user', {
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: toolId, content }]
    },
    ...fields
  })
const side = { isSidechain: true }

const types = (events: ChatEvent[]): string[] => events.map((e) => e.type)

/** A fixture: `<dir>/main.jsonl` plus `<dir>/<id>/subagents`. Returns the subagents folder. */
function folder(name = 'subagents'): string {
  const path = join(dir, name)
  mkdirSync(path, { recursive: true })
  return path
}
let clock = 1_000_000
function agentFile(folderPath: string, agentId: string, lines: string[], meta?: string, mtimeSeconds?: number): string {
  const path = join(folderPath, `agent-${agentId}.jsonl`)
  writeFileSync(path, lines.join('\n') + '\n')
  const when = mtimeSeconds ?? (clock += 10)
  utimesSync(path, when, when)
  if (meta !== undefined) writeFileSync(join(folderPath, `agent-${agentId}.meta.json`), meta)
  return path
}
const meta = (toolUseId: string): string =>
  JSON.stringify({
    toolUseId,
    spawnDepth: 1,
    agentType: 'general',
    description: 'd',
    finished: true
  })

/** The main events of a log with the Agent cards `ids`. */
function mainEvents(...toolIds: string[]): ChatEvent[] {
  return linesToEvents([userText('go'), ...toolIds.map((t, i) => assistantTool(`m${i}`, t))])
}
const textOf = (events: ChatEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'assistant_message' ? e.blocks.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text) : []))
const parents = (events: ChatEvent[]): Array<string | null | undefined> =>
  events.map((e) => (e.type === 'assistant_message' || e.type === 'tool_result' ? e.parentToolUseId : undefined))

describe('linesToEvents with subagentOf (R6)', () => {
  const sideAssistant = assistantText('sm1', 'sub text', side)
  const sideUser = userText('the prompt', side)
  const sideResult = resultLine('b1', 'out', side)

  it('1: options off: sidechain lines give no events (the Archive and the export do not change)', () => {
    expect(linesToEvents([sideUser, sideAssistant, sideResult])).toEqual([])
  })

  it('2: subagentOf keeps the assistant and the tool result, tagged, and no user_message', () => {
    const events = linesToEvents([sideUser, sideAssistant, sideResult], {
      subagentOf: 't1'
    })
    expect(types(events)).toEqual(['assistant_message', 'tool_result'])
    expect(events.every((e) => (e.type === 'assistant_message' || e.type === 'tool_result') && e.parentToolUseId === 't1')).toBe(true)
  })

  it('3: isMeta lines stay dropped with subagentOf', () => {
    expect(
      linesToEvents([assistantText('sm1', 'x', { ...side, isMeta: true })], {
        subagentOf: 't1'
      })
    ).toEqual([])
  })
})

describe('agentLinks (R4)', () => {
  it('4: a toolUseResult with an agentId links it to the tool_result id; a string toolUseResult adds nothing', () => {
    const linked = resultLine('t1', 'done', {
      toolUseResult: { agentId: 'a1', status: 'completed' }
    })
    const text = resultLine('t2', 'done', { toolUseResult: 'just text' })
    const noAgent = resultLine('t3', 'done', { toolUseResult: { other: 1 } })
    expect([...agentLinks([linked, text, noAgent])]).toEqual([['a1', 't1']])
  })
})

describe('loadSubagents: links and order (R3, R5)', () => {
  it('5: links by the meta file toolUseId', async () => {
    const f = folder()
    agentFile(f, 'a1', [userText('p', side), assistantText('s1', 'hi from a1', side)], meta('t1'))
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map()
    })
    expect(load.failed).toBe(false)
    expect(textOf(load.events)).toEqual(['hi from a1'])
    expect(parents(load.events)).toEqual(['t1'])
  })

  it('6: no meta file: falls back to mainLinks (P4)', async () => {
    const f = folder()
    agentFile(f, 'a1', [assistantText('s1', 'fallback', side)])
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map([['a1', 't1']])
    })
    expect(parents(load.events)).toEqual(['t1'])
  })

  it('7: a bad meta file falls back and is no failure', async () => {
    const f = folder()
    agentFile(f, 'a1', [assistantText('s1', 'fallback', side)], '{nope')
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map([['a1', 't1']])
    })
    expect(parents(load.events)).toEqual(['t1'])
    expect(load.failed).toBe(false)
  })

  it('8: a file with no link is not shown and not counted', async () => {
    const f = folder()
    agentFile(f, 'a1', [assistantText('s1', 'orphan', side)])
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map()
    })
    expect(load).toMatchObject({ events: [], shortened: 0, failed: false })
  })

  it('9: a card that is not in the log is not shown and not counted', async () => {
    const f = folder()
    agentFile(f, 'a1', [assistantText('s1', 'elsewhere', side)], meta('t9'))
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map()
    })
    expect(load).toMatchObject({ events: [], shortened: 0, failed: false })
  })

  /** a2 (card t2) is the newer file; a1 (card t1) holds the tool_use t2. */
  async function parentsFirst() {
    const f = folder()
    agentFile(f, 'a2', [assistantText('s2', 'inner text', side)], meta('t2'), 2_000_000)
    agentFile(f, 'a1', [assistantTool('s1', 't2', side)], meta('t1'), 1_000_000)
    return {
      main: mainEvents('t1'),
      load: await loadSubagents({
        folders: [f],
        mainEvents: mainEvents('t1'),
        mainLinks: new Map()
      })
    }
  }

  it('10: parents first: a1 before a2, a2 tagged t2', async () => {
    const { load } = await parentsFirst()
    expect(parents(load.events)).toEqual(['t1', 't2'])
    expect(textOf(load.events)).toEqual(['inner text'])
  })

  it('11: reducer nests: t2 sits inside t1, the top level holds only the main message', async () => {
    const { main, load } = await parentsFirst()
    const view = reduceEvents([...main, ...load.events])
    const top = view.items.filter((i) => i.kind === 'assistant')
    expect(top).toHaveLength(1)
    const outer = (
      top[0] as {
        blocks: Array<{ type: string; id?: string; children?: unknown[] }>
      }
    ).blocks.find((b) => b.id === 't1')!
    const children = outer.children as Array<{
      kind: string
      blocks: Array<{
        type: string
        id?: string
        children?: Array<{ kind: string; blocks: Array<{ text?: string }> }>
      }>
    }>
    const innerCard = children[0]!.blocks.find((b) => b.id === 't2')!
    expect(innerCard.children![0]!.blocks[0]!.text).toBe('inner text')
  })
})

describe('loadSubagents: folders (R2)', () => {
  it('12: the second folder is read; with the same agentId in both the first wins', async () => {
    const first = folder('one')
    const second = folder('two')
    agentFile(second, 'a1', [assistantText('s1', 'second only', side)], meta('t1'))
    expect(
      textOf(
        (
          await loadSubagents({
            folders: [first, second],
            mainEvents: mainEvents('t1'),
            mainLinks: new Map()
          })
        ).events
      )
    ).toEqual(['second only'])
    agentFile(first, 'a1', [assistantText('s1', 'from first', side)], meta('t1'))
    expect(
      textOf(
        (
          await loadSubagents({
            folders: [first, second],
            mainEvents: mainEvents('t1'),
            mainLinks: new Map()
          })
        ).events
      )
    ).toEqual(['from first'])
  })

  it('13: a symlinked agent file is skipped', async () => {
    const f = folder()
    const real = join(dir, 'real.jsonl')
    writeFileSync(real, assistantText('s1', 'via link', side) + '\n')
    symlinkSync(real, join(f, 'agent-a1.jsonl'))
    writeFileSync(join(f, 'agent-a1.meta.json'), meta('t1'))
    expect(
      (
        await loadSubagents({
          folders: [f],
          mainEvents: mainEvents('t1'),
          mainLinks: new Map()
        })
      ).events
    ).toEqual([])
  })
})

describe('loadSubagents: limits (R7)', () => {
  it('14: agent cap: the two newest load, one is counted', async () => {
    const f = folder()
    agentFile(f, 'a1', [assistantText('s1', 'oldest', side)], meta('t1'), 1_000)
    agentFile(f, 'a2', [assistantText('s2', 'middle', side)], meta('t1'), 2_000)
    agentFile(f, 'a3', [assistantText('s3', 'newest', side)], meta('t1'), 3_000)
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map(),
      options: { maxAgents: 2 }
    })
    expect(textOf(load.events).sort()).toEqual(['middle', 'newest'])
    expect(load.shortened).toBe(1)
  })

  it('15: line cap: the latest two lines stay, the file counts once', async () => {
    const f = folder()
    agentFile(f, 'a1', [assistantText('s1', 'one', side), assistantText('s2', 'two', side), assistantText('s3', 'three', side)], meta('t1'))
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map(),
      options: { maxLines: 2 }
    })
    expect(textOf(load.events)).toEqual(['two', 'three'])
    expect(load.shortened).toBe(1)
  })

  it('16: char cap: the newest loads, an older one that does not fit is counted, a smaller third still loads', async () => {
    const f = folder()
    const big = (id: string, ch: string): string => assistantText(id, ch.repeat(500), side)
    agentFile(f, 'a3', [assistantText('s3', 'small', side)], meta('t1'), 1_000)
    agentFile(f, 'a2', [big('s2', 'b')], meta('t1'), 2_000)
    agentFile(f, 'a1', [big('s1', 'a')], meta('t1'), 3_000)
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map(),
      options: { maxChars: 1100 }
    })
    expect(textOf(load.events).map((t) => t.slice(0, 5))).toEqual(['aaaaa', 'small'])
    expect(load.shortened).toBe(1)
  })

  it('17: deadline: past 10 seconds after the first file: failed, reason, the first file kept', async () => {
    const f = folder()
    agentFile(f, 'a1', [assistantText('s1', 'first', side)], meta('t1'), 2_000)
    agentFile(f, 'a2', [assistantText('s2', 'second', side)], meta('t1'), 1_000)
    let calls = 0
    const now = (): number => (++calls <= 2 ? 0 : 20_000) // the start, then the check before the first file; every later check is late
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map(),
      options: { now }
    })
    expect(load.failed).toBe(true)
    expect(load.reason).toBe('it took longer than 10 seconds')
    expect(textOf(load.events)).toEqual(['first'])
  })
})

describe('loadSubagents: errors (R8)', () => {
  it('18: a subagents path that is a file is no failure', async () => {
    const path = join(dir, 'subagents')
    writeFileSync(path, 'not a folder')
    const load = await loadSubagents({
      folders: [path, join(dir, 'missing')],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map()
    })
    expect(load).toMatchObject({ events: [], failed: false, shortened: 0 })
  })

  it.skipIf(process.platform === 'win32')('19: an unreadable transcript fails once, the others still load', async () => {
    const f = folder()
    protectedFile = agentFile(f, 'a1', [assistantText('s1', 'secret', side)], meta('t1'), 2_000)
    agentFile(f, 'a2', [assistantText('s2', 'readable', side)], meta('t1'), 1_000)
    chmodSync(protectedFile, 0o000)
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map()
    })
    expect(load.failed).toBe(true)
    expect(load.reason).toBeTruthy()
    expect(textOf(load.events)).toEqual(['readable'])
  })

  it('20: a partial last line is skipped and is no failure', async () => {
    const f = folder()
    agentFile(f, 'a1', [assistantText('s1', 'whole', side), '{"type":"assistant","mess'], meta('t1'))
    const load = await loadSubagents({
      folders: [f],
      mainEvents: mainEvents('t1'),
      mainLinks: new Map()
    })
    expect(textOf(load.events)).toEqual(['whole'])
    expect(load.failed).toBe(false)
  })
})

describe('loadSessionHistory with subagents', () => {
  const project = '/work/p'
  const account = (): { configDir: string } => ({
    configDir: join(dir, 'config')
  })
  const subject = (extra: Partial<HistorySubject> = {}): HistorySubject => ({
    id: ID,
    projectPath: project,
    accountId: 'A',
    ...extra
  })
  function transcripts(): { projectDir: string; main: string } {
    const projectDir = join(dir, 'config', 'projects', '-work-p')
    mkdirSync(join(projectDir, ID, 'subagents'), { recursive: true })
    const main = join(projectDir, `${ID}.jsonl`)
    writeFileSync(main, [userText('go'), assistantTool('m1', 't1'), resultLine('t1', 'done', { toolUseResult: { agentId: 'a9' } })].join('\n') + '\n')
    agentFile(join(projectDir, ID, 'subagents'), 'a1', [userText('Prompt not shown', side), assistantText('s1', 'Smoke subagent text', side)], meta('t1'))
    agentFile(join(projectDir, ID, 'subagents'), 'a9', [assistantText('s9', 'via the main result', side)])
    return { projectDir, main }
  }
  const hashes = (root: string): Record<string, string> => {
    const out: Record<string, string> = {}
    const walk = (p: string): void => {
      for (const name of readdirSync(p)) {
        const full = join(p, name)
        if (statSync(full).isDirectory()) walk(full)
        else out[full] = createHash('sha1').update(readFileSync(full)).digest('hex')
      }
    }
    walk(root)
    return out
  }

  it('21: loads the subagent turns on the account branch, links by meta and by the main result', async () => {
    transcripts()
    const load = await loadSessionHistory({
      subject: subject(),
      account: account(),
      archiveFiles: () => []
    })
    if (load.kind !== 'loaded') throw new Error('expected loaded')
    expect(load.subagents?.failed).toBe(false)
    expect(textOf(load.subagents!.events).sort()).toEqual(['Smoke subagent text', 'via the main result'])
    expect(load.subagents!.events.some((e) => e.type === 'user_message')).toBe(false)
    expect(parents(load.subagents!.events)).toEqual(['t1', 't1'])
    expect(load.events.some((e) => e.type === 'assistant_message' && e.parentToolUseId)).toBe(false)
  })

  it('22: never writes: every file is identical afterwards and none is new', async () => {
    const { projectDir } = transcripts()
    const before = hashes(join(dir, 'config'))
    await loadSessionHistory({
      subject: subject(),
      account: account(),
      archiveFiles: () => []
    })
    expect(hashes(join(dir, 'config'))).toEqual(before)
    expect(existsSync(projectDir)).toBe(true)
  })

  it('23: a continuation also reads the source folder', async () => {
    const { projectDir } = transcripts()
    const SOURCE = 'src-session'
    mkdirSync(join(projectDir, SOURCE, 'subagents'), { recursive: true })
    agentFile(join(projectDir, SOURCE, 'subagents'), 'b1', [assistantText('sb1', 'from the source', side)], meta('t1'))
    const load = await loadSessionHistory({
      subject: subject({ continuedFromId: SOURCE }),
      account: account(),
      archiveFiles: () => []
    })
    if (load.kind !== 'loaded') throw new Error('expected loaded')
    expect(textOf(load.subagents!.events)).toContain('from the source')
  })

  it('24: from the archive, subagents stay undefined (P10), even when the folders exist', async () => {
    transcripts()
    mkdirSync(join(dir, 'archive'), { recursive: true })
    const archivePath = join(dir, 'archive', `${ID}.jsonl.gz`)
    writeFileSync(archivePath, gzipSync([userText('go'), assistantTool('m1', 't1')].join('\n') + '\n'))
    const row = {
      sourcePath: `/old/home/projects/-work-p/${ID}.jsonl`,
      archivePath,
      version: 1,
      compressed: true,
      copiedAt: AT
    }
    const load = await loadSessionHistory({
      subject: subject(),
      account: undefined,
      archiveFiles: () => [row]
    })
    if (load.kind !== 'loaded') throw new Error('expected loaded')
    expect(load.from).toBe('archive')
    expect(load.subagents).toBeUndefined()
  })

  it.skipIf(process.platform === 'win32')('25: a failing subagent load leaves the main history loaded and unchanged', async () => {
    const { projectDir } = transcripts()
    const lone = join(projectDir, ID, 'subagents', 'agent-a1.jsonl')
    chmodSync(lone, 0o000)
    protectedFile = lone
    const load = await loadSessionHistory({
      subject: subject(),
      account: account(),
      archiveFiles: () => []
    })
    if (load.kind !== 'loaded') throw new Error('expected loaded')
    expect(load.subagents?.failed).toBe(true)
    expect(types(load.events)).toEqual(['user_message', 'assistant_message', 'tool_result'])
  })

  it('25b: loadSubagents throwing leaves kind loaded and the main events equal to a load without a subagent folder', async () => {
    const { projectDir } = transcripts()
    toggle.throwNext = true
    let thrown: Awaited<ReturnType<typeof loadSessionHistory>>
    try {
      thrown = await loadSessionHistory({ subject: subject(), account: account(), archiveFiles: () => [] })
    } finally {
      toggle.throwNext = false
    }
    if (thrown.kind !== 'loaded') throw new Error(`expected loaded, got ${JSON.stringify(thrown)}`)
    expect(thrown.subagents).toMatchObject({ failed: true, reason: 'subagent boom', events: [] })
    rmSync(join(projectDir, ID), { recursive: true, force: true })
    const plain = await loadSessionHistory({ subject: subject(), account: account(), archiveFiles: () => [] })
    if (plain.kind !== 'loaded') throw new Error('expected loaded')
    expect(thrown.events).toEqual(plain.events)
    expect(thrown.dropped).toBe(plain.dropped)
    expect(thrown.events.length).toBeGreaterThan(0)
  })
})

describe('historyEvents with subagents (R9)', () => {
  const main: ChatEvent = {
    type: 'assistant_message',
    messageId: 'm1',
    blocks: [{ type: 'text', text: 'main' }],
    model: 'fake',
    at: AT
  }
  const sub: ChatEvent = {
    type: 'assistant_message',
    messageId: 's1',
    blocks: [{ type: 'text', text: 'sub' }],
    model: 'fake',
    at: AT,
    parentToolUseId: 't1'
  }
  const base = { kind: 'loaded' as const, events: [main], from: 'account' as const }
  const ctx = { continuation: false, at: AT }
  const noticeTexts = (events: ChatEvent[]): string[] => events.flatMap((e) => (e.type === 'notice' ? [e.text] : []))

  it('26: order: dropped, failure, shortened, main, subagents, closing', () => {
    const load: HistoryLoad = {
      ...base,
      dropped: 1,
      subagents: { events: [sub], shortened: 2, failed: true, reason: 'x' }
    }
    const events = historyEvents(load, ctx)
    expect(events.map((e) => (e.type === 'notice' ? 'notice' : (e as { messageId: string }).messageId))).toEqual([
      'notice',
      'notice',
      'notice',
      'm1',
      's1',
      'notice'
    ])
    const texts = noticeTexts(events)
    expect(texts[0]).toContain('1 older transcript lines are left out')
    expect(texts[1]).toBe('Some subagent turns could not be read, so those cards show only their result.')
    expect(texts[2]).toBe('2 subagents are left out or shortened here: over the limit for one session.')
    expect(texts[3]).toContain('earlier run of this session')
    expect(events.filter((e) => e.type === 'notice').every((e) => e.type === 'notice' && e.level === 'info')).toBe(true)
  })

  it('27: one subagent reads in the singular, thousands get a separator', () => {
    const one = noticeTexts(
      historyEvents(
        {
          ...base,
          dropped: 0,
          subagents: { events: [], shortened: 1, failed: false, reason: null }
        },
        ctx
      )
    )
    expect(one[0]).toBe('1 subagent is left out or shortened here: over the limit for one session.')
    const many = noticeTexts(
      historyEvents(
        {
          ...base,
          dropped: 0,
          subagents: {
            events: [],
            shortened: 1234,
            failed: false,
            reason: null
          }
        },
        ctx
      )
    )
    expect(many[0]).toBe('1,234 subagents are left out or shortened here: over the limit for one session.')
  })

  it('28: no subagents gives what it gives today; an empty load adds nothing', () => {
    const today = historyEvents({ ...base, dropped: 0 }, ctx)
    expect(types(today)).toEqual(['assistant_message', 'notice'])
    expect(
      historyEvents(
        {
          ...base,
          dropped: 0,
          subagents: { events: [], shortened: 0, failed: false, reason: null }
        },
        ctx
      )
    ).toEqual(today)
  })
})

describe('manager subject (continuedFromId)', () => {
  type Loader = NonNullable<SessionManagerDeps['loadHistory']>
  const LOADED: HistoryLoad = {
    kind: 'loaded',
    events: [],
    from: 'account',
    dropped: 0
  }
  const setup = (loader: Loader) => createHarness([makeProfile({ id: 'p1', accountId: 'A' })], [makeAccount({ id: 'A' })], { loadHistory: loader })

  it('29: a started continuation passes its source id; a plain stored session does not', async () => {
    const loader = vi.fn<Loader>(async () => LOADED)
    const h = setup(loader)
    h.repository.upsert(summary({ id: 'cont', accountId: 'A', continuedFromId: 's0' }))
    h.repository.upsert(summary({ id: 'plain', accountId: 'A' }))
    await h.manager.loadEvents('cont')
    await h.manager.loadEvents('plain')
    await flush()
    const subjectOf = (id: string): HistorySubject => loader.mock.calls.map((c) => c[0]).find((s) => s.id === id)!
    expect(subjectOf('cont').continuedFromId).toBe('s0')
    expect(subjectOf('plain').continuedFromId ?? null).toBeNull()
  })

  it('30: a failed subagent load shows the failure notice in the log', async () => {
    const loader = vi.fn<Loader>(async () => ({
      ...LOADED,
      subagents: {
        events: [],
        shortened: 0,
        failed: true,
        reason: 'it took longer than 10 seconds'
      }
    }))
    const h = setup(loader)
    h.repository.upsert(summary({ id: 'old', accountId: 'A' }))
    const events = await h.manager.loadEvents('old')
    expect(events.some((e) => e.type === 'notice' && e.text === 'Some subagent turns could not be read, so those cards show only their result.')).toBe(true)
  })
})

describe('probe-subagent-text refuses protected folders before any SDK call', () => {
  // The script is bundled like waldo runs it (into out/, gitignored, so the external SDK import resolves) and started with HOME set to a
  // temp folder, so "the protected folders" are stand-ins and the real ones are never read.
  const bundle = join(process.cwd(), 'out', 'probe', `test-subagent-text-${process.pid}.mjs`)
  let home: string
  const run = (configDir: string, work: string) =>
    spawnSync(process.execPath, [bundle, configDir, work], {
      // cwd in the temp folder: the probe looks for the `claude` binary under process.cwd(), so a regressed guard finds none and launches nothing.
      cwd: dir,
      env: { ...process.env, HOME: home, USERPROFILE: home, ELECTRON_RUN_AS_NODE: '1' }, // USERPROFILE is os.homedir() on Windows
      encoding: 'utf8',
      timeout: 20_000
    })

  beforeEach(() => {
    home = join(dir, 'home')
    mkdirSync(join(home, '.claude'), { recursive: true })
    mkdirSync(join(dir, 'scratch'), { recursive: true })
    mkdirSync(join(process.cwd(), 'out', 'probe'), { recursive: true })
    // The JS entry of rolldown, run by node: the .bin shim is a .cmd on Windows, which spawnSync cannot start without a shell.
    const built = spawnSync(
      process.execPath,
      [join(process.cwd(), 'node_modules', 'rolldown', 'bin', 'cli.mjs'), 'scripts/probe-subagent-text.ts', '--platform', 'node', '--format', 'esm', '--external', '@anthropic-ai/claude-agent-sdk', '--file', bundle],
      {
        encoding: 'utf8'
      }
    )
    expect(built.status).toBe(0)
  })
  afterEach(() => rmSync(bundle, { force: true }))

  it('31: the root, which contains the protected folders, is refused', () => {
    const root = parse(dir).root // '/' on POSIX, the volume root on Windows
    const out = run(root, join(dir, 'scratch'))
    expect(out.status).not.toBe(0)
    expect(out.stderr).toContain(`refusing ${root}`)
    expect(out.stdout).not.toContain('=== turn')
  })

  it('32: a symlink to a protected folder is refused, for the config dir and for the work folder', () => {
    const link = join(dir, 'scratch', 'link')
    symlinkSync(join(home, '.claude'), link)
    for (const [configDir, work] of [
      [link, join(dir, 'scratch')],
      [join(dir, 'scratch'), join(link, 'work')]
    ] as const) {
      const out = run(configDir, work)
      expect(out.status).not.toBe(0)
      expect(out.stderr).toContain('refusing')
      expect(out.stdout).not.toContain('=== turn')
    }
  })

  it('32b: a differently cased spelling of a protected folder is refused on a case-insensitive volume', (ctx) => {
    if (!existsSync(join(home, '.CLAUDE'))) return ctx.skip() // a case-sensitive volume: ".CLAUDE" is a different folder
    for (const [configDir, work] of [
      [join(home, '.CLAUDE'), join(dir, 'scratch')],
      [join(dir, 'scratch'), join(home, '.CLAUDE', 'work')]
    ] as const) {
      const out = run(configDir, work)
      expect(out.status).not.toBe(0)
      expect(out.stderr).toContain('refusing')
      expect(out.stdout).not.toContain('=== turn')
    }
  })

  it('33: a plain scratch folder passes the guard (it stops at the missing config dir, still before the SDK)', () => {
    const out = run(join(dir, 'scratch', 'nope'), join(dir, 'scratch', 'work'))
    expect(out.stderr).toContain('config dir not found')
  })
})
