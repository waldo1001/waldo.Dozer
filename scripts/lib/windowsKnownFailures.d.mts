export interface VitestJsonReport {
  testResults: { name: string; status: string }[]
}
export function parseKnownFailures(text: string): string[]
export function knownFailureExcludes(platform: string, text: string): string[]
export function failedFilesFromReport(report: VitestJsonReport, root: string): string[]
export function formatKnownFailuresBlock(files: string[]): string
