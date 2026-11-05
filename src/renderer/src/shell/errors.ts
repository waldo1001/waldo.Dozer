/** IPC rejects with "Error invoking remote method 'x:y': ProfileError: message"; the user should only see the message. */
export function friendlyError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  if (!raw) return 'Something went wrong.'
  return raw.replace(/^Error invoking remote method '[^']*':\s*/, '').replace(/^[A-Za-z]*Error:\s*/, '')
}
