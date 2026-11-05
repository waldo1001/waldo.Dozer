export type CheckResult = { ok: true; detail: string } | { ok: false; detail: string }

export interface Diagnostics {
  appVersion: string
  electron: string
  sqlite: CheckResult
  claudeBinary: CheckResult
  /** Slice 08: true when CLAUNES_FAKE_SDK=1, so sessions run on the scripted dev fake instead of Claude Code. */
  fakeSdk?: boolean
}
