import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { Account, DozerApi, MemoryResult, NewOperator, OperatorSpace, NewSessionRequest, Operator, OperatorChanges, OperatorId, OperatorResult, Profile, SessionSummary, Space } from '../../shared/contracts'
import { NOTES_CAP, NOTES_CAP_SMALL } from '../../shared/operatorMemory'
import { sameSpace, spacesOf } from '../../shared/operatorReach'
import { keepsMemory, operatorOfPath } from '../../shared/operators'
import { isCodexAccount, isCopilotAccount } from '../../shared/provider'
import { paths } from '../platform/paths'
import { createMemoryStore, type MemoryStore } from './memory/store'
import { checkAddSpace, checkRemoteSpace } from './reach/spaces'
import type { OperatorStore } from './store'
import { checkExistingFolder, validateColor, validateIcon, validateInstructions, validateName, validateProfile, type Checked } from './validate'

export interface OperatorServiceDeps {
  store: Pick<OperatorStore, 'list' | 'get' | 'add' | 'patch'>
  /** The live profile, or `undefined` for an unknown or deleted one. */
  getProfile(id: string): Pick<Profile, 'id' | 'deletedAt' | 'accountId'> | undefined
  getAccount(id: string): Pick<Account, 'provider'> | undefined
  sessions: { list(): SessionSummary[]; start(request: NewSessionRequest): Promise<SessionSummary> }
  /** The real path of the chat folder. */
  chatFolder(): string
  dozerHome(): string
  /** `makeHome` of `home.ts` on the running home. */
  makeHome(id: OperatorId): string
  /** `operators:changed` with the whole list. */
  emit(operators: Operator[]): void
  now?(): Date
  newId?(): string
  /** Slice 211 (B1.2): the memory folder of an operator; default `paths.operatorMemoryDir`. */
  memoryDir?(id: OperatorId): string
  /** Slice 211 (B2.10): `operators:memory-changed` for this operator; default nothing. */
  emitMemory?(id: OperatorId): void
  /** Slice 212 (B1.2): the user's spaces; the list an operator may add from. Default none. */
  spaces?(): Pick<Space, 'path' | 'hidden'>[]
  /** Slice 212 (B1.4): Remove pauses the schedules of the operator, and announces it once when any changed. Default nothing. */
  pauseSchedules?(id: OperatorId): void
}

const REMOVED = 'This operator was removed.'
const NO_MEMORY = 'This operator keeps no memory.'
const MEMORY_STAYS_ON = "This operator's memory cannot be switched off."

function parseId(value: unknown): string {
  if (typeof value !== 'string' || value === '' || value.length > 200) throw new Error('Invalid operator id')
  return value
}

/** Slice 258g (B10.1): the optional last argument of the space calls; `null` and `''` are this computer, as is a missing one. */
function parseComputer(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw new Error('Invalid computer')
  return value
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Slice 258g (waldo: clear it on removal): a computer removed from Remote hosts loses `alwaysAllow` on every operator's entries with its name,
 * ignoring case. The entries stay, so a computer of that name asks first. Returns whether anything changed.
 */
export function forgetComputer(store: Pick<OperatorStore, 'list' | 'patch'>, computer: string): boolean {
  const name = computer.toLowerCase()
  const allowed = (s: OperatorSpace): boolean => s.alwaysAllow && s.computer?.toLowerCase() === name
  let any = false
  for (const operator of store.list()) {
    const list = spacesOf(operator).filter((s) => typeof s === 'object' && s !== null)
    if (!list.some(allowed)) continue
    store.patch(operator.id, { spaces: list.map((s) => (allowed(s) ? { ...s, alwaysAllow: false } : s)) })
    any = true
  }
  return any
}

/**
 * Slice 210 (B2): the `operators` API. Every argument is checked here, the renderer is untrusted. Every call answers `{ ok, operator }` or
 * `{ ok: false, error }` with the text of the spec; a call about an operator that is not there throws. Each change emits the whole list.
 */
export function createOperatorService(deps: OperatorServiceDeps): DozerApi['operators'] {
  const now = (): Date => (deps.now ?? (() => new Date()))()
  const changed = (): void => deps.emit(deps.store.list())
  const err = (error: string): OperatorResult => ({ ok: false, error })

  function existing(id: unknown): Operator {
    const operator = deps.store.get(parseId(id))
    if (operator === undefined) throw new Error('Operator not found')
    return operator
  }

  /** The rule of B2.5 / B2.9 for a folder two live operators must not share. */
  function folderOwner(homePath: string, selfId: string): Operator | undefined {
    return operatorOfPath(
      deps.store.list().filter((o) => o.id !== selfId),
      homePath
    )
  }

  /** B4: the store of an operator that exists, is not removed and keeps memory; else the answer of B4. */
  function memoryOf(id: unknown): { store: MemoryStore; id: OperatorId } | { ok: false; error: string } {
    const operator = typeof id === 'string' && id !== '' && id.length <= 200 ? deps.store.get(id) : undefined
    if (operator === undefined || operator.removedAt !== null || !keepsMemory(operator)) return { ok: false, error: NO_MEMORY }
    return { store: createMemoryStore((deps.memoryDir ?? ((i: OperatorId) => paths.operatorMemoryDir(i)))(operator.id), now), id: operator.id }
  }

  /** Slice 214a (B2.3): the notes loaded at the start of a conversation: 20,000 characters on a Codex or Copilot profile, else 40,000. */
  function capOf(id: OperatorId): number {
    const profileId = deps.store.get(id)?.profileId
    const profile = profileId ? deps.getProfile(profileId) : undefined
    const account = profile?.accountId ? deps.getAccount(profile.accountId) : undefined
    return isCodexAccount(account) || isCopilotAccount(account) ? NOTES_CAP_SMALL : NOTES_CAP
  }

  /** Runs one memory call; a change (an `ok` answer of a call that writes) is announced. */
  function memoryCall<T>(id: unknown, writes: boolean, run: (store: MemoryStore) => MemoryResult<T>): MemoryResult<T> {
    const found = memoryOf(id)
    if (!('store' in found)) return found
    const result = run(found.store)
    if (writes && result.ok) deps.emitMemory?.(found.id)
    return result
  }

  return {
    async list() {
      return deps.store.list()
    },

    async create(input: NewOperator): Promise<OperatorResult> {
      if (!isObject(input)) throw new Error('Invalid operator')
      const operators = deps.store.list()
      const name = validateName(input.name, operators)
      if (!name.ok) return err(name.error)
      const profile = validateProfile(input.profileId, deps)
      if (!profile.ok) return err(profile.error)
      const icon = validateIcon(input.icon ?? null)
      if (!icon.ok) return err(icon.error)
      const color = validateColor(input.color ?? null)
      if (!color.ok) return err(color.error)
      const instructions = validateInstructions(input.instructions ?? '')
      if (!instructions.ok) return err(instructions.error)
      let homePath: string
      let homeKind: Operator['homeKind']
      const id = (deps.newId ?? randomUUID)()
      if (input.existingFolder !== undefined) {
        const folder = checkExistingFolder(input.existingFolder, { chatFolder: deps.chatFolder(), dozerHome: deps.dozerHome(), operators })
        if (!folder.ok) return err(folder.error)
        homePath = folder.realPath
        homeKind = 'existing'
      } else {
        homePath = deps.makeHome(id)
        homeKind = 'dozer'
      }
      const operator: Operator = {
        id,
        name: name.value,
        icon: icon.value,
        color: color.value,
        profileId: profile.value,
        homePath,
        homeKind,
        instructions: instructions.value,
        showFiles: homeKind === 'existing', // B2.6 (P7)
        keepMemory: homeKind === 'dozer', // slice 211 B1.1: fixed on for a folder Dozer keeps, off to start for an existing one (P11)
        createdAt: now().toISOString(),
        removedAt: null
      }
      deps.store.add(operator)
      changed()
      return { ok: true, operator }
    },

    async update(id: OperatorId, changes: OperatorChanges): Promise<OperatorResult> {
      const operator = existing(id)
      if (!isObject(changes)) throw new Error('Invalid changes')
      if (operator.removedAt !== null) return err(REMOVED)
      const patch: Partial<Operator> = {}
      const apply = <T>(checked: Checked<T>, key: keyof Operator): string | undefined => {
        if (!checked.ok) return checked.error
        ;(patch as Record<string, unknown>)[key] = checked.value
        return undefined
      }
      // B2.7: only these six; `homePath` and `homeKind` are never changed.
      const steps: (() => string | undefined)[] = []
      if (changes.name !== undefined) steps.push(() => apply(validateName(changes.name, deps.store.list(), operator.id), 'name'))
      if (changes.profileId !== undefined) steps.push(() => apply(validateProfile(changes.profileId, deps), 'profileId'))
      if (changes.icon !== undefined) steps.push(() => apply(validateIcon(changes.icon), 'icon'))
      if (changes.color !== undefined) steps.push(() => apply(validateColor(changes.color), 'color'))
      if (changes.instructions !== undefined) steps.push(() => apply(validateInstructions(changes.instructions), 'instructions'))
      if (changes.showFiles !== undefined) {
        if (typeof changes.showFiles !== 'boolean') throw new Error('showFiles must be true or false')
        patch.showFiles = changes.showFiles
      }
      if (changes.keepMemory !== undefined) {
        if (typeof changes.keepMemory !== 'boolean') throw new Error('keepMemory must be true or false')
        if (!changes.keepMemory && operator.homeKind === 'dozer') return err(MEMORY_STAYS_ON)
        patch.keepMemory = changes.keepMemory
      }
      for (const step of steps) {
        const error = step()
        if (error !== undefined) return err(error)
      }
      const updated = deps.store.patch(operator.id, patch)
      changed()
      return { ok: true, operator: updated }
    },

    async remove(id: OperatorId): Promise<OperatorResult> {
      const operator = existing(id)
      if (operator.removedAt !== null) return err(REMOVED)
      // B2.8 (P14): open conversations of the folder block it; a Done one does not.
      const open = deps.sessions.list().filter((s) => s.origin === 'dozer' && s.status !== 'done' && operatorOfPath([operator], s.projectPath) !== undefined).length
      if (open > 0) return err(`Mark its ${open} open ${open === 1 ? 'conversation' : 'conversations'} Done first.`)
      const removed = deps.store.patch(operator.id, { removedAt: now().toISOString() })
      deps.pauseSchedules?.(operator.id) // B1.4 (P11): its schedules stop; Restore resumes none
      changed()
      return { ok: true, operator: removed }
    },

    async restore(id: OperatorId): Promise<OperatorResult> {
      const operator = existing(id)
      if (operator.removedAt === null) return { ok: true, operator }
      // B2.9: the name and folder rules again, since another operator may have taken them meanwhile.
      const name = validateName(operator.name, deps.store.list(), operator.id)
      if (!name.ok) return err(name.error)
      const owner = folderOwner(operator.homePath, operator.id)
      if (owner !== undefined) return err(`This folder already belongs to ${owner.name}.`)
      const restored = deps.store.patch(operator.id, { removedAt: null })
      changed()
      return { ok: true, operator: restored }
    },

    async startConversation(id: OperatorId, request?: { firstMessage?: string }): Promise<SessionSummary> {
      const operator = existing(id)
      if (operator.removedAt !== null) throw new Error(REMOVED)
      if (request !== undefined && !isObject(request)) throw new Error('Invalid request')
      const firstMessage = request?.firstMessage
      if (firstMessage !== undefined && typeof firstMessage !== 'string') throw new Error('Invalid first message')
      const profile = deps.getProfile(operator.profileId)
      if (profile === undefined || profile.deletedAt !== null) throw new Error('Profile not found.')
      if (operator.homeKind === 'dozer' && !existsSync(operator.homePath)) deps.makeHome(operator.id)
      return deps.sessions.start({ profileId: operator.profileId, projectPath: operator.homePath, firstMessage })
    },

    // Slice 212 (B1.2): the spaces of an operator. Each is an `OperatorResult` and announces the whole list on success. Slice 258g (B10.1): a
    // space is its path and its computer.
    async addSpace(id: OperatorId, path: string, computer?: string): Promise<OperatorResult> {
      const operator = existing(id)
      const there = parseComputer(computer)
      if (operator.removedAt !== null) return err(REMOVED)
      const checked = there === undefined ? checkAddSpace(operator, path, deps.spaces?.() ?? []) : checkRemoteSpace(operator, path, there)
      if (!checked.ok) return err(checked.error)
      const entry = { path: checked.path, ...(there !== undefined ? { computer: there } : {}), alwaysAllow: false, addedAt: now().toISOString() }
      const updated = deps.store.patch(operator.id, { spaces: [...spacesOf(operator), entry] })
      changed()
      return { ok: true, operator: updated }
    },

    async removeSpace(id: OperatorId, path: string, computer?: string): Promise<OperatorResult> {
      const operator = existing(id)
      const there = parseComputer(computer)
      if (operator.removedAt !== null) return err(REMOVED)
      const list = spacesOf(operator)
      const wanted = (s: (typeof list)[number]): boolean => typeof path === 'string' && sameSpace(s, path, there)
      if (!list.some(wanted)) return err(`${operator.name} does not have this space.`)
      const updated = deps.store.patch(operator.id, { spaces: list.filter((s) => !wanted(s)) })
      changed()
      return { ok: true, operator: updated }
    },

    async setAlwaysAllow(id: OperatorId, path: string, on: boolean, computer?: string): Promise<OperatorResult> {
      const operator = existing(id)
      const there = parseComputer(computer)
      if (typeof on !== 'boolean') throw new Error('on must be true or false')
      if (operator.removedAt !== null) return err(REMOVED)
      const list = spacesOf(operator)
      const wanted = (s: (typeof list)[number]): boolean => typeof path === 'string' && sameSpace(s, path, there)
      if (!list.some(wanted)) return err(`${operator.name} does not have this space.`)
      const updated = deps.store.patch(operator.id, { spaces: list.map((s) => (wanted(s) ? { ...s, alwaysAllow: on } : s)) })
      changed()
      return { ok: true, operator: updated }
    },

    // Slice 211 (B4): the calls of the Memory tab. A file travels by value; no path is passed or granted.
    async memory(id: OperatorId) {
      return memoryCall(id, false, (store) => ({ ok: true as const, memory: store.memory(capOf(id)) }))
    },

    async noteRead(id: OperatorId, file: string) {
      if (typeof file !== 'string') throw new Error('Invalid note file')
      return memoryCall(id, false, (store) => store.readNote(file))
    },

    async noteSave(id: OperatorId, input) {
      if (!isObject(input) || typeof input.title !== 'string' || typeof input.text !== 'string') throw new Error('Invalid note')
      if (input.file !== undefined && typeof input.file !== 'string') throw new Error('Invalid note file')
      const base = input.base
      if (base !== undefined && (!isObject(base) || typeof base.version !== 'string' || (base.overwrite !== undefined && typeof base.overwrite !== 'boolean'))) throw new Error('Invalid base version')
      if (input.createOnly !== undefined && typeof input.createOnly !== 'boolean') throw new Error('Invalid note')
      const only = input.createOnly === true ? { createOnly: true } : {}
      return memoryCall(id, true, (store) => store.saveNote({ title: input.title, text: input.text, ...(input.file !== undefined ? { file: input.file } : {}), ...(base !== undefined ? { base } : {}), ...only }))
    },

    async noteRemove(id: OperatorId, file: string) {
      if (typeof file !== 'string') throw new Error('Invalid note file')
      return memoryCall(id, true, (store) => store.removeNote(file))
    },

    async noteRestore(id: OperatorId, removedFile: string) {
      if (typeof removedFile !== 'string') throw new Error('Invalid note file')
      return memoryCall(id, true, (store) => store.restoreNote(removedFile))
    },

    async inboxAddText(id: OperatorId, text: string) {
      if (typeof text !== 'string') throw new Error('Invalid text')
      return memoryCall(id, true, (store) => store.addInboxText(text))
    },

    async inboxAddFile(id: OperatorId, file) {
      if (!isObject(file) || typeof file.name !== 'string' || !ArrayBuffer.isView(file.data)) throw new Error('Invalid file')
      const data = file.data as Uint8Array
      return memoryCall(id, true, (store) => store.addInboxFile(file.name, data))
    },

    async inboxRead(id: OperatorId, name: string, done: boolean) {
      if (typeof name !== 'string' || typeof done !== 'boolean') throw new Error('Invalid inbox item')
      return memoryCall(id, false, (store) => store.readInbox(name, done))
    }
  }
}
