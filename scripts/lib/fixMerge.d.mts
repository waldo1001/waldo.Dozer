import type { Run, Status } from './bumpMerge.mjs'
import type { DiffEntry } from './githubWatch.mjs'

export type Mode = 'off' | 'dry' | 'trusted' | 'all'
export const HIGHEST_MODE: Mode
export const REVIEW_CONTEXT: 'dozer/fix-review'
export const NEO_LINE: string
export const APP_LOGIN: 'app/dozer-for-waldo-dozer'
export const FIX_JOBS: [string, string][]
export const FREE_SRC: readonly string[]
export const WALDO_SRC: readonly string[]

export interface Brake {
  on: number
  label: boolean
  /** Who took the label off last, null when nobody did. */
  offBy: string | null
}

export interface FixFacts {
  now: string
  variable: string
  pr: {
    number: number
    state: string
    isDraft: boolean
    readyBy: string | null
    isCrossRepository: boolean
    author: string
    title: string
    body: string
    headRefName: string
    baseRefName: string
    headRefOid: string
    mergeable: string
    autoMergeRequest: unknown
    headPulls: number[]
    baseChanged: boolean
    closes: { repository: string; number: number }[]
  }
  /** owner/name */
  repository: string
  /** The whole activity list of the branch, every kind of entry, newest first. */
  pushes: { actor: string; after: string }[]
  /** null: no number in the branch, or no such issue. */
  issue: { number: number; isPull: boolean; state: string; labels: string[]; body: string; author: string; permission: string } | null
  /** The PR, and the issue when there is one. */
  brakes: Brake[]
  reviews: { id: number; login: string; permission: string; state: string }[]
  entries: DiffEntry[]
  tree: string[]
  /** Each existing *.test.ts that the PR changes. */
  oldTests: string[]
  /** By path: those tests and every code file under tests/ they reach by import, as at the merge base. */
  testTexts: Record<string, string>
  runs: (Run & { created_at: string })[]
  statuses: (Status & { created_at: string })[]
  main: { ci: { conclusion: string; url: string }; releases: { status: string; url: string }[]; version: string; tag: string | null }
  /** Merge times of the fix PRs that the Dozer App merged in the last 24 hours. */
  landed: string[]
}

export function issueOfBranch(headRefName: string): number | null
export function modeOf(variable: string, highest?: Mode): Mode
export function pathRefusals(entries: DiffEntry[], tree: string[]): string[]
export function waldoPaths(paths: string[]): string[]
export function importsOf(path: string, text: string, tree: string[]): string[]
export function isFreeTest(path: string, texts: Record<string, string>, tree: string[]): boolean
export function fixVerdict(facts: FixFacts, highest?: Mode): { ok: boolean; sha: string; issue: number | null; mode: Mode; reasons: string[] }
export function markArgs(input: { sha: string; verdict: 'LAND' | 'FIX' | 'BLOCK'; reason?: string }): string[]
export function fixComment(sha: string, reasons: string[], failed?: boolean): string
export function fixReported(bodies: string[], sha: string, failed?: boolean): boolean
