import type { PermissionAnswer, PermissionRequest } from '../../../../shared/contracts'
import { computerOf, onComputer } from '../dozerToolCard'

/** Slice 74c, B12.4 (decisions 713, 788, 834): the Copilot approval card as data, so its texts and answers are testable without a DOM. */
export const COPILOT_APPROVAL_TOOLS: readonly string[] = ['CopilotRequest', 'CopilotStartSession', 'CopilotSendToSession']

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

export type CopilotRequestKind = 'read' | 'write' | 'shell' | 'url' | 'mcp' | 'start'

/** Slice 83b (B3.6): the longest prompt a nested-session start card shows, including the ellipsis. */
export const MAX_START_PROMPT_CHARS = 4000

export interface CopilotCardView {
  kind: CopilotRequestKind
  title: string
  /** The path, command, web address, or `server / tool`, shown in a pre. */
  shown: string
  /** A write: the diff behind "Show changes"; null for the other kinds. */
  diff: string | null
  /** A connector tool: its arguments as JSON text (already cut by main); null for the other kinds and for none. */
  detail: string | null
  /** Slice 83b: a nested-session start card: the prompt of the child (cut to 4,000 characters including the ellipsis); null for the other cards and for none. */
  prompt: string | null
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
  mcp: 'Copilot wants to use a connector tool',
  start: 'Copilot wants to start a nested session'
}

/** Slice 83b (B3.6): the card of `CopilotStartSession`: the title with the child's title, the prompt, Allow once, Allow for this session (slice 100, B6) and Deny (no note box, no Stop). */
function startView(request: Pick<PermissionRequest, 'input' | 'decisionReason'>): CopilotCardView {
  const title = asText(request.input['title']).trim()
  const prompt = asText(request.input['prompt']).trim()
  const points = Array.from(prompt)
  const computer = computerOf(request.input)
  const named = title === '' ? '' : ` "${title}"`
  return {
    kind: 'start',
    // Slice 258h (B11.1): a start with a computer is a linked session there.
    title: computer === '' ? `${TITLES.start}${named}` : `Copilot wants to start the linked session${named} on ${computer}`,
    shown: '',
    diff: null,
    detail: null,
    prompt: prompt === '' ? null : points.length > MAX_START_PROMPT_CHARS ? `${points.slice(0, MAX_START_PROMPT_CHARS - 1).join('')}…` : prompt,
    reason: request.decisionReason,
    buttons: [
      { label: 'Allow once', answer: { kind: 'allow_once' }, tone: 'primary' },
      { label: 'Allow for this session', answer: { kind: 'allow_session' }, tone: 'plain' },
      { label: 'Deny', answer: { kind: 'deny' }, tone: 'danger' }
    ]
  }
}

/** Slice 121c (B13.4): the card of `CopilotSendToSession`: the receiver's title, the message as the prompt, and Allow for this session only when the broker offered it. */
function sendView(request: Pick<PermissionRequest, 'input' | 'decisionReason' | 'offersSession'>): CopilotCardView {
  const message = asText(request.input['message'])
  const buttons: CopilotCardButton[] = [{ label: 'Allow once', answer: { kind: 'allow_once' }, tone: 'primary' }]
  if (request.offersSession === true) buttons.push({ label: 'Allow for this session', answer: { kind: 'allow_session' }, tone: 'plain' })
  buttons.push({ label: 'Deny', answer: { kind: 'deny' }, tone: 'danger' })
  return {
    kind: 'start',
    title: `Copilot wants to send a message to "${asText(request.input['title'])}"${onComputer(request.input)}`,
    shown: '',
    diff: null,
    detail: null,
    prompt: message.trim() === '' ? null : message, // the whole message: main caps it at 20,000, and this card has no Details panel (121c review)
    reason: request.decisionReason,
    buttons
  }
}

/** What the card shows of one request; the session button only for a write or a command Copilot offered it for (decision 834). */
export function copilotCardView(request: Pick<PermissionRequest, 'input' | 'decisionReason'> & Pick<Partial<PermissionRequest>, 'offersSession'> & { toolName?: string }): CopilotCardView {
  if (request.toolName === 'CopilotSendToSession') return sendView(request)
  if (request.toolName === 'CopilotStartSession') return startView(request)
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
  return { kind, title: TITLES[kind], shown, diff, detail, prompt: null, reason: request.decisionReason, buttons }
}

/** The answer of the note box: the trimmed text as `deny.note` (decision 713), a plain deny when there is none. */
export function copilotDenyAnswer(note: string): PermissionAnswer {
  const text = note.trim()
  return text === '' ? { kind: 'deny' } : { kind: 'deny', note: text }
}

/** The line of a resolved card. */
export function copilotAnsweredLabel(answer: PermissionAnswer, request?: Pick<PermissionRequest, 'autoAllowed'>): string {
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
