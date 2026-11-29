import { useCallback, useEffect, useState } from 'react'
import type { RemoteHostEntry, RemoteStatus } from '../../../shared/remote'
import { api } from '../lib/api'

const IDLE: RemoteStatus = { supported: false, state: 'detached', showsHost: false, hostId: null, name: null, error: null, detail: null, localWaiting: 0 }

/** The host list is shared by the card and the switch: one of them changes it, both show it. */
let sharedHosts: RemoteHostEntry[] = []
const listeners = new Set<(hosts: RemoteHostEntry[]) => void>()
function setSharedHosts(next: RemoteHostEntry[]): void {
  sharedHosts = next
  for (const listener of [...listeners]) listener(next)
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(e)
}

export interface UseRemote {
  status: RemoteStatus
  hosts: RemoteHostEntry[]
  loaded: boolean
  addHost(name: string, target: string): Promise<void>
  removeHost(id: string): Promise<void>
  /** `null` is This Mac. */
  choose(id: string | null): Promise<void>
}

/** Slice 122d: what this window knows about the client side; follows `remote:status`. */
export function useRemote(): UseRemote {
  const [status, setStatus] = useState<RemoteStatus>(IDLE)
  const [hosts, setHosts] = useState<RemoteHostEntry[]>(sharedHosts)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    let current = true
    const off = api.on('remote:status', (next) => setStatus(next))
    listeners.add(setHosts)
    void Promise.all([api.remote.status(), api.remote.hosts()])
      .then(([s, h]) => {
        if (!current) return
        setStatus((now) => (now === IDLE ? s : now))
        setSharedHosts(h)
        setLoaded(true)
      })
      .catch(() => undefined)
    return () => {
      current = false
      off()
      listeners.delete(setHosts)
    }
  }, [])
  const addHost = useCallback(async (name: string, target: string) => {
    setSharedHosts(await api.remote.addHost(name, target))
  }, [])
  const removeHost = useCallback(async (id: string) => {
    setSharedHosts(await api.remote.removeHost(id))
  }, [])
  const choose = useCallback(async (id: string | null) => {
    setStatus(id === null ? await api.remote.detach() : await api.remote.attach(id))
  }, [])
  return { status, hosts, loaded, addHost, removeHost, choose }
}
