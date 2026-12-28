export interface VitestReport {
  testResults: { name: string; status: string; assertionResults: { fullName: string; status: string }[] }[]
}

export function redProof(red: VitestReport, green: VitestReport): { ok: boolean; reason: string | null; proven: string[] }
export function oldProof(old: VitestReport, green: VitestReport): { ok: boolean; reason: string | null; kept: number }
