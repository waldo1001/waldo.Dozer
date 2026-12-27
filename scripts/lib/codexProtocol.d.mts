export interface CodexProtocolDeps {
  binary: string
  pinDir: string
  sourcePaths: string[]
  version: string
  buildEnv: (input: { base: NodeJS.ProcessEnv; codexHome: string }) => Record<string, string>
  log: (line: string) => void
  env: NodeJS.ProcessEnv
}

export const GENERATE_MS: number
export const DIFF_LINES: number
export const SOURCE_DIRS: string[]
export const SOURCE_FILES: string[]
export const USAGE: string

export function compareTrees(
  before: Record<string, string>,
  after: Record<string, string>
): { added: string[]; removed: string[]; changed: string[] }
export function hashLines(hashes: Record<string, string>): string
export function parseHashLines(text: string): Record<string, string>
export function literalsOf(texts: string[]): string[]
export function scopeOf(files: Record<string, string>, names: string[]): { names: string[]; files: string[] }
export function pinnedTextProblems(input: { files: string[]; pinnedTexts: Record<string, string | undefined>; pinnedHashes: Record<string, string>; generatedTexts: Record<string, string> }): string[]
/** The paths of the pin folder that are not part of the pin, sorted. */
export function unknownPinFiles(paths: string[], files: string[]): string[]
export function generate(input: { binary: string; out: string; buildEnv: CodexProtocolDeps['buildEnv'] }): void
export function runCli(argv: string[], deps: CodexProtocolDeps): 0 | 1 | 2
