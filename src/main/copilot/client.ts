import { CopilotClient, RuntimeConnection } from '@github/copilot-sdk'
import { log } from '../platform/log'
import { copilotRuntimeArgs } from './args'
import { assertCopilotScrubbed } from './env'

/** The one file that imports the SDK; later Copilot slices import what they need through it (slice 69, B3). */
export { CopilotClient, RuntimeConnection }

export const COPILOT_STOP_GRACE_MS = 5000

export interface CopilotClientInput {
  runtimePath: string
  copilotHome: string
  cwd: string
  env: Record<string, string>
  version: string
  /** Tests pass the fake's class. */
  Client?: new (options: ConstructorParameters<typeof CopilotClient>[0]) => CopilotClient
}

/**
 * A client on the bundled runtime with fixed arguments. The env goes on the connection only (the SDK refuses it twice). Never passes
 * `gitHubToken`, `mode`, `telemetry`, a client-level `env` or another connection kind: the stored login in `copilotHome` is the only
 * credential.
 */
export function createCopilotClient(input: CopilotClientInput): CopilotClient {
  assertCopilotScrubbed(input.env)
  if (input.env['COPILOT_HOME'] !== input.copilotHome) throw new Error('Refusing to start Copilot: COPILOT_HOME does not match its folder')
  const Client = input.Client ?? CopilotClient
  return new Client({
    connection: RuntimeConnection.forStdio({ path: input.runtimePath, args: copilotRuntimeArgs(), env: input.env }),
    baseDirectory: input.copilotHome,
    workingDirectory: input.cwd,
    useLoggedInUser: true,
    logLevel: 'error',
    clientInfo: { applicationName: 'claunes-agents', applicationVersion: input.version }
  })
}

const stopping = new WeakMap<object, Promise<void>>()

/** `stop()`, then `forceStop()` when it has not resolved after the grace. Errors are counted in the log, never their text, and never rethrown. */
export function stopCopilotClient(client: Pick<CopilotClient, 'stop' | 'forceStop'>, graceMs: number = COPILOT_STOP_GRACE_MS): Promise<void> {
  const existing = stopping.get(client)
  if (existing) return existing
  const promise = new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let finished = false
    const finish = (count: number): void => {
      if (finished) return // stop and forceStop may both answer: one warn line per client
      finished = true
      if (timer) clearTimeout(timer)
      if (count > 0) log('warn', 'copilot', 'stop', { count })
      resolve()
    }
    const errorCount = (answer: unknown): number => (Array.isArray(answer) ? answer.length : 0)
    timer = setTimeout(() => {
      timer = undefined
      try {
        client.forceStop().then(() => finish(0), () => finish(1))
      } catch {
        finish(1)
      }
    }, graceMs)
    try {
      client.stop().then((answer) => finish(errorCount(answer)), () => finish(1))
    } catch {
      finish(1)
    }
  })
  stopping.set(client, promise)
  return promise
}
