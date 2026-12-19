import { describe, expect, it } from 'vitest'
import { BUILT_IN_PATTERNS, findInText, loadTerms, mask } from '../scripts/lib/publicCheck.mjs'

// Slice 196: the pure functions of scripts/public-check.mjs. Token-like strings are built at run time so this file holds none.
describe('mask and loadTerms', () => {
  it('shows the first 3 characters and three stars', () => {
    expect(mask('iFacto')).toBe('iFa***')
    expect(mask('ab')).toBe('ab***')
  })

  it('keeps trimmed lines, skipping empty lines and comments', () => {
    expect(loadTerms('# c\n\n Acme \nBeta\n')).toEqual(['Acme', 'Beta'])
  })
})

describe('findInText with the built-in patterns', () => {
  const find = (text: string, terms: string[] = []) => findInText(text, BUILT_IN_PATTERNS, terms)

  it('finds an Anthropic key, masked, on line 1', () => {
    const r = find('x sk-ant-' + 'a'.repeat(30))
    expect(r).toEqual([{ key: 'anthropic-key', masked: 'sk-***', line: 1 }])
  })

  it('does not report an Anthropic key as an OpenAI key too', () => {
    const keys = find('sk-ant-' + 'a'.repeat(40)).map((f) => f.key)
    expect(keys).toEqual(['anthropic-key'])
  })

  it('finds an OpenAI key', () => {
    expect(find('k=sk-' + 'b'.repeat(40)).map((f) => f.key)).toEqual(['openai-key'])
  })

  it('finds a GitHub token and ignores the example in prose', () => {
    expect(find('ghp_' + 'A'.repeat(36)).map((f) => f.key)).toEqual(['github-token'])
    expect(find('ghp_[redacted]')).toEqual([])
  })

  it('finds an AWS key, a private key header and a bearer token', () => {
    expect(find('AKIA' + 'A1'.repeat(8)).map((f) => f.key)).toEqual(['aws-key'])
    expect(find('-----BEGIN ' + 'RSA PRIVATE KEY-----').map((f) => f.key)).toEqual(['private-key'])
    expect(find('Authorization: Bearer ' + 'abc.def_'.repeat(4)).map((f) => f.key)).toEqual(['bearer'])
  })

  it('reports an address except the allowed ones', () => {
    const r = find('a@users.noreply.github.com noreply@anthropic.com me@private.example')
    expect(r).toEqual([{ key: 'email', masked: 'me@***', line: 1 }])
  })

  it('skips the example domains', () => {
    expect(find('a@example.com b@example.org c@example.net')).toEqual([])
  })

  it('reports home paths of people but not the runner', () => {
    const r = find('/Users/runner/work /Users/alice/x C:\\Users\\bob\\y')
    expect(r.map((f) => f.key)).toEqual(['home-path', 'home-path'])
    expect(r.map((f) => f.masked)).toEqual(['/Us***', 'C:\\***'])
  })

  it('reports a private IP address only', () => {
    const r = find('ip 192.168.1.20 and 8.8.8.8')
    expect(r.map((f) => f.key)).toEqual(['private-ip'])
  })

  it('finds a pattern twice when it occurs on two lines, with the line numbers', () => {
    const r = find('ok\n/Users/alice/a\nmid\n/Users/alice/b')
    expect(r.map((f) => f.line)).toEqual([2, 4])
  })

  it('does not carry state between calls (global regexes)', () => {
    const t = 'x sk-ant-' + 'a'.repeat(30)
    expect(find(t)).toHaveLength(1)
    expect(find(t)).toHaveLength(1)
  })
})

describe('findInText with terms', () => {
  it('matches a term case-insensitively, as term #N, on its line', () => {
    expect(findInText('line1\nACME corp', [], ['acme'])).toEqual([{ key: 'term #1', masked: 'ACM***', line: 2 }])
  })

  it('numbers terms by position', () => {
    expect(findInText('beta', [], ['alpha', 'beta']).map((f) => f.key)).toEqual(['term #2'])
  })

  it('treats a term as a literal', () => {
    expect(findInText('a.b', [], ['a.b'])).toHaveLength(1)
    expect(findInText('axb', [], ['a.b'])).toHaveLength(0)
  })
})
