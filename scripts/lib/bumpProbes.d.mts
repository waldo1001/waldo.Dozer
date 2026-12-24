export interface Result {
  exit: number
  lines: string[]
}
export interface Probe {
  id: string
  script: string
  args: string[]
  nested?: boolean
}
export const PROBES: readonly Probe[]
export function normalise(line: string): string
export function resultOf(probe: string, text: string, exit: number): Result
export function compareResults(old: Record<string, Result>, neu: Record<string, Result>): { equal: boolean; diffs: string[]; recorded: string[] }
