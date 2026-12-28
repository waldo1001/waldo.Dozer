export const MARKER: string
export const OLD_MARKER: string
export function isWatchComment(body: string | null | undefined): boolean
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
export const STUB_CAP: number

export type ItemKind = 'pr' | 'issue' | 'stub' | 'flake'
export type NeedKind = 'approve' | 'merge' | 'question' | 'post' | 'spec'
export interface Need { kind: NeedKind; text: string; since: string }
export interface ConflictQuestion { text: string; since: string; skipped?: true }
export interface LedgerEntry {
  verdict?: string
  seenUpdatedAt?: string
  fixPr?: number
  slice?: string
  loop?: string
  note?: string
  needs?: Need
  conflict?: ConflictQuestion
  reruns?: string[]
  judgedHead?: string
  fix?: FixState
  fixFor?: string
  mainMerge?: { from: string; to: string; main?: string }
}
export interface WatchState { version: 1; watermark: string | null; items: Record<string, LedgerEntry>; stubRuns: Record<string, number>; fixRuns: Record<string, number>; mergeRuns?: Record<string, number>; list: string[] }
export interface GhRow {
  number: number
  title: string
  url: string
  author: { login: string } | null
  updatedAt: string
  isDraft?: boolean
  labels?: { name: string }[]
}
export interface WatchItem {
  kind: 'pr' | 'issue'
  name: string
  number: number
  title: string
  url: string
  author: string
  updatedAt: string
  reason: 'new' | 'updated' | 'retry' | 'checks finished' | 'fix again'
  lastVerdict: string | null
  bump: boolean
}

export function itemName(kind: ItemKind, number: number): string
export function parseItemName(name: string): { kind: ItemKind; number?: number }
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
}): { items: WatchItem[]; skipped: { name: string; why: string }[] }
export function followUps(state: WatchState): { name: string; fixPr: number | null; slice: string | null; verdict: string | null }[]
export function containedEnv(input: { pathDirs: string[]; scratch: string; cache: string; lang?: string }): Record<string, string>
export function sandboxProfile(input: {
  worktree: string
  gitDir: string
  scratch: string
  cache: string
  home: string
  readDirs?: string[]
  network: boolean
  gitWrite?: boolean
}): string

export interface FailedTest { file: string; name: string }
export interface MainFailure extends FailedTest { key: string; runIds: number[] }
export function flakeKey(file: string, name: string): string
export function parseFailedTests(log: string): FailedTest[]
export function mainOwnsFailure(failure: FailedTest, mainFailures: { failures: FailedTest[] }, diffFiles: string[]): boolean
export function stubSlug(title: string): string
export function parseStub(text: string): { title: string }
export function forgetSeen(state: WatchState, name: string): WatchState
export function countStub(state: WatchState, doneAt: string): WatchState
export function stubsLeft(state: WatchState, doneAt: string): number
/** Slice 208a (decision 2321): true gives rebase, false gives squash, anything else null. */
export function mergeMethod(rebaseable: unknown): 'rebase' | 'squash' | null

// Slice 208b (decisions 2320-2330)
export const CONFLICT_RUN_CAP: 5
export const CONFLICT_RULE_FILES: readonly ['DECISIONS.md', 'docs/slices/STATUS.md', 'docs/slices/README.md', 'package-lock.json']
export const BRANCH_RE: RegExp
export interface PrListRow {
  number: number
  author: { login: string } | null
  baseRefName: string
  isDraft: boolean
  isCrossRepository: boolean
  headRefName: string
  headRefOid: string
  mergeStateStatus: string
}
export function resolveTableConflict(path: 'DECISIONS.md' | 'docs/slices/STATUS.md' | 'docs/slices/README.md', text: string): string
export function conflictCandidates(rows: PrListRow[], state: WatchState, trusted: (login: string) => boolean, mainSha: string): { candidates: number[]; skipped: { pr: number; why: string }[] }
/** Why this npm may not rebuild package-lock.json, or null. `version` is what `npm --version` printed. */
export function lockNpmRefusal(version: string): string | null
export function carryOver(entry: LedgerEntry, from: string, to: string, filesOk: boolean, main: string): LedgerEntry
export function countMergeRun(state: WatchState, doneAt: string): WatchState
export function mergeRunsLeft(state: WatchState, doneAt: string): number

export interface GhCheck { __typename?: string; workflowName?: string; name?: string; context?: string; status?: string; conclusion?: string; state?: string }
export interface RecheckRow extends GhRow { kind: 'pr' | 'issue'; state: string; statusCheckRollup?: GhCheck[] }
export function finishedRuns(rows: { databaseId: number; conclusion: string }[], limit: number): { databaseId: number; conclusion: string }[]
export function recheckNames(state: WatchState, items: WatchItem[]): string[]
export function checksReady(verdict: 'WAIT x64' | 'WAIT CI', rollup: GhCheck[]): boolean
export function selectRechecks(input: { rows: RecheckRow[]; state: WatchState; self: string }): { items: WatchItem[]; skipped: { name: string; why: string }[] }
export function markStuck(state: WatchState, name: string, seen: string): WatchState

// Slice 202a
export const BUMP_FILES: string[]
export const RERUNS_KEPT: number
export function isTrusted(permission: string): boolean
export function releaseRefusal(pr: { state: string; author: string; isCrossRepository: boolean; headRefName: string; files: string[] }): string | null
export function rerunRefusal(input: { conclusion: string; failed: FailedTest[]; files: string[]; reruns: string[]; key: string }): string | null
export function ciMacFailed(rollup: GhCheck[]): boolean
export function ciMacSucceeded(rollup: GhCheck[]): boolean
export function autoMergeReady(
  pr: {
    author: string
    baseRefName: string
    isDraft: boolean
    isCrossRepository: boolean
    reviewDecision: string
    autoMergeRequest: unknown
    headRefOid: string
    statusCheckRollup: GhCheck[]
  },
  reviews: { login: string; state: string; commit_id: string; submitted_at: string }[],
  self: string,
  trusted: boolean
): boolean
export function setNeed(state: WatchState, name: string, need: { kind: NeedKind; text: string } | null, now: string): WatchState
export function setConflict(state: WatchState, name: string, text: string, now: string): { state: WatchState; news: boolean }
export function clearConflict(state: WatchState, name: string): WatchState
export function skipItem(state: WatchState, name: string, now: string): WatchState
export function needsList(rows: { name: string; need: Need; conflict?: string; unread?: boolean }[], now: string): { text: string; list: string[] }
export function parseJsonArrays(text: string): unknown[]

// Slice 202b
export const FIX_ATTEMPTS: 3
export const FIX_RUN_CAP: 2
export interface FixState { attempts: number; startHead: string; pushedHead?: string; blockedHead?: string }
export interface DiffEntry { path: string; oldMode: string; newMode: string; added: number | null; deleted: number | null }
export function nextAttempt(fix: FixState | undefined, head: string): FixState | null
export function countFixRun(state: WatchState, doneAt: string): WatchState
export function fixRunsLeft(state: WatchState, doneAt: string): number
export function patchRefusal(entries: DiffEntry[]): string | null
export function parseDiffEntries(raw: string, numstat: string): DiffEntry[]
export function parseFixNote(text: string): { title: string; problem: string; change: string; test: string }
export function approveRefusal(pr: { state: string; baseRefName: string; isCrossRepository: boolean; headRefOid: string }, entry: { verdict?: string; judgedHead?: string }): string | null
export function approvedOnHead(reviews: { login: string; state: string; commit_id: string; submitted_at: string }[], self: string, head: string): boolean
export function fixPrRefusal(
  pr: { state: string; author: string; isCrossRepository: boolean; headRefName: string; baseRefName: string },
  entry: LedgerEntry,
  who: { trusted: boolean; approved: boolean }
): { code: 9 | 13; reason: string } | null
export function fixIssueRefusal(issue: { state: string; author: string; labels: string[] }, entry: LedgerEntry, trusted: boolean): { code: 9 | 13; reason: string } | null
export function orderItems<T extends { reason: string; updatedAt: string }>(items: T[]): T[]
