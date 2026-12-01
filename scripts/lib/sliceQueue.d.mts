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
export function loadRepo(slicesDir: string): Repo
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
export function claimStatus(
  markdown: string,
  id: string,
  opts: { who: string; branch: string; today: string }
): { ok: true; markdown: string; line: string } | { ok: false; reason: 'unknown' | 'taken'; cell: string }
export function releaseStatus(
  markdown: string,
  id: string,
  opts: { who: string; blocked?: string; force?: boolean }
):
  | { ok: true; markdown: string; cell: string }
  | { ok: false; reason: 'unknown' | 'not-claimed' | 'not-owner'; cell: string; who?: string }
export function nextParts(
  repo: Repo,
  opts?: { running?: string[]; limit?: number; today?: string }
): { start: string[]; waiting: Waiting[]; stale: { id: string; who: string; since: string }[] }
