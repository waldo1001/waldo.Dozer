export type CheckResult = { ok: true; detail: string } | { ok: false; detail: string }

export interface Diagnostics {
  appVersion: string
  electron: string
  sqlite: CheckResult
  claudeBinary: CheckResult
}
