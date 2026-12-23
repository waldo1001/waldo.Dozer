import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Slice 223 (decision 2611): only the signing jobs of release.yml run in the protected environment `release`, which holds the
// signing and notary secrets. Read from the workflow text (the `yaml` package is not a dependency).
const release = readFileSync(resolve(__dirname, '..', '.github/workflows/release.yml'), 'utf8').replace(/\r\n/g, '\n')

// The jobs of the workflow, cut at the two-space job keys under `jobs:`; comment lines are dropped.
const jobs = new Map<string, string[]>()
let current: string[] | undefined
for (const line of release.slice(release.indexOf('\njobs:\n') + '\njobs:\n'.length).split('\n')) {
  const key = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(line)
  if (key) {
    current = []
    jobs.set(key[1] as string, current)
  } else if (!line.trim().startsWith('#')) current?.push(line)
}
const environmentLines = (job: string): string[] => (jobs.get(job) ?? []).filter((l) => /^ {4}environment:/.test(l))
const inRelease = (job: string): boolean => environmentLines(job).includes('    environment: release')

describe('release.yml environment (slice 223)', () => {
  it('publish and sign-intel run in the environment release', () => {
    expect(jobs.get('publish')).toContain('    environment: release')
    expect(jobs.get('sign-intel')).toContain('    environment: release')
  })

  it('intel and windows have no environment', () => {
    for (const job of ['intel', 'windows']) {
      expect(jobs.has(job), `job ${job}`).toBe(true)
      expect(jobs.get(job)?.filter((l) => l.trim().startsWith('environment:'))).toEqual([])
    }
  })

  it('every signing and notary secret is read in a job with environment release', () => {
    const bare: string[] = []
    let references = 0
    for (const [job, lines] of jobs) {
      for (const [, secret] of lines.join('\n').matchAll(/secrets\.((?:MACOS|NOTARY)_[A-Z0-9_]+)/g)) {
        references++
        if (!inRelease(job)) bare.push(`secrets.${secret} in job ${job} without environment release`)
      }
    }
    expect(references).toBeGreaterThan(0)
    expect(bare).toEqual([])
  })
})
