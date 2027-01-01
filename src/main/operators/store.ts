import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Operator, OperatorSpace } from '../../shared/contracts'
import { spacesOf } from '../../shared/operatorReach'
import { log } from '../platform/log'
import { paths } from '../platform/paths'
import { renameWithRetry } from '../platform/renameRetry'

/** Slice 210 (B1.1): `<DOZER_HOME>/operators.json`, `{ version: 1, operators: [...] }`. */
interface OperatorsDocument {
  version: 1
  operators: StoredOperator[]
}

/**
 * Slice 258g (waldo: store them separately): on disk the spaces of other computers are under `remoteSpaces`, which an older Dozer does not
 * read, so it never takes one for a space of this computer. In memory they are one list, `spaces`.
 */
type StoredOperator = Operator & { remoteSpaces?: OperatorSpace[] }

/** Slice 258h (B11.6): an entry of a damaged file that is no object, or has no path, is dropped. */
const isEntry = (space: unknown): space is OperatorSpace => typeof space === 'object' && space !== null && typeof (space as { path?: unknown }).path === 'string'

const isRemote = (space: unknown): space is OperatorSpace => typeof (space as { computer?: unknown } | null)?.computer === 'string'

function stored(op: Operator): StoredOperator {
  const list = spacesOf(op)
  const remote = list.filter(isRemote)
  return remote.length === 0 ? op : { ...op, spaces: list.filter((s) => !isRemote(s)), remoteSpaces: remote }
}

/** One list again, in the order the entries were added. `moved`: an entry with a computer was under `spaces`, as only a build of this branch wrote it. */
function loaded(record: StoredOperator): { operator: Operator; moved: boolean } {
  const { remoteSpaces, ...operator } = record
  if (Array.isArray(operator.spaces)) operator.spaces = operator.spaces.filter(isEntry)
  const here = spacesOf(operator)
  const there = Array.isArray(remoteSpaces) ? remoteSpaces.filter(isEntry).filter(isRemote) : []
  const moved = here.some(isRemote)
  if (there.length === 0 && !moved) return { operator, moved }
  return { operator: { ...operator, spaces: [...here, ...there].sort((a, b) => String(a.addedAt).localeCompare(String(b.addedAt))) }, moved }
}

export interface OperatorStoreOptions {
  /** Writes the temp file of an atomic save. Tests inject a failing one to simulate a crash. */
  writeTemp?: (path: string, data: string) => void
}

function isRecord(value: unknown): value is Operator {
  if (typeof value !== 'object' || value === null) return false
  const o = value as Record<string, unknown>
  return typeof o['id'] === 'string' && typeof o['name'] === 'string' && typeof o['profileId'] === 'string' && typeof o['homePath'] === 'string' && (o['removedAt'] === null || typeof o['removedAt'] === 'string')
}

/**
 * The operators, in one JSON file written as `ProfileStore.save` writes: a temp file (0600), then a rename. Records are kept forever; Remove
 * sets `removedAt` (P14). A file that does not parse is set aside as `operators.json.broken` and Dozer starts with none (P29).
 */
export class OperatorStore {
  private operators: Operator[]
  private moved = false

  constructor(
    private readonly file: string = paths.operatorsFile(),
    private readonly options: OperatorStoreOptions = {}
  ) {
    this.operators = this.load()
    if (!this.moved) return
    try {
      this.save()
    } catch (error) {
      log('warn', 'operators', 'operators.json could not be rewritten', { error: error instanceof Error ? error.message : String(error) })
    }
  }

  private load(): Operator[] {
    if (!existsSync(this.file)) return []
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      const list = (parsed as { operators?: unknown } | null)?.operators
      if (!Array.isArray(list) || !list.every(isRecord)) throw new Error('not an operators document')
      return list.map((o) => {
        const { operator, moved } = loaded(o)
        this.moved ||= moved
        return operator
      })
    } catch (error) {
      const broken = `${this.file}.broken`
      try {
        renameSync(this.file, broken) // overwrites an older .broken file
      } catch (renameError) {
        log('warn', 'operators', 'operators.json is damaged and could not be set aside', { error: renameError instanceof Error ? renameError.message : String(renameError) })
        return []
      }
      log('warn', 'operators', 'operators.json was damaged and is set aside as operators.json.broken', { error: error instanceof Error ? error.message : String(error) })
      return []
    }
  }

  list(): Operator[] {
    return this.operators.map((o) => ({ ...o }))
  }

  get(id: string): Operator | undefined {
    const found = this.operators.find((o) => o.id === id)
    return found ? { ...found } : undefined
  }

  add(op: Operator): void {
    this.operators.push({ ...op })
    this.persist(() => this.operators.pop())
  }

  /** Merges `changes` into the record and saves; throws `Operator not found` for an unknown id. Returns the new record. */
  patch(id: string, changes: Partial<Operator>): Operator {
    const index = this.operators.findIndex((o) => o.id === id)
    if (index < 0) throw new Error('Operator not found')
    const previous = this.operators[index]!
    this.operators[index] = { ...previous, ...changes, id: previous.id }
    this.persist(() => (this.operators[index] = previous))
    return { ...this.operators[index]! }
  }

  private persist(rollback: () => unknown): void {
    try {
      this.save()
    } catch (error) {
      rollback()
      throw error
    }
  }

  private save(): void {
    mkdirSync(dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp`
    const write = this.options.writeTemp ?? ((path: string, data: string) => writeFileSync(path, data, { mode: 0o600 }))
    const document: OperatorsDocument = { version: 1, operators: this.operators.map(stored) }
    write(temp, JSON.stringify(document, null, 2) + '\n')
    // A stale temp file keeps its old mode (the `mode` of writeFileSync only applies to a new file): 0600 before it replaces the real one.
    if (process.platform !== 'win32' && existsSync(temp)) chmodSync(temp, 0o600)
    renameWithRetry(temp, this.file)
  }
}
