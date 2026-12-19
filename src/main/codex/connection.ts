import { existsSync, mkdirSync } from 'node:fs'
import type { Account } from '../../shared/contracts'
import { isCodexAccount } from '../../shared/provider'
import { mapLegacy, type LegacyOption } from '../platform/legacyPath'
import { paths } from '../platform/paths'
import { currentLegacy } from '../platform/startMove'
import { buildCodexEnv } from './env'
import { startCodexServer } from './process'
import type { RpcTransport } from './rpc'

/** One short `codex app-server` of one Codex account: the transport to talk over and a `stop()` that ends the process. */
export interface CodexConnection {
  transport: RpcTransport
  stop(): Promise<void>
}

/**
 * Slice 66, B3.1: Codex runs only on a Codex account whose folder is its own Codex home, so it can never be started on a Claude config
 * dir, whatever a stored file says (decisions 62, 65, 624).
 */
export function assertCodexAccount(account: Account, env: NodeJS.ProcessEnv = process.env, legacy: LegacyOption | undefined = currentLegacy(env)): void {
  // Slice 190c: an account made before the move still stores its folder under the old data folder; while that is the link to the new one it is the same folder.
  if (!isCodexAccount(account) || mapLegacy(account.configDir, legacy) !== paths.accountCodexHome(account.id, env)) {
    throw new Error(`Refusing to run Codex on "${account.label}": it is not a Codex account`)
  }
}

/**
 * Slice 66, B3.2: starts `codex app-server` with `CODEX_HOME` = the account's folder, in the empty folder `<DOZER_HOME>/codex-cwd`. The
 * start arguments are the fixed list of slice 65; nothing else reaches the command line (decision 80). It never creates the account's folder.
 */
export function openCodexConnection(input: {
  account: Account
  binary: string
  baseEnv: NodeJS.ProcessEnv
  loginShellPath?: string
  /** Resolves DOZER_HOME; defaults to process.env. */
  env?: NodeJS.ProcessEnv
  start?: typeof startCodexServer
}): CodexConnection {
  const env = input.env ?? process.env
  assertCodexAccount(input.account, env)
  if (!existsSync(input.account.configDir)) throw new Error('The Codex folder of this account is missing.')
  const cwd = paths.codexCwd(env)
  mkdirSync(cwd, { recursive: true, mode: 0o700 })
  const codexEnv = buildCodexEnv({ base: input.baseEnv, codexHome: input.account.configDir, loginShellPath: input.loginShellPath })
  const server = (input.start ?? startCodexServer)({ binary: input.binary, env: codexEnv, cwd })
  return { transport: server.transport, stop: server.stop }
}
