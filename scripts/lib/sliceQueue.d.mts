export interface SliceSpec {
  slice: string
  title: string
  parts: string[]
  depends: string[]
  notWith: string[]
  owns: Record<string, string[]>
  edits: Record<string, string[]>
  file: string
}
export interface StatusRow {
  id: string
  state: 'todo' | 'ready' | 'in_progress' | 'review' | 'done' | 'blocked' | 'other'
  raw: string
}
export interface Repo {
  specs: SliceSpec[]
  status: StatusRow[]
  claims: StatusRow[]
  noFrontmatter: string[]
  errors: string[]
}
export interface Waiting {
  id: string
  reason: string
}
export const SHARED_FILES: readonly string[]
export function parseFrontmatter(text: string, fileName: string): { spec: SliceSpec | null; errors: string[] }
export function parseStatus(markdown: string): StatusRow[]
export function loadRepo(slicesDir: string, claimsMarkdown?: string | null): Repo
export function validate(repo: Repo): string[]
export function globsOverlap(a: string, b: string): boolean
export function reserveNumber(opts: { slicesDir: string; registryDir: string; title: string; otherNames?: string[] }): string
export interface Claim {
  since: string
  who: string
  branch: string
}
export function resolveRowId(markdown: string, specs: SliceSpec[], id: string): string
export function parseClaim(raw: string): Claim | null
export function isStaleClaim(row: StatusRow, today: string): boolean
export function comparePartIds(a: string, b: string): number
export function parseClaims(markdown: string): StatusRow[]
export function renderClaims(rows: { id: string; raw: string }[]): string
export function effectiveRow(repo: Repo, partId: string): StatusRow | null
export function claimsFromStatus(statusMarkdown: string): { id: string; raw: string }[]
export type Write =
  | { ok: true; markdown: string; line?: string; cell?: string }
  | { ok: false; reason: 'unknown' | 'taken' | 'not-claimed' | 'not-owner' | 'not-blocked'; cell: string; who?: string }
export function claimInClaims(
  claims: string,
  status: string,
  specs: SliceSpec[],
  id: string,
  opts: { who: string; branch: string; today: string }
): Write
export function releaseInClaims(
  claims: string,
  status: string,
  specs: SliceSpec[],
  id: string,
  opts: { who: string; blocked?: string; force?: boolean }
): Write
export function unblockInClaims(claims: string, status: string, specs: SliceSpec[], id: string): Write
export function nextParts(
  repo: Repo,
  opts?: { running?: string[]; limit?: number; today?: string; slice?: string }
): { start: string[]; waiting: Waiting[]; stale: { id: string; who: string; since: string }[] }
