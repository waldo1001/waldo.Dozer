import { describe, expect, it } from 'vitest'
import { redact } from '../src/main/archive/index/redact'

// All tokens are synthetic and assembled at runtime.
const a = (n: number, c = 'A'): string => c.repeat(n)

describe('redact', () => {
  const cases: Array<[string, string, string]> = [
    ['Anthropic key', `key is sk-ant-api03-${a(30)} ok`, 'sk-a[redacted]'],
    ['GitHub ghp', `ghp_${a(36)}`, 'ghp_[redacted]'],
    ['GitHub gho', `token gho_${a(36)} end`, 'gho_[redacted]'],
    ['GitHub fine-grained', `github_pat_${a(30)}_${a(20)}`, 'gith[redacted]'],
    ['Slack', `xoxb-${a(12, '1')}-${a(12, '2')}-${a(20, 'z')}`, 'xoxb[redacted]'],
    ['AWS access key id', `AKIA${a(16, 'Q')}`, 'AKIA[redacted]'],
    ['Bearer', `curl -H "Authorization: Bearer ${a(30, 'b')}"`, 'Auth'],
    ['JWT', `eyJ${a(20, 'h')}.eyJ${a(30, 'p')}.${a(40, 's')}`, 'eyJh[redacted]'],
    ['private key block', `-----BEGIN RSA PRIVATE KEY-----\n${a(60)}\n${a(60)}\n-----END RSA PRIVATE KEY-----`, '[redacted]'],
    ['password in a query string', `https://x.example/cb?user=bob&password=${a(14, 'p')}&next=1`, 'password=pppp[redacted]'],
    ['pwd env line (short value is masked completely)', `PWD=hunter2\nOTHER=1`, 'PWD=[redacted]'],
    ['token env line', `GITHUB_TOKEN=${a(24, 't')}`, 'GITHUB_TOKEN=tttt[redacted]'],
    ['password in JSON', `{"password": "${a(16, 'q')}"}`, '"password": "qqqq[redacted]"'],
    ['Authorization header', `Authorization: Basic ${a(20, 'c')}`, 'Authorization: Basi[redacted]'],
    ['connection string', `postgres://admin:${a(12, 'x')}@db.internal:5432/app`, 'postgres://admin:[redacted]@db.internal:5432/app']
  ]

  it.each(cases)('masks %s', (_name, input, expectedFragment) => {
    const out = redact(input)
    expect(out).toContain(expectedFragment)
    expect(out).toContain('[redacted]')
  })

  it.each(cases)('leaves no long secret body behind for %s', (_name, input) => {
    expect(redact(input)).not.toMatch(/(.)\1{9,}/)
  })

  it('keeps the first four characters of a token for recognisability', () => {
    expect(redact(`sk-ant-api03-${a(30)}`)).toBe('sk-a[redacted]')
    expect(redact(`ghp_${a(36)}`)).toBe('ghp_[redacted]')
  })

  it('masks several secrets in one text and is idempotent', () => {
    const text = `a ghp_${a(36)} b AKIA${a(16, 'Z')} c`
    const once = redact(text)
    expect(once.match(/\[redacted\]/g)).toHaveLength(2)
    expect(redact(once)).toBe(once)
  })

  it('masks a private key block that was cut off by the size cap', () => {
    const out = redact(`before\n-----BEGIN PRIVATE KEY-----\n${a(200)}`)
    expect(out).toContain('[redacted]')
    expect(out).not.toContain(a(50))
    expect(out.startsWith('before')).toBe(true)
  })

  it('leaves ordinary prose, UUIDs, paths and short words alone', () => {
    const samples = [
      'The password policy says passwords expire; the token bucket refills every second.',
      '11111111-2222-4333-8444-555555555555',
      '/Users/someone/work/task-based-risk-assessment/src/index.ts',
      'Bearer authentication is supported. A bearer of news. Bearer token',
      'Set the secret in the vault, then use the api key from there.',
      'ask-anything and disk-usage and risk-register are kebab-case words',
      'see https://example.com/docs/page?id=42&lang=en and http://localhost:8080/path',
      'git commit -m "fix: pwd handling" and eyJ is a prefix'
    ]
    for (const s of samples) expect(redact(s)).toBe(s)
  })

  it('stays fast on long hostile input', () => {
    const hostile = 'a-'.repeat(200_000) + '='.repeat(50_000) + 'token'.repeat(20_000)
    const started = Date.now()
    redact(hostile)
    expect(Date.now() - started).toBeLessThan(2000)
  })
})
