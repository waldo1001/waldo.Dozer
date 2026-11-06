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
export function nextParts(
  repo: Repo,
  opts?: { running?: string[]; limit?: number }
): { start: string[]; waiting: Waiting[] }
