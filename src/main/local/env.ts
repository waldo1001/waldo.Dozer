import type { LocalEndpoint } from '../../shared/contracts'

/**
 * Slice 186a (B4): the environment that points the `claude` runtime at a local model server. `buildSessionEnv` adds it only for a local
 * account; `assertScrubbed` lets exactly these names through, and only when told to.
 *
 * `ANTHROPIC_API_KEY` is never set: the token is `ANTHROPIC_AUTH_TOKEN` (a bearer header, which is what Ollama expects). The token travels
 * only in the child's environment, never as an argument (decision 80).
 */

/**
 * Probe A1 (docs/SDK-FACTS.md, "Context window on a custom endpoint"), `claude` 2.1.349: the CLI compacts once its context reaches
 *   T = min(W - 33000, pct / 100 * (W - 20000))   with W = max(CLAUDE_CODE_AUTO_COMPACT_WINDOW, 100000) and CLAUDE_AUTOCOMPACT_PCT_OVERRIDE = pct
 * (an integer 1 to 100; 0 and above 100 are ignored). The window alone compacts at 67000 for every value up to 100000, which is above a
 * 64K model's real limit, so both names are set (P-A1, waldo's decision). Measured to within 2000 tokens.
 * `null` would hide the context window field (B9.2, B10.2); it is not null.
 */
export const LOCAL_COMPACT_ENV: string | null = 'CLAUDE_CODE_AUTO_COMPACT_WINDOW'
export const LOCAL_COMPACT_PCT_ENV = 'CLAUDE_AUTOCOMPACT_PCT_OVERRIDE'

/** The CLI's floor for the window variable (tokens). */
const CLI_WINDOW_FLOOR = 100000
/** Compaction starts at or below this share of the user's context window. */
const COMPACT_SHARE = 0.85

/**
 * The two values that make the CLI start compacting at or below about 85 percent of `contextWindow`: the window at the CLI's floor or above,
 * and the percentage of (window - 20000) that lands at 85 percent. The percentage is floored (so the threshold stays under the target) and
 * kept within the CLI's accepted 1 to 100. Pure.
 */
export function compactSettings(contextWindow: number): { window: number; pct: number } {
  const window = Math.max(contextWindow, CLI_WINDOW_FLOOR)
  const pct = Math.floor((COMPACT_SHARE * 100 * contextWindow) / (window - 20000))
  return { window, pct: Math.min(100, Math.max(1, pct)) }
}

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
  ...(LOCAL_COMPACT_ENV ? [LOCAL_COMPACT_ENV, LOCAL_COMPACT_PCT_ENV] : [])
]

export function localEndpointEnv(local: LocalEndpoint): Record<string, string> {
  const env: Record<string, string> = { ANTHROPIC_BASE_URL: local.baseUrl, ANTHROPIC_AUTH_TOKEN: local.token }
  for (const name of MODEL_NAMES) env[name] = local.model
  env['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'] = '1'
  if (LOCAL_COMPACT_ENV) {
    const { window, pct } = compactSettings(local.contextWindow)
    env[LOCAL_COMPACT_ENV] = String(window)
    env[LOCAL_COMPACT_PCT_ENV] = String(pct)
  }
  return env
}
