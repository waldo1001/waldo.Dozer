export const MARKER: string
export const BUMP_BOT: string
export const FIRST_LOOKBACK_DAYS: number
export const SCAN_LIMIT: number
export const DONE_FUTURE_SLACK_MS: number
export const MACH_ALLOWED: string[]
export const MACH_ALLOWED_INSTALL: string[]
export const SCAN_OVERLAP_MS: number
export const HELPER_PATH: string
export const HELPER_STUB: string
export const FOLLOW_UP_END: string[]

export type ItemKind = 'pr' | 'issue' | 'stub' | 'base'
export interface LedgerEntry { verdict?: string; seenUpdatedAt?: string; fixPr?: number; slice?: string; loop?: string; note?: string }
export interface WatchState { version: 1; watermark: string | null; items: Record<string, LedgerEntry> }
export interface GhRow {
  number: number
  title: string
  url: string
  author: { login: string } | null
  updatedAt: string
  isDraft?: boolean
}
export interface WatchItem {
  kind: 'pr' | 'issue'
  name: string
  number: number
  title: string
  url: string
  author: string
  updatedAt: string
  reason: 'new' | 'updated'
  lastVerdict: string | null
  bump: boolean
  mayRunCode: boolean
}

export function itemName(kind: ItemKind, number: number): string
export function parseItemName(name: string): { kind: ItemKind; number: number }
export function isWorktreeCopy(root: string): boolean
export function emptyState(): WatchState
export function parseState(text: string): WatchState
export function scanSince(state: WatchState, now: Date): string
export function scanDoneAt(startedAt: string, lists: { updatedAt: string }[][], limit?: number): { doneAt: string; truncated: boolean }
export function doneAtAllowed(at: string, now: Date): boolean
export function applyLedger(state: WatchState, name: string, patch: LedgerEntry): WatchState
export function selectItems(input: {
  issues: GhRow[]
  prs: GhRow[]
  state: WatchState
  self: string
  trusted: string[]
}): { items: WatchItem[]; skipped: { name: string; why: string }[] }
export function followUps(state: WatchState): { name: string; fixPr: number | null; slice: string | null; verdict: string | null }[]
export function isTestPath(path: string): boolean
export function baseSourcePlan(nameStatusZ: string): { restore: string[]; remove: string[] }
export function containedEnv(input: { pathDirs: string[]; scratch: string; cache: string; lang?: string }): Record<string, string>
export function sandboxProfile(input: {
  worktree: string
  gitDir: string
  scratch: string
  cache: string
  home: string
  readDirs?: string[]
  network: boolean
}): string
