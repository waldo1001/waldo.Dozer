import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Decision 8. `DOZER_HOME` overrides the root so tests and smoke runs never touch ~/.dozer.
 * Every slice resolves paths through here; no slice hardcodes "~/.dozer".
 */
export function dozerHome(env: NodeJS.ProcessEnv = process.env): string {
  return env['DOZER_HOME'] ?? join(homedir(), '.dozer')
}

export const paths = {
  home: (env?: NodeJS.ProcessEnv) => dozerHome(env),
  profilesFile: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'profiles.json'),
  profileConfigDir: (profileId: string, env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'profiles', profileId, 'claude'),
  /** Decision 62: an account's config dir (login, transcripts, .claude.json). Dozer writes nothing else into it. */
  accountConfigDir: (accountId: string, env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'accounts', accountId, 'claude'),
  /** Slice 66 (decision 626): the CODEX_HOME of a Codex account: login, history, pictures. Only `codex` writes there. */
  accountCodexHome: (accountId: string, env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'accounts', accountId, 'codex'),
  /** Slice 66: the empty working folder of the short Codex processes of a check and a login. Created 0700 by `openCodexConnection`. */
  codexCwd: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'codex-cwd'),
  /** Slice 70 (decision 706): the COPILOT_HOME of a Copilot account: login and history. Only `copilot` writes there. */
  accountCopilotHome: (accountId: string, env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'accounts', accountId, 'copilot'),
  /** Slice 70: the empty working folder of the short Copilot runtimes of a check and a login. Created 0700 by `openCopilotClient`. */
  copilotCwd: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'copilot-cwd'),
  /** Slice 69 (P14): COPILOT_CACHE_HOME of every Copilot runtime, so nothing unpacks into ~/Library/Caches/copilot. */
  copilotCacheHome: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'copilot-cache'),
  /** Decision 753: the folder of Dozer' refusing `gh` stand-in, first on the PATH of every Copilot process. Made by `ensureCopilotGhStub`. */
  copilotBin: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'copilot-bin'),
  /** Slice 85: the pictures of an account's Copilot sessions, written by Dozer from the bytes Copilot sends. Not a config dir, not archived. */
  copilotPictures: (accountId: string, env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'pictures', accountId),
  /** Slice 19c: the empty working folder of `claude plugin` commands, so no project settings of the app's own cwd are read. Created 0700 by `accountPlugins`. */
  pluginCwd: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'plugin-cwd'),
  /** Slice 45 (decision 337): the one working folder of every plain chat. Made 0700 by `chatFolder`; chats are the sessions that run here. */
  chatCwd: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'chat-cwd'),
  /** Slice 19b (decision 113): the MCP servers added to an account, written by Dozer (0600), outside the config dir and never archived. */
  accountMcpFile: (accountId: string, env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'accounts', accountId, 'mcp-servers.json'),
  /** Decision 63: the folder of one profile's injected setup (built by slice 14b). */
  profileDir: (profileId: string, env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'profiles', profileId),
  /** Slice 122 (B2.3): the folder of the host socket, 0700. Never under `run/`, which is swept at start and quit. */
  remoteDir: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'remote'),
  /** Slice 122 (B2.3): the unix socket a host serves on, 0600. Never a TCP port. */
  remoteSocket: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'remote', 'host.sock'),
  /** Slice 122d (B3.1): the hosts this Mac can attach to (0600, written atomically). */
  remoteHostsFile: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'remote-hosts.json'),
  /** Slice 210 (B1): the operators, one JSON file (0600, written atomically), like `profilesFile`. */
  operatorsFile: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'operators.json'),
  /** Slice 210 (B2.5): the folder of the operator folders Dozer keeps itself. */
  operatorsDir: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'operators'),
  /** Slice 210 (B2.5): one operator's own folder, 0700. Dozer writes nothing into it in this slice. */
  operatorDir: (operatorId: string, env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'operators', operatorId),
  /** Slice 211 (B1.2): notes, log and inbox of an operator, always here, never in an existing folder (P11). */
  operatorMemoryDir: (operatorId: string, env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'operators', operatorId, 'memory'),
  archive: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'archive'),
  retros: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'retros'),
  logs: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'logs'),
  database: (env?: NodeJS.ProcessEnv) => join(dozerHome(env), 'dozer.db'),
  /** Decision 65: `~/.claude`, the read-only setup source (items, settings, plugins, MCP servers) and an archive root. Never a session or login target. */
  defaultClaudeDir: () => join(homedir(), '.claude')
}
