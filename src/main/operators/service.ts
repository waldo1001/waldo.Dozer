import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { Account, DozerApi, NewOperator, NewSessionRequest, Operator, OperatorChanges, OperatorId, OperatorResult, Profile, SessionSummary } from '../../shared/contracts'
import { operatorOfPath } from '../../shared/operators'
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
}

const REMOVED = 'This operator was removed.'

function parseId(value: unknown): string {
  if (typeof value !== 'string' || value === '' || value.length > 200) throw new Error('Invalid operator id')
  return value
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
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
    }
  }
}
