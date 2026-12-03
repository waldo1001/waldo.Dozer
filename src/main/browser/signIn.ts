/** Slice 139 (B2): which pages ask for a sign-in, and the hint the model gets then. */

export const SIGN_IN_TEXT = 'Sign-in: this page asks for a sign-in. Ask the user to sign in in the Browser tab, then continue. Do not type a password.'

const SIGN_IN_HOSTS = new Set(['login.microsoftonline.com', 'login.live.com', 'login.windows.net', 'accounts.google.com'])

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
