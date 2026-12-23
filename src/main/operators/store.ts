import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Operator } from '../../shared/contracts'
import { log } from '../platform/log'
import { paths } from '../platform/paths'
import { renameWithRetry } from '../platform/renameRetry'

/** Slice 210 (B1.1): `<DOZER_HOME>/operators.json`, `{ version: 1, operators: [...] }`. */
interface OperatorsDocument {
  version: 1
  operators: Operator[]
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

  constructor(
    private readonly file: string = paths.operatorsFile(),
    private readonly options: OperatorStoreOptions = {}
  ) {
    this.operators = this.load()
  }

  private load(): Operator[] {
    if (!existsSync(this.file)) return []
    try {
      const parsed: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      const list = (parsed as { operators?: unknown } | null)?.operators
      if (!Array.isArray(list) || !list.every(isRecord)) throw new Error('not an operators document')
      return list.map((o) => ({ ...o }))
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
    const document: OperatorsDocument = { version: 1, operators: this.operators }
    write(temp, JSON.stringify(document, null, 2) + '\n')
    // A stale temp file keeps its old mode (the `mode` of writeFileSync only applies to a new file): 0600 before it replaces the real one.
    if (process.platform !== 'win32' && existsSync(temp)) chmodSync(temp, 0o600)
    renameWithRetry(temp, this.file)
  }
}
