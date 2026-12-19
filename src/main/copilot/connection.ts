import { existsSync, mkdirSync } from 'node:fs'
import type { Account } from '../../shared/contracts'
import { isCopilotAccount } from '../../shared/provider'
import { mapLegacy, type LegacyOption } from '../platform/legacyPath'
import { paths } from '../platform/paths'
import { currentLegacy } from '../platform/startMove'
import { createCopilotClient, type CopilotClient, type CopilotClientInput } from './client'
import { buildCopilotEnv, ensureCopilotGhStub } from './env'

/** The client methods of a check, a login and a logout (slice 70, B3, B4). Tests and the dev fake supply plain objects of this shape. */
export type CopilotAccountClient = Pick<CopilotClient, 'start' | 'stop' | 'forceStop' | 'getAuthStatus' | 'createSession' | 'resumeSession' | 'listModels' | 'rpc'>

/** Throws unless the account is a Copilot account on its own Copilot home: a Claude or Codex folder never becomes a COPILOT_HOME. */
export function assertCopilotAccount(account: Account, env: NodeJS.ProcessEnv = process.env, legacy: LegacyOption | undefined = currentLegacy(env)): void {
  // Slice 190c: an account made before the move still stores its folder under the old data folder; while that is the link to the new one it is the same folder.
  if (!isCopilotAccount(account) || mapLegacy(account.configDir, legacy) !== paths.accountCopilotHome(account.id, env)) {
    throw new Error(`Refusing to run Copilot on "${account.label}": it is not a Copilot account`)
  }
}

export interface OpenCopilotClientInput {
  account: Account
  runtimePath: string
  baseEnv: NodeJS.ProcessEnv
  loginShellPath?: string
  version: string
  env?: NodeJS.ProcessEnv
  Client?: CopilotClientInput['Client']
}

/**
 * A client on the bundled runtime for one Copilot account (slice 70, B3.2). Never creates the account's folder (Dozer writes nothing
 * into it, decisions 62, 63); makes the empty working folder and the cache folder, 0700.
 */
export function openCopilotClient(input: OpenCopilotClientInput): CopilotAccountClient {
  const { account, env } = input
  assertCopilotAccount(account, env)
  if (!existsSync(account.configDir)) throw new Error('The Copilot folder of this account is missing.')
  const cwd = paths.copilotCwd(env)
  const cacheHome = paths.copilotCacheHome(env)
  mkdirSync(cwd, { recursive: true, mode: 0o700 })
  mkdirSync(cacheHome, { recursive: true, mode: 0o700 })
  const binDir = paths.copilotBin(env)
  ensureCopilotGhStub(binDir) // decision 753: no gh fallback to the user's own token
  return createCopilotClient({
    runtimePath: input.runtimePath,
    copilotHome: account.configDir,
    cwd,
    env: buildCopilotEnv({ base: input.baseEnv, copilotHome: account.configDir, cacheHome, loginShellPath: input.loginShellPath, binDir }),
    version: input.version,
    Client: input.Client
  })
}
