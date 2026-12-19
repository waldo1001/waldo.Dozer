export interface Pattern {
  name: string
  re: RegExp
}
export const BUILT_IN_PATTERNS: readonly Pattern[]
export function loadTerms(text: string): string[]
export function mask(match: string): string
export function findInText(
  text: string,
  patterns: readonly Pattern[],
  terms: readonly string[]
): { key: string; masked: string; line: number }[]
export interface PublicCheckOptions {
  out: string
  terms?: string
  repo: string
  skipCiLogs: boolean
  repoRoot: string
  gh: string
}
export function runPublicCheck(opts: PublicCheckOptions): Promise<number>
