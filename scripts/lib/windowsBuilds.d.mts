export function buildStamp(date: Date): string
export function oldBuilds(names: string[], keep?: number): string[]
export function recycleCommand(path: string): { file: string; args: string[] }
export function latestBuildExe(root: string): string | null
export function mayKillChild(child: { pid?: number; exitCode: number | null; signalCode: string | null; spawnFailed?: boolean }): boolean
export function builderArgs(stamp: string): string[]
export function childGone(child: { exitCode: number | null; signalCode: string | null; spawnFailed?: boolean }): boolean
