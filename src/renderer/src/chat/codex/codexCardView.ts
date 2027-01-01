import type { PermissionAnswer, PermissionRequest } from '../../../../shared/contracts'
import { computerOf, onComputer } from '../dozerToolCard'

/** Slice 68c, B12.4 (P3, P14, P16, P18): the Codex approval card as data, so its texts and answers are testable without a DOM. */
export const CODEX_APPROVAL_TOOLS: readonly string[] = ['CodexCommand', 'CodexFileChange', 'CodexMcpCall', 'CodexStartSession', 'CodexSendToSession']

export function isCodexApproval(toolName: string): boolean {
  return CODEX_APPROVAL_TOOLS.includes(toolName)
}

export interface CodexCardButton {
  label: string
  answer: PermissionAnswer
  tone: 'primary' | 'plain' | 'danger'
}

export interface CodexCardFile {
  path: string
  kind: string
  diff: string
}

export interface CodexCardView {
  title: string
  /** A command card: the command line; null for file changes. */
  command: string | null
  /** A file-change card: each file with its kind and the patch. */
  files: CodexCardFile[]
  /** Slice 73b: an MCP call card: the tool's description, and its parameters as text (JSON with a 2-space indent, cut to 4,000 characters including the ellipsis); null for the other cards. */
  description: string | null
  params: string | null
  /** Slice 78b (B3.4): a nested-session start card: the prompt of the child (cut to 4,000 characters including the ellipsis); null for the other cards. */
  prompt: string | null
  /** Codex's reason, shown below. */
  reason: string | null
  buttons: CodexCardButton[]
}

const asText = (value: unknown): string => (typeof value === 'string' ? value : '')

function filesOf(input: Record<string, unknown>): CodexCardFile[] {
  const changes = input['changes']
  if (!Array.isArray(changes)) return []
  return changes.map((c) => {
    const row = typeof c === 'object' && c !== null ? (c as Record<string, unknown>) : {}
    return { path: asText(row['path']), kind: asText(row['kind']) || 'update', diff: asText(row['diff']) }
  })
}

/** Slice 73b (B6.4): the longest parameter text a card shows. */
export const MAX_PARAMS_CHARS = 4000

function paramsText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  let text: string
  if (typeof value === 'string') text = value
  else {
    try {
      text = JSON.stringify(value, null, 2) ?? ''
    } catch {
      text = ''
    }
  }
  if (text === '') return null
  return text.length > MAX_PARAMS_CHARS ? `${text.slice(0, MAX_PARAMS_CHARS - 1)}…` : text
}

/** Slice 258h (B11.1): a start with a computer is a linked session there. */
function startTitle(input: Record<string, unknown>): string {
  const title = asText(input['title'])
  const computer = computerOf(input)
  if (computer !== '') return `Codex wants to start the linked session${title === '' ? '' : ` "${title}"`} on ${computer}`
  return title === '' ? 'Codex wants to start a nested session' : `Codex wants to start a nested session "${title}"`
}

function mcpTitle(input: Record<string, unknown>): string {
  const tool = asText(input['tool'])
  const server = asText(input['server'])
  if (tool === '') return 'Codex wants to use a tool'
  return server === '' ? `Codex wants to use ${tool}` : `Codex wants to use ${tool} (${server})`
}

/** Slice 121c (B13.3): the card of `CodexSendToSession`: the receiver's title, the message as the prompt, and Allow for this session only when the broker offered it (another account never does). */
function sendView(request: Pick<PermissionRequest, 'input' | 'decisionReason' | 'offersSession'>): CodexCardView {
  const buttons: CodexCardButton[] = [{ label: 'Allow once', answer: { kind: 'allow_once' }, tone: 'primary' }]
  if (request.offersSession === true) buttons.push({ label: 'Allow for this session', answer: { kind: 'allow_session' }, tone: 'plain' })
  buttons.push({ label: 'Deny', answer: { kind: 'deny' }, tone: 'danger' })
  const title = asText(request.input['title'])
  return {
    title: `Codex wants to send a message to "${title}"${onComputer(request.input)}`,
    command: null,
    files: [],
    description: null,
    params: null,
    prompt: asText(request.input['message']) || null, // the whole message: main caps it at 20,000, and this card has no Details panel (121c review)
    reason: request.decisionReason,
    buttons
  }
}

export function codexCardView(request: Pick<PermissionRequest, 'toolName' | 'input' | 'decisionReason'> & Pick<Partial<PermissionRequest>, 'offersSession'>): CodexCardView {
  if (request.toolName === 'CodexSendToSession') return sendView(request)
  if (request.toolName === 'CodexStartSession') {
    return {
      title: startTitle(request.input),
      command: null,
      files: [],
      description: null,
      params: null,
      prompt: paramsText(request.input['prompt']),
      reason: request.decisionReason,
      buttons: [
        { label: 'Allow once', answer: { kind: 'allow_once' }, tone: 'primary' },
        { label: 'Allow for this session', answer: { kind: 'allow_session' }, tone: 'plain' },
        { label: 'Deny', answer: { kind: 'deny' }, tone: 'danger' }
      ]
    }
  }
  if (request.toolName === 'CodexMcpCall') {
    return {
      title: mcpTitle(request.input),
      command: null,
      files: [],
      description: asText(request.input['description']) || null,
      params: paramsText(request.input['params']),
      prompt: null,
      reason: request.decisionReason,
      buttons: [
        { label: 'Allow once', answer: { kind: 'allow_once' }, tone: 'primary' },
        { label: 'Deny', answer: { kind: 'deny' }, tone: 'danger' },
        { label: 'Stop', answer: { kind: 'stop' }, tone: 'plain' }
      ]
    }
  }
  const fileChange = request.toolName === 'CodexFileChange'
  const reason = request.decisionReason ?? (asText(request.input['reason']) || null)
  return {
    title: fileChange ? 'Codex wants to change files' : 'Codex wants to run a command',
    command: fileChange ? null : asText(request.input['command']),
    files: fileChange ? filesOf(request.input) : [],
    description: null,
    params: null,
    prompt: null,
    reason,
    buttons: [
      { label: 'Allow once', answer: { kind: 'allow_once' }, tone: 'primary' },
      { label: fileChange ? 'Allow these files for the session' : 'Allow this command for the session', answer: { kind: 'allow_session' }, tone: 'plain' },
      { label: 'Deny', answer: { kind: 'deny' }, tone: 'danger' },
      { label: 'Stop', answer: { kind: 'stop' }, tone: 'plain' }
    ]
  }
}

/** The line of a resolved card. */
export function codexAnsweredLabel(answer: PermissionAnswer, request?: Pick<PermissionRequest, 'autoAllowed'>): string {
  // Slice 100 (B7): a start that skipped the card says why before the answer decides anything.
  if (request?.autoAllowed === 'account') return 'Allowed by the account setting'
  if (request?.autoAllowed === 'otherAccount') return "Allowed by the other account's setting" // slice 262c (B7)
  if (request?.autoAllowed === 'session') return 'Allowed for this session'
  switch (answer.kind) {
    case 'allow_once':
      return 'Allowed once'
    case 'allow_session':
      return 'Allowed for the session'
    case 'allow_always':
      return 'Always allowed' // slice 111 (B9): never sent to a Codex or Copilot session
    case 'allow_everything':
      return 'Allowed everything for this session' // slice 201: only for the typecheck; never sent to a Codex or Copilot session
    case 'allow_space':
      return 'Allowed once' // slice 212: only for the typecheck; never sent to a Codex or Copilot session
    case 'deny':
      return 'Denied'
    case 'stop':
      return 'Stopped'
    case 'answer':
      return 'Answered'
  }
}
