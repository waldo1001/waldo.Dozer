import type { PermissionAnswer, PermissionRequest } from '../../../../shared/contracts'

/** Slice 74c, B12.4 (decisions 713, 788, 834): the Copilot approval card as data, so its texts and answers are testable without a DOM. */
export const COPILOT_APPROVAL_TOOLS: readonly string[] = ['CopilotRequest']

export function isCopilotApproval(toolName: string): boolean {
  return COPILOT_APPROVAL_TOOLS.includes(toolName)
}

export interface CopilotCardButton {
  label: string
  answer: PermissionAnswer
  tone: 'primary' | 'plain' | 'danger'
  /** True for Deny: the card opens its note box ("Tell Copilot why (optional)") instead of answering at once. */
  opensNote?: true
}

export type CopilotRequestKind = 'read' | 'write' | 'shell' | 'url' | 'mcp'

export interface CopilotCardView {
  kind: CopilotRequestKind
  title: string
  /** The path, command, web address, or `server / tool`, shown in a pre. */
  shown: string
  /** A write: the diff behind "Show changes"; null for the other kinds. */
  diff: string | null
  /** A connector tool: its arguments as JSON text (already cut by main); null for the other kinds and for none. */
  detail: string | null
  /** Copilot's intention, shown below. */
  reason: string | null
  buttons: CopilotCardButton[]
}

const asText = (value: unknown): string => (typeof value === 'string' ? value : '')

function kindOf(input: Record<string, unknown>): CopilotRequestKind {
  const kind = asText(input['kind'])
  // Main sends no other kind to a card (an unknown kind is denied there); anything else reads as a connector tool.
  return kind === 'read' || kind === 'write' || kind === 'shell' || kind === 'url' ? kind : 'mcp'
}

const TITLES: Record<CopilotRequestKind, string> = {
  read: 'Copilot wants to read a file',
  write: 'Copilot wants to change a file',
  shell: 'Copilot wants to run a command',
  url: 'Copilot wants to open a web address',
  mcp: 'Copilot wants to use a connector tool'
}

/** What the card shows of one request; the session button only for a write or a command Copilot offered it for (decision 834). */
export function copilotCardView(request: Pick<PermissionRequest, 'input' | 'decisionReason'>): CopilotCardView {
  const input = request.input
  const kind = kindOf(input)
  const offered = input['canOfferSession'] === true
  let shown = ''
  let diff: string | null = null
  let detail: string | null = null
  if (kind === 'read') shown = asText(input['path'])
  else if (kind === 'write') {
    shown = asText(input['fileName'])
    diff = asText(input['diff'])
  } else if (kind === 'shell') shown = asText(input['command'])
  else if (kind === 'url') shown = asText(input['url'])
  else if (asText(input['serverName']) !== '' || asText(input['toolName']) !== '') {
    shown = `${asText(input['serverName'])} / ${asText(input['toolName'])}`
    detail = asText(input['args']) || null
  }
  const buttons: CopilotCardButton[] = [{ label: 'Allow once', answer: { kind: 'allow_once' }, tone: 'primary' }]
  if (offered && (kind === 'write' || kind === 'shell')) {
    buttons.push({ label: kind === 'write' ? 'Allow file changes for the session' : 'Allow this command for the session', answer: { kind: 'allow_session' }, tone: 'plain' })
  }
  buttons.push({ label: 'Deny', answer: { kind: 'deny' }, tone: 'danger', opensNote: true }, { label: 'Stop', answer: { kind: 'stop' }, tone: 'plain' })
  return { kind, title: TITLES[kind], shown, diff, detail, reason: request.decisionReason, buttons }
}

/** The answer of the note box: the trimmed text as `deny.note` (decision 713), a plain deny when there is none. */
export function copilotDenyAnswer(note: string): PermissionAnswer {
  const text = note.trim()
  return text === '' ? { kind: 'deny' } : { kind: 'deny', note: text }
}

/** The line of a resolved card. */
export function copilotAnsweredLabel(answer: PermissionAnswer): string {
  switch (answer.kind) {
    case 'allow_once':
      return 'Allowed once'
    case 'allow_session':
      return 'Allowed for the session'
    case 'deny':
      return 'Denied'
    case 'stop':
      return 'Stopped'
    case 'answer':
      return 'Answered'
  }
}
