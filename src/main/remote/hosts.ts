import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname } from 'node:path'
import type { RemoteHostEntry } from '../../shared/remote'
import { renameWithRetry } from '../platform/renameRetry'
import { isSshTarget } from './ssh'

export interface HostsFile {
  hosts: RemoteHostEntry[]
  attachedId: string | null
}

const MAX_HOSTS = 8
const MAX_NAME = 40
const EMPTY: HostsFile = { hosts: [], attachedId: null }

function validEntry(value: unknown): value is RemoteHostEntry {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return typeof v['id'] === 'string' && v['id'] !== '' && typeof v['name'] === 'string' && v['name'] !== '' && typeof v['target'] === 'string' && isSshTarget(v['target'])
}

/** B3.1: an unreadable or wrongly shaped file reads as empty; an entry that is not valid is dropped. Never throws. */
export function loadHosts(file: string): HostsFile {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ...EMPTY, hosts: [] }
    const object = raw as Record<string, unknown>
    const hosts = Array.isArray(object['hosts']) ? object['hosts'].filter(validEntry).map((h) => ({ id: h.id, name: h.name, target: h.target })).slice(0, MAX_HOSTS) : []
    const attached = object['attachedId']
    return { hosts, attachedId: typeof attached === 'string' && attached !== '' ? attached : null }
  } catch {
    return { ...EMPTY, hosts: [] }
  }
}

/** Mode 0600 from the first byte, temp file first, then rename (atomic). Throws on a write error. */
function save(file: string, data: HostsFile): void {
  mkdirSync(dirname(file), { recursive: true })
  const temp = `${file}.tmp`
  writeFileSync(temp, JSON.stringify({ version: 1, hosts: data.hosts, attachedId: data.attachedId }, null, 2) + '\n', { mode: 0o600 })
  chmodSync(temp, 0o600)
  renameWithRetry(temp, file)
}

/** B3.1: validates in the order of the spec and returns the new list. */
export function addHost(file: string, name: string, target: string): RemoteHostEntry[] {
  const current = loadHosts(file)
  const cleanName = name.trim()
  const cleanTarget = target.trim()
  if (cleanName === '') throw new Error('Enter a name.')
  if (cleanName.length > MAX_NAME) throw new Error(`The name is longer than ${MAX_NAME} characters.`)
  if (current.hosts.some((h) => h.name.toLowerCase() === cleanName.toLowerCase())) throw new Error('A host with this name exists.')
  if (cleanTarget === '') throw new Error('Enter the ssh target, like waldo@macmini.')
  if (!isSshTarget(cleanTarget)) throw new Error('That is not an ssh target.')
  if (current.hosts.length >= MAX_HOSTS) throw new Error('No more than 8 hosts.')
  const hosts = [...current.hosts, { id: randomUUID(), name: cleanName, target: cleanTarget }]
  save(file, { hosts, attachedId: current.attachedId })
  return hosts
}

/** Removing the attached host also clears `attachedId`. An unknown id changes nothing. */
export function removeHost(file: string, id: string): RemoteHostEntry[] {
  const current = loadHosts(file)
  const hosts = current.hosts.filter((h) => h.id !== id)
  if (hosts.length !== current.hosts.length) save(file, { hosts, attachedId: current.attachedId === id ? null : current.attachedId })
  return hosts
}

export function setAttached(file: string, id: string | null): void {
  const current = loadHosts(file)
  save(file, { hosts: current.hosts, attachedId: id })
}
