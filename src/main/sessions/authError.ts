/**
 * Decision 18 / docs/SDK-FACTS.md ("Observed in slice 06"): a turn that cannot authenticate does not throw. It streams an
 * assistant message with the error text and then an error result. These helpers recognize that from the text of a result
 * or the `error` code the SDK puts on an assistant message.
 */
const AUTH_FAILURE_PATTERNS: readonly RegExp[] = [
  /failed to authenticate/i,
  /authentication[_ ]error/i,
  /invalid authentication credentials/i,
  /oauth (session|token)\b[^.\n]*\bexpired/i,
  /could not be refreshed/i,
  /please run \/login/i
]

export function isAuthFailureText(text: string): boolean {
  return AUTH_FAILURE_PATTERNS.some((pattern) => pattern.test(text))
}

/** `SDKAssistantMessageError` values that mean the login is no longer valid. */
export function isAuthErrorCode(code: unknown): boolean {
  return code === 'authentication_failed'
}
