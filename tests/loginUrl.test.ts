import { describe, expect, it } from 'vitest'
import { extractSignInUrl } from '../src/shared/loginUrl'

describe('extractSignInUrl', () => {
  it('finds the URL in the real CLI output (2.1.318, stdout not a TTY)', () => {
    const output = "Opening browser to sign in…\nIf the browser didn't open, visit: https://claude.ai/oauth/authorize?code=true&client_id=abc&state=xyz%20q\nPaste code here if prompted > "
    expect(extractSignInUrl(output)).toBe('https://claude.ai/oauth/authorize?code=true&client_id=abc&state=xyz%20q')
  })

  it('takes the first https URL when there are several', () => {
    expect(extractSignInUrl('see https://one.example/a then https://two.example/b\n')).toBe('https://one.example/a')
  })

  it('returns null when there is none, and ignores http and other schemes', () => {
    expect(extractSignInUrl('')).toBeNull()
    expect(extractSignInUrl('Opening browser to sign in…\n')).toBeNull()
    expect(extractSignInUrl('visit http://insecure.example/x or file:///etc/passwd')).toBeNull()
  })

  it('stops at whitespace, quotes, angle brackets and control characters', () => {
    expect(extractSignInUrl('visit: "https://a.example/p?x=1" ok')).toBe('https://a.example/p?x=1')
    expect(extractSignInUrl('<https://a.example/p> next')).toBe('https://a.example/p')
    expect(extractSignInUrl('https://a.example/p\r\nnext')).toBe('https://a.example/p')
  })

  it('unwraps a terminal hyperlink escape (OSC 8) and strips colour codes', () => {
    const osc = '\u001b]8;;https://claude.ai/oauth/authorize?x=1\u0007https://claude.ai/oauth/authorize?x=1\u001b]8;;\u0007'
    expect(extractSignInUrl(`visit: ${osc}\n`)).toBe('https://claude.ai/oauth/authorize?x=1')
    expect(extractSignInUrl('\u001b[36mhttps://a.example/z\u001b[0m')).toBe('https://a.example/z')
  })

  it('finds a URL that arrives in pieces once the pieces are joined', () => {
    const chunks = ['visit: https://claude.ai/oau', 'th/authorize?x=1\nPaste code']
    expect(extractSignInUrl(chunks.join(''))).toBe('https://claude.ai/oauth/authorize?x=1')
  })
})
