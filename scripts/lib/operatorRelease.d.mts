export type Provider = 'claude' | 'codex' | 'copilot'
export interface Pull {
  number: number
  merged: boolean
  merge_commit_sha: string | null
  merged_by: { login: string } | null
  user: { login: string } | null
  head: { ref: string; repo: { full_name: string } | null }
  base: { ref: string }
}
export interface Commit { sha: string; parents: string[]; pulls: Pull[] }
export interface Run {
  id: number
  path: string
  event: string
  head_branch: string | null
  head_sha: string
  status: string
  conclusion: string | null
  pull_requests?: { number: number; base: string }[]
  jobs?: { name: string; status: string; conclusion: string | null }[]
}
export interface Versions { claude?: { sdk: string; cli: string }; codex?: string; copilot?: { sdk: string; runtime: string } }
export declare const RELEASE_FILES: string[]
export declare const CI_WORKFLOW: string
export declare function lastReleaseTag(tags: string[]): string | null
export declare function nextPatch(version: string): string
export declare function openWork(items: { number: number; pull: boolean }[]): string | null
export declare function bumpProvider(pull: Pull, repo: string): Provider | null
export declare function judgeCommits(commits: Commit[], opts: { slug: string; repo: string }): { ok: true; providers: Provider[] } | { ok: false; message: string }
export declare function changelogLines(providers: Provider[], versions: Versions): string[]
export declare function addUnreleased(text: string, lines: string[]): string
export declare function releaseGate(facts: { files: string[]; contents: Record<string, { base: string; head: string }>; version: string; lines: string[] }): string[]
export declare function runState(runs: Run[], want: { sha: string; event: string; branch: string; pr?: number }, job?: string): 'pending' | 'success' | 'failure' | 'action_required'
