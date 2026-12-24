import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeHome } from '../src/main/operators/home'
import { createOperatorService } from '../src/main/operators/service'
import { OperatorStore } from '../src/main/operators/store'
import type { Account, NewSessionRequest, Operator, Profile, SessionSummary } from '../src/shared/contracts'

// Slice 210a (B2): the operators API, on a temp DOZER_HOME with a fake session manager and profile list.

let root: string
let home: string
let ids: number
let sessions: SessionSummary[]
let emitted: Operator[][]
let memoryEvents: string[]
let start: ReturnType<typeof vi.fn<(request: NewSessionRequest) => Promise<SessionSummary>>>
let profiles: Record<string, Pick<Profile, 'id' | 'deletedAt' | 'accountId'>>
const accounts: Record<string, Pick<Account, 'id' | 'provider'>> = { ac: { id: 'ac', provider: 'claude' }, ax: { id: 'ax', provider: 'codex' } }

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'dozer-operators-service-')))
  home = join(root, 'home')
  mkdirSync(join(home, 'chat-cwd'), { recursive: true })
  ids = 0
  sessions = []
  emitted = []
  memoryEvents = []
  start = vi.fn(async (request: NewSessionRequest) => ({ id: 's-new', projectPath: request.projectPath, profileId: request.profileId }) as SessionSummary)
  profiles = { p1: { id: 'p1', deletedAt: null, accountId: 'ac' }, px: { id: 'px', deletedAt: null, accountId: 'ax' }, pgone: { id: 'pgone', deletedAt: '2026-12-01T00:00:00.000Z', accountId: 'ac' } }
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function service() {
  const store = new OperatorStore(join(home, 'operators.json'))
  const api = createOperatorService({
    store,
    getProfile: (id) => profiles[id] as Profile | undefined,
    getAccount: (id) => accounts[id] as Account | undefined,
    sessions: { list: () => sessions, start },
    chatFolder: () => join(home, 'chat-cwd'),
    dozerHome: () => home,
    makeHome: (id) => makeHome(id, { DOZER_HOME: home }),
    emit: (list) => emitted.push(list),
    memoryDir: (id) => join(home, 'operators', id, 'memory'),
    emitMemory: (id) => memoryEvents.push(id),
    now: () => new Date('2026-12-23T10:00:00.000Z'),
    newId: () => `op${++ids}`
  })
  return { api, store }
}

const open = (projectPath: string, over: Partial<SessionSummary> = {}): SessionSummary => ({ id: `s${Math.random()}`, projectPath, origin: 'dozer', status: 'idle', ...over }) as SessionSummary

async function made(over: Partial<{ name: string; existingFolder: string }> = {}) {
  const s = service()
  const result = await s.api.create({ name: 'Tank', profileId: 'p1', ...over })
  if (!result.ok) throw new Error(result.error)
  return { ...s, operator: result.operator }
}

describe('create', () => {
  it('without a folder makes one under operators/<id> (0700, empty), showFiles false, and emits once', async () => {
    const { operator, store } = await made()
    expect(operator).toMatchObject({ id: 'op1', name: 'Tank', homeKind: 'dozer', showFiles: false, icon: null, color: null, instructions: '', removedAt: null, profileId: 'p1', createdAt: '2026-12-23T10:00:00.000Z' })
    const folder = join(home, 'operators', 'op1')
    expect(operator.homePath).toBe(realpathSync(folder))
    expect(readdirSync(folder)).toEqual([])
    // POSIX modes: Windows has no 0700.
    if (process.platform !== 'win32') expect(statSync(folder).mode & 0o777).toBe(0o700)
    expect(emitted).toHaveLength(1)
    expect(emitted[0]).toEqual(store.list())
  })

  it('with an existing folder stores its real path, showFiles true, and writes nothing into it', async () => {
    const work = join(root, 'work')
    mkdirSync(work)
    const { operator } = await made({ existingFolder: work })
    expect(operator).toMatchObject({ homeKind: 'existing', showFiles: true, homePath: work })
    expect(readdirSync(work)).toEqual([])
    expect(existsSync(join(home, 'operators'))).toBe(false)
  })

  it('returns the error text and writes and emits nothing when a rule fails', async () => {
    const { api, store } = service()
    expect(await api.create({ name: '', profileId: 'p1' })).toEqual({ ok: false, error: 'Give it a name.' })
    expect(await api.create({ name: 'A', profileId: 'pgone' })).toEqual({ ok: false, error: 'Profile not found.' })
    expect(await api.create({ name: 'A', profileId: 'p1', icon: 'ab' })).toEqual({ ok: false, error: 'One emoji or one letter.' })
    expect(await api.create({ name: 'A', profileId: 'p1', existingFolder: join(root, 'nope') })).toEqual({ ok: false, error: 'Folder not found.' })
    expect(store.list()).toEqual([])
    expect(emitted).toEqual([])
    expect(existsSync(join(home, 'operators'))).toBe(false)
  })

  it('refuses a second operator on the same existing folder and a second Tank', async () => {
    const work = join(root, 'work')
    mkdirSync(work)
    const { api } = await made({ existingFolder: work })
    expect(await api.create({ name: 'Link', profileId: 'p1', existingFolder: work })).toEqual({ ok: false, error: 'This folder already belongs to Tank.' })
    expect(await api.create({ name: 'tank', profileId: 'p1' })).toEqual({ ok: false, error: 'Another operator is already called tank.' })
  })

  it('throws for an argument that is not an object', async () => {
    await expect(service().api.create(null as never)).rejects.toThrow('Invalid operator')
  })
})

describe('update', () => {
  it('changes the allowed fields and emits', async () => {
    const { api, operator } = await made()
    emitted.length = 0
    const r = await api.update(operator.id, { name: 'Tanker', icon: 'T', color: '#d97757', instructions: 'Answer in Dutch.', showFiles: true })
    expect(r).toMatchObject({ ok: true, operator: { name: 'Tanker', icon: 'T', color: '#d97757', instructions: 'Answer in Dutch.', showFiles: true } })
    expect(emitted).toHaveLength(1)
  })

  it('leaves homePath and homeKind alone', async () => {
    const { api, operator } = await made()
    const r = await api.update(operator.id, { name: 'Tanker', homePath: '/elsewhere', homeKind: 'existing' } as never)
    expect(r).toMatchObject({ ok: true, operator: { homePath: operator.homePath, homeKind: 'dozer' } })
  })

  it('applies the rules, and a failed change changes nothing', async () => {
    const { api, operator, store } = await made()
    expect(await api.update(operator.id, { name: 'New', profileId: 'pgone' })).toEqual({ ok: false, error: 'Profile not found.' })
    expect(store.get(operator.id)?.name).toBe('Tank')
  })

  it('says This operator was removed. for a removed operator and throws for an unknown id', async () => {
    const { api, operator } = await made()
    await api.remove(operator.id)
    expect(await api.update(operator.id, { name: 'X' })).toEqual({ ok: false, error: 'This operator was removed.' })
    await expect(api.update('nope', { name: 'X' })).rejects.toThrow('Operator not found')
  })
})

describe('remove and restore', () => {
  it('refuses with two open conversations, with the singular text for one', async () => {
    const { api, operator } = await made()
    sessions = [open(operator.homePath), open(`${operator.homePath}/`), open('/else/where')]
    expect(await api.remove(operator.id)).toEqual({ ok: false, error: 'Mark its 2 open conversations Done first.' })
    sessions = [open(operator.homePath)]
    expect(await api.remove(operator.id)).toEqual({ ok: false, error: 'Mark its 1 open conversation Done first.' })
  })

  it('counts a worktree of the folder, and not a Done or an outside-Dozer session', async () => {
    const { api, operator } = await made()
    sessions = [open(operator.homePath, { status: 'done' }), open(operator.homePath, { origin: 'external' as never })]
    const r = await api.remove(operator.id)
    expect(r).toMatchObject({ ok: true, operator: { removedAt: '2026-12-23T10:00:00.000Z' } })
    expect(existsSync(operator.homePath)).toBe(true)
  })

  it('restore: the name error when another live operator took the name, else removedAt null', async () => {
    const { api, operator } = await made()
    await api.remove(operator.id)
    const other = await api.create({ name: 'tank', profileId: 'p1' })
    expect(other.ok).toBe(true)
    expect(await api.restore(operator.id)).toEqual({ ok: false, error: 'Another operator is already called Tank.' })
    if (other.ok) await api.remove(other.operator.id)
    expect(await api.restore(operator.id)).toMatchObject({ ok: true, operator: { removedAt: null } })
  })

  it('restore: the folder rule for an existing folder another operator took, and a deleted profile does not block', async () => {
    const work = join(root, 'work')
    mkdirSync(work)
    const { api, operator } = await made({ existingFolder: work })
    await api.remove(operator.id)
    const link = await api.create({ name: 'Link', profileId: 'p1', existingFolder: work })
    expect(link.ok).toBe(true)
    expect(await api.restore(operator.id)).toEqual({ ok: false, error: 'This folder already belongs to Link.' })
    if (link.ok) await api.remove(link.operator.id)
    profiles['p1']!.deletedAt = '2026-12-02T00:00:00.000Z'
    expect(await api.restore(operator.id)).toMatchObject({ ok: true })
  })

  it('restore of a live operator is a no-op that returns it', async () => {
    const { api, operator } = await made()
    expect(await api.restore(operator.id)).toMatchObject({ ok: true, operator: { id: operator.id } })
  })
})

describe('startConversation', () => {
  it('starts a session in the folder on the profile and returns its summary', async () => {
    const { api, operator } = await made()
    const summary = await api.startConversation(operator.id, { firstMessage: 'hello' })
    expect(start).toHaveBeenCalledWith({ profileId: 'p1', projectPath: operator.homePath, firstMessage: 'hello' })
    expect(summary.id).toBe('s-new')
  })

  it('works without a request', async () => {
    const { api, operator } = await made()
    await api.startConversation(operator.id)
    expect(start).toHaveBeenCalledWith({ profileId: 'p1', projectPath: operator.homePath, firstMessage: undefined })
  })

  it('throws for a removed operator and for a deleted profile', async () => {
    const { api, operator } = await made()
    profiles['p1']!.deletedAt = '2026-12-02T00:00:00.000Z'
    await expect(api.startConversation(operator.id)).rejects.toThrow('Profile not found.')
    profiles['p1']!.deletedAt = null
    await api.remove(operator.id)
    await expect(api.startConversation(operator.id)).rejects.toThrow('This operator was removed.')
    expect(start).not.toHaveBeenCalled()
  })

  it("makes a Dozer folder again when it was deleted", async () => {
    const { api, operator } = await made()
    rmSync(operator.homePath, { recursive: true })
    await api.startConversation(operator.id)
    expect(existsSync(operator.homePath)).toBe(true)
  })
})

describe('list', () => {
  it('lists every operator, removed ones included', async () => {
    const { api, operator } = await made()
    await api.remove(operator.id)
    expect(await api.list()).toHaveLength(1)
  })
})

// Slice 211a (B1.1, B4): keepMemory and the calls of the Memory tab.
describe('keepMemory', () => {
  it('a dozer operator is created with keepMemory true and refuses false with the text, true is fine', async () => {
    const { api, operator } = await made()
    expect(operator.keepMemory).toBe(true)
    expect(await api.update(operator.id, { keepMemory: false })).toEqual({ ok: false, error: "This operator's memory cannot be switched off." })
    expect(await api.update(operator.id, { keepMemory: true })).toMatchObject({ ok: true, operator: { keepMemory: true } })
  })

  it('an existing-folder operator starts false, can be switched on and writes nothing into its folder', async () => {
    const work = join(root, 'work')
    mkdirSync(work)
    const { api, operator } = await made({ existingFolder: work })
    expect(operator.keepMemory).toBe(false)
    expect(await api.memory(operator.id)).toEqual({ ok: false, error: 'This operator keeps no memory.' })
    expect(await api.update(operator.id, { keepMemory: true })).toMatchObject({ ok: true, operator: { keepMemory: true } })
    const saved = await api.noteSave(operator.id, { title: 'Customers', text: 'Acme pays late.' })
    expect(saved).toMatchObject({ ok: true, file: 'customers.md' })
    expect(readdirSync(work)).toEqual([])
    expect(existsSync(join(home, 'operators', operator.id, 'memory', 'notes', 'customers.md'))).toBe(true)
    // Switching it off leaves every file where it is.
    expect(await api.update(operator.id, { keepMemory: false })).toMatchObject({ ok: true, operator: { keepMemory: false } })
    expect(existsSync(join(home, 'operators', operator.id, 'memory', 'notes', 'customers.md'))).toBe(true)
    expect(await api.noteRead(operator.id, 'customers.md')).toEqual({ ok: false, error: 'This operator keeps no memory.' })
  })

  it('rejects a keepMemory that is not a boolean', async () => {
    const { api, operator } = await made()
    await expect(api.update(operator.id, { keepMemory: 'yes' as never })).rejects.toThrow('keepMemory must be true or false')
  })
})

describe('the calls of the Memory tab', () => {
  it('answer This operator keeps no memory. for an unknown or removed operator', async () => {
    const { api, operator } = await made()
    const none = { ok: false, error: 'This operator keeps no memory.' }
    expect(await api.memory('nope')).toEqual(none)
    await api.remove(operator.id)
    expect(await api.memory(operator.id)).toEqual(none)
    expect(await api.noteSave(operator.id, { title: 'A', text: 'x' })).toEqual(none)
  })

  it('save, read, list, remove, restore, and the inbox, each change announced for this operator', async () => {
    const { api, operator } = await made()
    const saved = await api.noteSave(operator.id, { title: 'Customers', text: 'Acme.' })
    if (!saved.ok) throw new Error('save')
    expect(memoryEvents).toEqual([operator.id])
    expect(await api.noteRead(operator.id, 'customers.md')).toMatchObject({ ok: true, title: 'Customers', text: 'Acme.', version: saved.version })
    await api.noteSave(operator.id, { title: 'Projects', text: 'See [c](customers.md).' })
    const memory = await api.memory(operator.id)
    if (!memory.ok) throw new Error('memory')
    expect(memory.memory.notes.map((n) => n.file).sort()).toEqual(['customers.md', 'projects.md'])
    expect(memory.memory.notes.find((n) => n.file === 'projects.md')).toMatchObject({ title: 'Projects', loaded: true, links: ['customers.md'], chars: 22 })
    expect(memory.memory).toMatchObject({ cap: 40_000, notesChars: 27, log: [], inbox: [], filed: [], filedCount: 0, removed: [] })
    expect(await api.noteRemove(operator.id, 'customers.md')).toEqual({ ok: true })
    const after = await api.memory(operator.id)
    if (!after.ok) throw new Error('memory')
    expect(after.memory.removed).toHaveLength(1)
    expect(await api.noteRestore(operator.id, after.memory.removed[0]!.file)).toMatchObject({ ok: true, file: 'customers.md' })
    const text = await api.inboxAddText(operator.id, 'call Bob')
    expect(text).toMatchObject({ ok: true })
    const file = await api.inboxAddFile(operator.id, { name: 'a.txt', data: new Uint8Array([104, 105]) })
    expect(file).toEqual({ ok: true, name: 'a.txt' })
    expect(await api.inboxRead(operator.id, 'a.txt', false)).toEqual({ ok: true, kind: 'text', text: 'hi' })
    expect(memoryEvents.length).toBe(6)
    expect(new Set(memoryEvents)).toEqual(new Set([operator.id]))
  })

  it('answers a refused save with its text and announces nothing', async () => {
    const { api, operator } = await made()
    expect(await api.noteSave(operator.id, { title: '', text: 'x' })).toEqual({ ok: false, error: 'Give the note a title.' })
    expect(memoryEvents).toEqual([])
  })

  it('T17 (slice 219b): createOnly must be a boolean, and refuses an existing title', async () => {
    const { api, operator } = await made()
    await expect(api.noteSave(operator.id, { title: 'A', text: 'x', createOnly: 'yes' } as never)).rejects.toThrow('Invalid note')
    expect(await api.noteSave(operator.id, { title: 'A', text: 'x', createOnly: true })).toMatchObject({ ok: true, file: 'a.md' })
    expect(await api.noteSave(operator.id, { title: 'A', text: 'y', createOnly: true })).toEqual({ ok: false, error: 'Another note is already called A.' })
    expect(await api.noteRead(operator.id, 'a.md')).toMatchObject({ ok: true, text: 'x' })
  })

  it('checks the shape of every argument', async () => {
    const { api, operator } = await made()
    await expect(api.noteSave(operator.id, { title: 5, text: 'x' } as never)).rejects.toThrow()
    await expect(api.noteRead(operator.id, 5 as never)).rejects.toThrow()
    await expect(api.inboxAddFile(operator.id, { name: 'a', data: 'nope' } as never)).rejects.toThrow()
  })
})
