/** Decision 14: secrets are flagged before copying. Heuristic by design; the UI only warns. */
const SECRET_KEY = /token|secret|key|password|authorization|cookie/i
const SECRET_VALUE = /^(sk-|ghp_|xox[bap]-|Bearer )/

export function looksSecret(key: string, value: unknown): boolean {
  if (SECRET_KEY.test(key)) return true
  return typeof value === 'string' && SECRET_VALUE.test(value)
}

function entries(value: unknown): [string, unknown][] {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.entries(value) : []
}

/** Scans `env` and `headers` by key and value, and `args` by value, of one server config. */
export function serverHasSecrets(config: unknown): boolean {
  if (typeof config !== 'object' || config === null) return false
  const server = config as Record<string, unknown>
  for (const field of ['env', 'headers']) {
    if (entries(server[field]).some(([key, value]) => looksSecret(key, value))) return true
  }
  const args = server['args']
  return Array.isArray(args) && args.some((arg) => typeof arg === 'string' && SECRET_VALUE.test(arg))
}
