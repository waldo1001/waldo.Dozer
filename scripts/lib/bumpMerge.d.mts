export type Provider = 'claude' | 'codex' | 'copilot'
export interface PrFacts {
  number: number
  headPulls: number[]
  baseChanged: boolean
  state: string
  isCrossRepository: boolean
  author: string
  headRefName: string
  baseRefName: string
  headRefOid: string
  files: string[]
  argvDiff: string | null
  title: string
  contents: Record<string, { base: string; head: string }>
  autoMergeRequest?: unknown
  pin?: PinFacts | null
}
export interface PinFacts {
  headParents: string[]
  headFiles: string[]
  pinVersion: string | null
  binaryVersion: string | null
  approved: boolean
  /** What the pin folder of the head holds beside the pin, from git's own list (`foreignPinEntries`). */
  foreign: string[]
}
export interface Job {
  name: string
  status: string
  conclusion: string | null
}
export interface Run {
  id: number
  path: string
  event: string
  pull_requests: { number: number; base: string }[]
  head_branch: string
  head_sha: string
  status: string
  conclusion: string | null
  jobs: Job[]
}
export interface Status {
  id: number
  context: string
  state: string
  creator: string
}
export const STATUS_CREATOR: string
export const REQUIRED_JOBS: Record<Provider, [string, string][]>
export const GATED_FILES: string[]
export const PIN_DIR: string
export function foreignPinEntries(entries: { path: string; mode: string; type: string }[], files: string[]): string[]
export function acceptedPinRefusal(input: PinFacts & { provider: Provider | null }): string | null
export function approvedForPin(input: {
  reviews: { id: number; login: string; state: string; commit_id: string; submitted_at: string }[]
  dismissals: { review_id: number; state: string; dismissal_commit_id: string | null }[]
  parent: string
  head: string
}): boolean
export function providerOf(headRefName: string): Provider | null
export function gateRuns<T extends Pick<Run, 'id' | 'path' | 'event' | 'pull_requests' | 'head_branch' | 'head_sha'>>(
  runs: T[],
  pr: Pick<PrFacts, 'number' | 'headRefName' | 'headRefOid'>,
  options?: { required?: [string, string][]; events?: string[] }
): T[]
export function jobReasons(latest: Run[], required: [string, string][], sha: string): string[]
export function mergeVerdict(pr: PrFacts, runs: Run[], statuses: Status[]): { ok: boolean; sha: string; provider: Provider | null; reasons: string[] }
export function commentBody(sha: string, reasons: string[], failed?: boolean): string
export function alreadyReported(bodies: string[], sha: string, failed?: boolean): boolean
