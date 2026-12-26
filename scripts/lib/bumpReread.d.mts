export const ARGV_FILE: string
export const PUSH_FILES: string[]
export const STATUS_CONTEXT: string
export const VERDICTS: string[]
export function useParser(parseSync: ((file: string, source: string) => { program: unknown; errors: unknown[] }) | null): void
export function isClaudeBump(pr: { author: string; headRefName: string; isCrossRepository: boolean }): boolean
export function cleanHeadRefusal(files: string[]): string | null
export function allowedPush(files: string[]): { ok: boolean; refused: string[] }
export function argvChangeIsCommentOnly(diff: string): boolean
export function markArgs(input: { sha: string; head: string; verdict: string; reason?: string }): string[]
export function remarkRefusal(input: {
  commits: { sha: string; parents: string[] }[]
  mainAncestors: Set<string>
  diffBefore: string
  diffAfter: string
}): string | null
export function tripwireStrings(testSource: string): string[]
export function argvKeys(argvSource: string): string[]
export function sdkDelivery(argvSource: string): Record<string, string> | null
export const ARGV_SAMPLES: Record<string, Record<string, unknown>[]>
