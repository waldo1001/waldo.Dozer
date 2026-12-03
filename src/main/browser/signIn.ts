/** Slice 139 (B2): which pages ask for a sign-in, and the hint the model gets then. */

export const SIGN_IN_TEXT = 'Sign-in: this page asks for a sign-in. Ask the user to sign in in the Browser tab, then continue. Do not type a password.'

const SIGN_IN_HOSTS = new Set(['login.microsoftonline.com', 'login.live.com', 'login.windows.net', 'login.microsoft.com', 'accounts.google.com'])

/** True for the sign-in pages of Microsoft and Google and the login path of GitHub; false for anything else and for what is not an address. */
export function signInHost(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  if (SIGN_IN_HOSTS.has(parsed.hostname)) return true
  return parsed.hostname === 'github.com' && parsed.pathname.startsWith('/login')
}

/** Slice 146 (B3): what the model is told on Entra's passkey page. */
export const PASSKEY_TEXT = 'Passkey: this page waits for a passkey, and this browser cannot use passkeys for this site. Ask the user to choose another sign-in method in the Browser tab.'

/** Slice 146 (B2): Entra's passkey page (a URL rule only, no script runs in the page). */
export function passkeyPage(url: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return false
  }
  return parsed.hostname === 'login.microsoft.com' && parsed.pathname.includes('/bridge/fido')
}
