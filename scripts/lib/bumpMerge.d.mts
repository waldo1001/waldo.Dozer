export type Provider = 'claude' | 'codex' | 'copilot'
export interface PrFacts {
  state: string
  isCrossRepository: boolean
  author: string
  headRefName: string
  baseRefName: string
  headRefOid: string
  files: string[]
  argvDiff: string | null
}
export interface CheckRun {
  id: number
  name: string
  head_sha: string
  status: string
  conclusion: string | null
  app: string
}
export interface Status {
  id: number
  context: string
  state: string
  creator: string
}
export const STATUS_CREATOR: string
export const REQUIRED_CHECKS: Record<Provider, string[]>
export function providerOf(headRefName: string): Provider | null
export function mergeVerdict(pr: PrFacts, checks: CheckRun[], statuses: Status[]): { ok: boolean; sha: string; provider: Provider | null; reasons: string[] }
export function commentBody(sha: string, reasons: string[]): string
export function alreadyReported(bodies: string[], sha: string): boolean
