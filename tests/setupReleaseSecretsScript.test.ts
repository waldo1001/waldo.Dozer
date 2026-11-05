import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Decision 80 (no secret on a command line), with the documented exception for the two `security -P` calls. Reads the script
// text only: the script is never run by a test.
const script = readFileSync(resolve(__dirname, '../scripts/setup-release-secrets.sh'), 'utf8')
const lines = script.split('\n').filter((l) => !l.trim().startsWith('#'))

describe('scripts/setup-release-secrets.sh', () => {
  it('has no inline pass: password literal', () => {
    expect(lines.filter((l) => /\bpass:/.test(l))).toEqual([])
  })

  it('gives every openssl -passin / -passout an env: source', () => {
    const uses = lines.flatMap((l) => [...l.matchAll(/-pass(?:in|out)\s+(\S+)/g)].map((m) => m[1] as string))
    expect(uses.length).toBeGreaterThan(0)
    expect(uses.filter((u) => !/^["']?env:[A-Z_0-9]+["']?$/.test(u))).toEqual([])
  })

  it('never exports a password: each openssl call gets it as a per-command assignment (decision 97)', () => {
    for (const v of ['EXPORT_PASS', 'P12_PASS']) {
      expect(lines.filter((l) => new RegExp(`\\b(export|typeset\\s+-\\w*x\\w*|declare\\s+-\\w*x\\w*)\\s+${v}\\b`).test(l))).toEqual([])
      const readers = lines.filter((l) => l.includes(`env:${v}`))
      expect(readers.length).toBeGreaterThan(0)
      expect(readers.filter((l) => !new RegExp(`^\\s*${v}=`).test(l))).toEqual([])
    }
  })

  it('unsets an inherited EXPORT_PASS / P12_PASS before the first assignment and never turns on allexport', () => {
    const unset = lines.findIndex((l) => /^\s*unset\s+EXPORT_PASS\s+P12_PASS\b/.test(l))
    expect(unset).toBeGreaterThanOrEqual(0)
    const firstAssign = lines.findIndex((l) => /^\s*(EXPORT_PASS|P12_PASS)=/.test(l))
    expect(unset).toBeLessThan(firstAssign)
    expect(lines.filter((l) => /setopt\s+(allexport|ALL_EXPORT)\b|\bset\s+-\w*a\b/i.test(l))).toEqual([])
  })

  it('keeps the two security -P calls, each documented as the exception', () => {
    const idx = script.split('\n').map((l, i) => (/\bsecurity (export|import)\b.* -P /.test(l) ? i : -1)).filter((i) => i >= 0)
    expect(idx).toHaveLength(2)
    const all = script.split('\n')
    for (const i of idx) expect(all.slice(Math.max(0, i - 3), i).join('\n')).toMatch(/decision 80/i)
  })
})
