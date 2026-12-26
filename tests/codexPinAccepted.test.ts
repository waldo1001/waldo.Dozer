import { describe, expect, it } from 'vitest'
import { acceptedPinRefusal, approvedBeforePin } from '../scripts/lib/bumpMerge.mjs'
import type { PinFacts, Provider } from '../scripts/lib/bumpMerge.mjs'

// Slice 237 (decisions 2656, 2657): the one commit that may add the accepted Codex protocol diff to a bump PR, and whose approval counts.
const HEAD = 'a'.repeat(40)
const PARENT = 'd'.repeat(40)
const OTHER = 'e'.repeat(40)
const VERSION_FILE = 'docs/codex-protocol/VERSION'
const HASH_FILE = 'docs/codex-protocol/files.sha256'

type Input = PinFacts & { provider: Provider | null }
const facts = (over: Partial<Input> = {}): Input => ({
  provider: 'codex',
  headParents: [PARENT],
  headFiles: [VERSION_FILE, HASH_FILE],
  pinVersion: '0.180.0',
  binaryVersion: '0.180.0',
  approvedParent: true,
  ...over
})

describe('acceptedPinRefusal', () => {
  it('takes a one-parent head that changes only pin files, with equal versions and an approved parent', () => {
    expect(acceptedPinRefusal(facts())).toBeNull()
  })

  it('names every file outside docs/codex-protocol/', () => {
    expect(acceptedPinRefusal(facts({ headFiles: [VERSION_FILE, 'package.json'] }))).toBe('the pin commit also changes package.json')
    const outside = ['docs/codex-protocol-evil/x.ts', VERSION_FILE, 'package-lock.json']
    expect(acceptedPinRefusal(facts({ headFiles: outside }))).toBe('the pin commit also changes docs/codex-protocol-evil/x.ts, package-lock.json')
  })

  it('refuses a commit that changes no file', () => {
    expect(acceptedPinRefusal(facts({ headFiles: [] }))).toBe('the pin commit changes no file')
  })

  it('refuses a merge, and a commit without a parent', () => {
    expect(acceptedPinRefusal(facts({ headParents: [PARENT, OTHER] }))).toBe('the pin commit is not a commit with one parent')
    expect(acceptedPinRefusal(facts({ headParents: [] }))).toBe('the pin commit is not a commit with one parent')
  })

  it('refuses a parent that waldo did not approve', () => {
    expect(acceptedPinRefusal(facts({ approvedParent: false }))).toBe('waldo did not approve the commit before the pin')
  })

  it('names both versions when the pin is not the version of the binary, or one is missing', () => {
    expect(acceptedPinRefusal(facts({ pinVersion: '0.178.0' }))).toBe('docs/codex-protocol/VERSION is 0.178.0, PINNED_CODEX_VERSION is 0.180.0')
    expect(acceptedPinRefusal(facts({ pinVersion: null }))).toBe('docs/codex-protocol/VERSION is null, PINNED_CODEX_VERSION is 0.180.0')
    expect(acceptedPinRefusal(facts({ binaryVersion: null }))).toBe('docs/codex-protocol/VERSION is 0.180.0, PINNED_CODEX_VERSION is null')
    expect(acceptedPinRefusal(facts({ pinVersion: null, binaryVersion: null }))).toBe('docs/codex-protocol/VERSION is null, PINNED_CODEX_VERSION is null')
  })

  it('refuses the pin files on another provider, before anything else', () => {
    const reason = 'only a codex bump may change docs/codex-protocol/'
    for (const provider of ['claude', 'copilot', null] as const) expect(acceptedPinRefusal(facts({ provider }))).toBe(reason)
    expect(acceptedPinRefusal(facts({ provider: 'claude', headParents: [], approvedParent: false }))).toBe(reason)
  })
})

const review = (over: Partial<{ id: number; login: string; state: string; commit_id: string; submitted_at: string }> = {}) => ({
  id: 1,
  login: 'waldo1001',
  state: 'APPROVED',
  commit_id: PARENT,
  submitted_at: '2026-12-25T10:00:00Z',
  ...over
})
const dismissal = (over: Partial<{ review_id: number; state: string; dismissal_commit_id: string | null }> = {}) => ({
  review_id: 1,
  state: 'approved',
  dismissal_commit_id: HEAD as string | null,
  ...over
})
const approved = (reviews: ReturnType<typeof review>[], dismissals: ReturnType<typeof dismissal>[] = []): boolean =>
  approvedBeforePin({ reviews, dismissals, parent: PARENT, head: HEAD })

describe('approvedBeforePin', () => {
  it("takes waldo's approval of the parent, not one of the head and not another's", () => {
    expect(approved([review()])).toBe(true)
    expect(approved([review({ commit_id: HEAD })])).toBe(false)
    expect(approved([review({ login: 'someone-else' })])).toBe(false)
    expect(approved([])).toBe(false)
  })

  it('takes a dismissed approval only when the head commit itself dismissed it', () => {
    const dismissed = [review({ state: 'DISMISSED' })]
    expect(approved(dismissed, [dismissal()])).toBe(true)
    expect(approved(dismissed, [dismissal({ dismissal_commit_id: OTHER })])).toBe(false)
    expect(approved(dismissed, [dismissal({ dismissal_commit_id: null })])).toBe(false)
    expect(approved(dismissed)).toBe(false)
    expect(approved(dismissed, [dismissal({ review_id: 2 })])).toBe(false)
    // A dismissed request for changes never becomes an approval.
    expect(approved(dismissed, [dismissal({ state: 'changes_requested' })])).toBe(false)
  })

  it('looks at the newest review that is not a comment', () => {
    const later = (state: string) => review({ id: 2, state, submitted_at: '2026-12-25T11:00:00Z' })
    expect(approved([review(), later('CHANGES_REQUESTED')])).toBe(false)
    expect(approved([later('CHANGES_REQUESTED'), review({ state: 'DISMISSED' })], [dismissal()])).toBe(false)
    expect(approved([review(), later('COMMENTED')])).toBe(true)
    expect(approved([review(), later('DISMISSED')])).toBe(false)
  })
})
