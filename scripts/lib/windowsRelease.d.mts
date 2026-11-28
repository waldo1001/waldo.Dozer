export function windowsZipName(version: string): string
export function checkTag(tag: string, version: string): boolean
export function shaLine(hex: string, name: string): string
export function tarCreateArgs(zip: string, stage: string): string[]
export function versionProbeScript(exe: string): string
export function judgeVersion(info: { ProductVersion?: string; FileVersion?: string }, version: string): boolean
