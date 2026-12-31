import { hostname, userInfo } from 'node:os'
import { app, BrowserWindow } from 'electron'
import { isTestCopy } from '../../shared/testCopy'
import type { RemoteServing } from '../../shared/remote'
import { classOf, eventClassOf } from '../../shared/remoteClasses'
import { appSettings } from '../appSettings/instance'
import { addEventSink, emitEvent } from '../ipc/registry'
import { apiRouter } from '../ipc/router'
import { log } from '../platform/log'
import { paths } from '../platform/paths'
import { spaceOriginKey } from '../spaces/origin'
import { createRemoteHost, type RemoteHost } from './host'
import { peersChanged, registerLinkSide, serveLink } from './peersInstance'

/** Slice 122 (P23): hosts and clients are Macs only; on another platform nothing of the slice shows or runs. */
export function remoteSupported(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'darwin'
}

/**
 * B2.2 (P14): a normal copy serves when `remoteHost` is true and ignores DOZER_REMOTE_HOST; a test copy serves only with
 * DOZER_REMOTE_HOST=1, whatever the setting.
 */
export function shouldServe(settings: { remoteHost: boolean }, env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): boolean {
  if (!remoteSupported(platform)) return false
  return isTestCopy(env) ? env['DOZER_REMOTE_HOST'] === '1' : settings.remoteHost
}

let host: RemoteHost | null = null
let setting = false
let started = false
let quitting = false
let listening = false
let clients = 0
let error: string | null = null
let chain: Promise<void> = Promise.resolve()
let removeSink: (() => void) | null = null

const hostName = (): string => hostname().replace(/\.local$/i, '')

export function remoteServing(): RemoteServing {
  return {
    supported: remoteSupported(),
    on: started && shouldServe({ remoteHost: setting }, process.env),
    listening,
    testCopy: isTestCopy(process.env),
    clients,
    error,
    target: `${userInfo().username}@${hostName()}`
  }
}

function publish(): void {
  if (quitting) return
  emitEvent(() => BrowserWindow.getAllWindows(), 'remote:serving', remoteServing())
}

async function reconcile(): Promise<void> {
  if (quitting) return
  const want = shouldServe({ remoteHost: setting }, process.env)
  if (want && !host) {
    const next = createRemoteHost({
      socketPath: paths.remoteSocket(),
      appVersion: app.getVersion(),
      name: hostName(),
      testCopy: isTestCopy(process.env),
      dispatch: (channel, args) => apiRouter.dispatch(channel, args),
      classOf,
      eventClassOf,
      // Slice 134a (P5): the repo identity of what a watch client sees, read at each send from the config file, no cache.
      decorate: (s) => ({ ...s, originKey: spaceOriginKey(s.projectPath) }),
      onClients: (count) => {
        clients = count
        publish()
      },
      // Slice 258a: the link calls of the computers connected to this one.
      links: (clientKey, method, payload) => serveLink(`client:${clientKey}`, method, payload),
      onPeers: peersChanged,
      now: () => Date.now()
    })
    try {
      await next.start()
      if (quitting) {
        await next.stop()
        return
      }
      host = next
      listening = true
      error = null
      clients = 0
    } catch (e) {
      listening = false
      error = e instanceof Error ? e.message : String(e)
      log('warn', 'remote', 'the host socket did not start', { error })
    }
  } else if (!want && host) {
    const old = host
    host = null
    await old.stop()
    listening = false
    clients = 0
    error = null
    peersChanged()
  } else if (!want) {
    error = null
  }
  publish()
}

function schedule(): void {
  chain = chain.then(reconcile, reconcile)
}

/** B2.2: called once from `main()` right after `startSchedules()`. Every event of class `forwarded` goes to the attached clients. */
export function startRemoteHost(): void {
  if (started) return
  started = true
  registerLinkSide('host', {
    sources: () => (host?.peers() ?? []).map((p) => ({ key: `client:${p.key}`, kind: 'client', name: p.name, announced: p.name, since: p.since })),
    send: (sourceKey, method, payload) => (host ? host.call(sourceKey.slice('client:'.length), method, payload) : Promise.reject(new Error('The connection was lost.')))
  })
  setting = appSettings().remoteHost
  removeSink = addEventSink((event, payload) => host?.send(event, payload))
  schedule()
}

/** B2.1: `settings.update` calls this when `remoteHost` changed. */
export function setRemoteHostEnabled(on: boolean): void {
  setting = on
  if (started) schedule()
}

/** B2.9: `bye`, `host quit` to every client, the socket file removed. The first part runs synchronously (the quit step does not wait). */
export function stopRemoteHost(): Promise<void> {
  quitting = true
  removeSink?.()
  removeSink = null
  const old = host
  host = null
  listening = false
  const stopped = old ? old.stop() : Promise.resolve()
  chain = chain.then(() => stopped, () => stopped)
  return chain
}

/** For `settings`-free callers: how many clients are connected to this Mac as a host, attached and watch (122f's notification rule, widened by 127a, decision 1494). */
export function hostClientCount(): number {
  return host?.connected() ?? 0
}
