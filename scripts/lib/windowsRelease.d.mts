export function windowsZipName(version: string): string
export function checkTag(tag: string, version: string): boolean
export function shaLine(hex: string, name: string): string
export function tarCreateArgs(zip: string, stage: string): string[]
export function versionProbeScript(exe: string): string
export function judgeVersion(info: { ProductVersion?: string; FileVersion?: string }, version: string): boolean
export function powershellFile(env: { SystemRoot?: string }): string
export function probeCommand(exe: string, env: { SystemRoot?: string }): { file: string; args: string[] }
export function recycleStale(paths: string[], recycle: (path: string) => void, exists: (path: string) => boolean): string[]
