export const READS: number
export function sleep(ms: number): void
export class HeadMoved extends Error {}
export function branchHead(git: (args: string[]) => string, name: string): string
export function waitForHead<T extends { headRefName: string; headRefOid: string }>(input: {
  script: string
  sha: string
  read: () => T
  git: (args: string[]) => string
  pauseMs: number
}): T
