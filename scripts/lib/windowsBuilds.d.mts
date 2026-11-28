export function buildStamp(date: Date): string
export function oldBuilds(names: string[], keep?: number): string[]
export function recycleCommand(path: string): { file: string; args: string[] }
export function latestBuildExe(root: string): string | null
