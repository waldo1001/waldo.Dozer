import type { CodexMode } from '../../../shared/contracts'
import type { CollaborationMode, SandboxPolicy } from './translate'

/**
 * Slice 68a, B3.1 (decisions 676, 678; P2, P4, P13): what each mode means to Codex. Commands never get the network, and `danger-full-access`,
 * `never` outside a chat and every amendment decision never appear.
 */
export type CodexRunMode = CodexMode | 'chat'

export interface ModeParams {
  sandboxPolicy: SandboxPolicy
  approvalPolicy: 'on-request' | 'never'
  collaborationMode: CollaborationMode
}

const READ_ONLY: SandboxPolicy = { type: 'readOnly', networkAccess: false }

export function paramsForMode(mode: CodexRunMode, model: string, effort: string | null): ModeParams {
  const collaborationMode = (kind: 'plan' | 'default'): CollaborationMode => ({ mode: kind, settings: { model, reasoning_effort: effort, developer_instructions: null } })
  switch (mode) {
    case 'workspace':
      return {
        sandboxPolicy: { type: 'workspaceWrite', writableRoots: [], networkAccess: false, excludeTmpdirEnvVar: false, excludeSlashTmp: false },
        approvalPolicy: 'on-request',
        collaborationMode: collaborationMode('default')
      }
    case 'readOnly':
      return { sandboxPolicy: { ...READ_ONLY }, approvalPolicy: 'on-request', collaborationMode: collaborationMode('default') }
    case 'plan':
      return { sandboxPolicy: { ...READ_ONLY }, approvalPolicy: 'on-request', collaborationMode: collaborationMode('plan') }
    case 'chat':
      return { sandboxPolicy: { ...READ_ONLY }, approvalPolicy: 'never', collaborationMode: collaborationMode('default') }
  }
}

/** The `sandbox` of `thread/start` and `thread/resume` (a mode name, not a policy). */
export function sandboxModeFor(mode: CodexRunMode): 'workspace-write' | 'read-only' {
  return mode === 'workspace' ? 'workspace-write' : 'read-only'
}

/**
 * Slice 233 (decision 2645): the user answers every approval request, so Codex's own auto reviewer never does. Without this, Codex 0.180.0
 * (#68884) reviews the approvals of a `workspace-write` thread itself.
 */
export const CODEX_APPROVALS_REVIEWER = 'user' as const

export interface ThreadModeParams {
  sandbox: 'workspace-write' | 'read-only'
  approvalPolicy: 'on-request' | 'never'
  approvalsReviewer: typeof CODEX_APPROVALS_REVIEWER
}

/** What `thread/start` and `thread/resume` say about a mode. */
export function threadModeParams(mode: CodexRunMode): ThreadModeParams {
  return { sandbox: sandboxModeFor(mode), approvalPolicy: paramsForMode(mode, '', null).approvalPolicy, approvalsReviewer: CODEX_APPROVALS_REVIEWER }
}
