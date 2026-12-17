import type { Options } from '@anthropic-ai/claude-agent-sdk'

/**
 * Decision 80: a model of what the Agent SDK (pinned to 0.3.346; re-read in slice 183a, 2026-12-16, mapping unchanged since 0.3.318 but for the default of mcpServersDelivery) puts on the command line of the `claude` child, so a test
 * can prove that no secret of a session's options becomes argv. Mirrors `ProcessTransport.initialize()` in
 * `node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs` (docs/SDK-FACTS.md, "Command line versus control channel").
 * A new SDK version must be re-read against this model; `tests/argvSecrets.test.ts` fails on a version change.
 */

/** `ab(flag, value)` of the SDK (`Uy` in 0.3.318): a value that starts with "-" is glued to the flag, otherwise it is a separate argument. */
function flagWithValue(flag: string, value: string): string[] {
  return value.length > 1 && value.startsWith('-') ? [`${flag}=${value}`] : [flag, value]
}

/** `tt(flag, value)` (`qe` in 0.3.318): always glued. */
const glued = (flag: string, value: string | number): string => `${flag}=${value}`

/**
 * Slice 183b (decisions 2062, 2063): the delivery options every Options builder passes explicitly. `settingsDelivery: 'argv'` is today's
 * behaviour without the SDK's deprecation warning; `mcpServersDelivery: 'initialize'` is the SDK's default since 0.3.333 (external MCP
 * servers travel in the initialize request, not on the command line).
 */
export const SDK_DELIVERY = { settingsDelivery: 'argv', mcpServersDelivery: 'initialize' } as const

/** Options that reach the child as arguments (some only in part). */
const ARGV_KEYS = new Set<string>([
  'settings',
  'managedSettings',
  'mcpServers',
  'strictMcpConfig',
  'plugins',
  'pluginDelivery',
  'extraArgs',
  'settingSources',
  'additionalDirectories',
  'allowedTools',
  'disallowedTools',
  'tools',
  'model',
  'fallbackModel',
  'permissionMode',
  'resume',
  'forkSession',
  'sessionId',
  'persistSession',
  'maxTurns',
  'includePartialMessages',
  'canUseTool'
])

/** Options that never become arguments: the process itself, its environment, or the control channel. */
const NON_ARGV_KEYS = new Set<string>([
  'cwd',
  'env',
  'pathToClaudeCodeExecutable',
  'abortController',
  'stderr',
  'agents',
  'systemPrompt',
  'hooks',
  'forwardSubagentText', // slice 34: sent in the initialize request (`initConfig`), never as an argument
  'promptSuggestions', // slice 150: sent in the initialize request (initConfig), never as an argument
  'askWhenAutoModeCannotCheck', // slice 188: sent in the initialize request (initConfig), never as an argument
  'spawnClaudeCodeProcess',
  'settingsDelivery', // slice 183b: chooses where inline settings travel; never an argument itself
  'mcpServersDelivery' // slice 183b: chooses where external MCP servers travel; never an argument itself
])

/**
 * The arguments the SDK would add for `options` (only the ones that depend on the options; the fixed ones such as
 * `--output-format stream-json` are left out). Throws for an option nobody has classified yet: a new option must be
 * checked against the SDK before it is passed (it could carry a secret).
 */
export function argvExposure(options: Partial<Options>): string[] {
  for (const key of Object.keys(options)) {
    if (!ARGV_KEYS.has(key) && !NON_ARGV_KEYS.has(key)) throw new Error(`Option "${key}" has not been classified as argv or not argv (src/main/setups/argv.ts)`)
  }
  const out: string[] = []
  if (options.maxTurns) out.push(glued('--max-turns', options.maxTurns))
  if (options.model) out.push(glued('--model', options.model))
  if (options.canUseTool) out.push('--permission-prompt-tool=stdio')
  if (options.resume) out.push(glued('--resume', options.resume))
  if (options.forkSession) out.push('--fork-session') // slice 22: a flag with no value
  if (options.allowedTools && options.allowedTools.length > 0) out.push(glued('--allowedTools', options.allowedTools.join(',')))
  if (options.disallowedTools && options.disallowedTools.length > 0) out.push(glued('--disallowedTools', options.disallowedTools.join(',')))
  if (options.tools !== undefined) out.push(Array.isArray(options.tools) ? glued('--tools', options.tools.join(',')) : '--tools=default')
  // Servers of type "sdk" are served in process; every other one is serialized into --mcp-config, but only with mcpServersDelivery 'argv'
  // (the SDK's default since 0.3.333 is 'initialize': they go in the initialize request, `mcpServersViaInitialize`).
  const external = Object.fromEntries(Object.entries(options.mcpServers ?? {}).filter(([, config]) => (config as { type?: string }).type !== 'sdk'))
  if (options.mcpServersDelivery === 'argv' && Object.keys(external).length > 0) out.push(...flagWithValue('--mcp-config', JSON.stringify({ mcpServers: external })))
  if (options.settingSources !== undefined) out.push(glued('--setting-sources', options.settingSources.join(',')))
  if (options.strictMcpConfig) out.push('--strict-mcp-config')
  if (options.permissionMode) out.push(glued('--permission-mode', options.permissionMode))
  if (options.fallbackModel) out.push(glued('--fallback-model', options.fallbackModel))
  if (options.includePartialMessages) out.push('--include-partial-messages')
  for (const dir of options.additionalDirectories ?? []) out.push(glued('--add-dir', dir))
  if (options.pluginDelivery === 'initialize' && (options.plugins?.length ?? 0) > 0) out.push('--await-initialize')
  else for (const plugin of options.plugins ?? []) out.push(glued(plugin.skipMcpDiscovery ? '--plugin-dir-no-mcp' : '--plugin-dir', plugin.path))
  if (options.sessionId) out.push(glued('--session-id', options.sessionId))
  if (options.persistSession === false) out.push('--no-session-persistence')
  if (options.managedSettings) out.push(...flagWithValue('--managed-settings', JSON.stringify(options.managedSettings)))
  // `settings` is merged into the extra arguments last: an object becomes inline JSON, a string is passed as it is (a path or JSON).
  const extra: Record<string, string | null> = { ...(options.extraArgs ?? {}) }
  if (options.settings !== undefined) extra['settings'] = typeof options.settings === 'object' ? JSON.stringify(options.settings) : options.settings
  for (const [name, value] of Object.entries(extra)) {
    if (value === null) out.push(`--${name}`)
    else out.push(...flagWithValue(`--${name}`, value))
  }
  return out
}

/** The values of `secrets` that appear in the arguments the SDK would build for `options`. Empty means safe. */
export function secretsInArgv(options: Partial<Options>, secrets: readonly string[]): string[] {
  const joined = argvExposure(options).join('\u0000')
  return secrets.filter((secret) => secret.length > 0 && joined.includes(secret))
}
