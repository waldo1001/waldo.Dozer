import type { LocalEndpoint } from '../../shared/contracts'

/**
 * Slice 186a (B4): the environment that points the `claude` runtime at a local model server. `buildSessionEnv` adds it only for a local
 * account; `assertScrubbed` lets exactly these names through, and only when told to.
 *
 * `ANTHROPIC_API_KEY` is never set: the token is `ANTHROPIC_AUTH_TOKEN` (a bearer header, which is what Ollama expects). The token travels
 * only in the child's environment, never as an argument (decision 80).
 */

/**
 * The variable that makes `claude` compact at the context window the user named (probe A1, docs/SDK-FACTS.md, "Context window on a custom
 * endpoint"): `CLAUDE_CODE_AUTO_COMPACT_WINDOW` works from 100000 tokens up, and below that the CLI keeps its floor of about 100000.
 * `null` hides the context window field (B9.2, B10.2).
 */
export const LOCAL_COMPACT_ENV: string | null = 'CLAUDE_CODE_AUTO_COMPACT_WINDOW'

const MODEL_NAMES = [
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_FABLE_MODEL',
  'ANTHROPIC_SMALL_FAST_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL'
] as const

export const LOCAL_ENV_NAMES: readonly string[] = [
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_AUTH_TOKEN',
  ...MODEL_NAMES,
  'CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC',
  ...(LOCAL_COMPACT_ENV ? [LOCAL_COMPACT_ENV] : [])
]

export function localEndpointEnv(local: LocalEndpoint): Record<string, string> {
  const env: Record<string, string> = { ANTHROPIC_BASE_URL: local.baseUrl, ANTHROPIC_AUTH_TOKEN: local.token }
  for (const name of MODEL_NAMES) env[name] = local.model
  env['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'] = '1'
  if (LOCAL_COMPACT_ENV) env[LOCAL_COMPACT_ENV] = String(local.contextWindow)
  return env
}
