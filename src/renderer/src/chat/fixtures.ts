import type { ChatEvent, PermissionRequest } from '../../../shared/contracts'

const at = (second: number): string => `2026-11-05T10:00:${String(second).padStart(2, '0')}.000Z`

export const FIXTURE_PERMISSION: PermissionRequest = {
  id: 'perm-2',
  sessionId: 'fixture',
  toolName: 'Bash',
  input: { command: 'npm test -- --run', description: 'Run the unit tests' },
  hasSuggestions: true,
  blockedPath: null,
  decisionReason: null,
  createdAt: at(29)
}

const QUESTION: PermissionRequest = {
  id: 'perm-1',
  sessionId: 'fixture',
  toolName: 'AskUserQuestion',
  input: {
    questions: [
      {
        question: 'Which date library should the parser use?',
        header: 'Library',
        multiSelect: false,
        options: [
          { label: 'date-fns', description: 'Small, tree-shakeable functions' },
          { label: 'dayjs', description: 'Tiny, Moment-like API' }
        ]
      }
    ]
  },
  hasSuggestions: false,
  blockedPath: null,
  decisionReason: null,
  createdAt: at(8)
}

const REPLY = [
  'Here is the plan:\n\n',
  '1. Parse the **ISO 8601** string\n',
  '2. Fall back to `Date.parse`\n\n',
  '```ts\nexport function parse(input: string): Date {\n  const d = new Date(input)\n  if (Number.isNaN(d.getTime())) throw new Error(`Bad date: ${input}`)\n  return d\n}\n```\n\n',
  '| Case | Result |\n|---|---|\n| valid | `Date` |\n| invalid | throws |\n'
]

/** A log covering every chat item: used by `?fixture=chat` and for development without a live session. */
export const CHAT_FIXTURE: ChatEvent[] = [
  { type: 'session_init', claudeSessionId: 'fixture', model: 'claude-sonnet-4-5', tools: ['Bash', 'Read', 'Edit'], claudeCodeVersion: '2.1.318' },
  { type: 'user_message', id: 'u1', text: 'Add a date parser to the utils and run the tests.', attachments: [], at: at(1) },
  { type: 'status', status: 'working', waitingKind: null, at: at(1) },
  { type: 'thinking_delta', messageId: 'm1', blockIndex: 0, text: 'The user wants a parser. ' },
  { type: 'thinking_delta', messageId: 'm1', blockIndex: 0, text: 'I should look at the existing utils first.' },
  { type: 'text_delta', messageId: 'm1', blockIndex: 1, text: 'Let me look at the ' },
  { type: 'text_delta', messageId: 'm1', blockIndex: 1, text: 'existing utils.' },
  {
    type: 'assistant_message',
    messageId: 'm1',
    blocks: [
      { type: 'thinking', text: 'The user wants a parser. I should look at the existing utils first.' },
      { type: 'text', text: 'Let me look at the existing utils.' },
      { type: 'tool_use', id: 't-read', name: 'Read', input: { file_path: '/repo/src/utils/index.ts' } }
    ],
    model: 'claude-sonnet-4-5',
    at: at(4)
  },
  { type: 'tool_result', toolUseId: 't-read', content: "export * from './strings'\nexport * from './numbers'\n", isError: false, at: at(5) },
  { type: 'permission_request', request: QUESTION },
  { type: 'status', status: 'waiting', waitingKind: 'question', at: at(8) },
  {
    type: 'permission_resolved',
    requestId: 'perm-1',
    answer: { kind: 'answer', updatedInput: { ...QUESTION.input, answers: { 'Which date library should the parser use?': 'date-fns' } } }
  },
  { type: 'status', status: 'working', waitingKind: null, at: at(12) },
  {
    type: 'assistant_message',
    messageId: 'm2',
    blocks: [
      { type: 'text', text: 'Good, I will use date-fns. First I search the repo for existing helpers.' },
      { type: 'tool_use', id: 't-agent', name: 'Agent', input: { description: 'Find date helpers', subagent_type: 'Explore', prompt: 'Find existing date helpers' } }
    ],
    model: 'claude-sonnet-4-5',
    at: at(13)
  },
  {
    type: 'assistant_message',
    messageId: 'sub1',
    blocks: [{ type: 'tool_use', id: 't-grep', name: 'Grep', input: { pattern: 'parseDate', path: '/repo/src' } }],
    model: 'claude-haiku-4-5',
    at: at(14),
    parentToolUseId: 't-agent'
  } as ChatEvent,
  { type: 'tool_result', toolUseId: 't-grep', content: 'No matches found', isError: false, at: at(15) },
  { type: 'tool_result', toolUseId: 't-agent', content: 'There are no existing date helpers.', isError: false, at: at(16) },
  {
    type: 'assistant_message',
    messageId: 'm-tools',
    blocks: [
      { type: 'tool_use', id: 't-skill', name: 'Skill', input: { skill: 'date-helpers', args: 'parse ISO dates' } },
      { type: 'tool_use', id: 't-mcp', name: 'mcp__plugin_docs-kit_docs__search', input: { query: 'date-fns parseISO' } }
    ],
    model: 'claude-sonnet-4-5',
    at: at(16)
  },
  { type: 'tool_result', toolUseId: 't-skill', content: 'Launching skill: date-helpers', isError: false, at: at(16) },
  { type: 'tool_result', toolUseId: 't-mcp', content: 'parseISO parses an ISO 8601 string.', isError: false, at: at(16) },
  {
    type: 'assistant_message',
    messageId: 'm3',
    blocks: [
      { type: 'text', text: 'Nothing exists yet, so I add the file.' },
      {
        type: 'tool_use',
        id: 't-write',
        name: 'Edit',
        input: {
          file_path: '/repo/src/utils/index.ts',
          old_string: "export * from './numbers'",
          new_string: "export * from './numbers'\nexport * from './dates'"
        }
      }
    ],
    model: 'claude-sonnet-4-5',
    at: at(18)
  },
  { type: 'tool_result', toolUseId: 't-write', content: 'The file has been updated.', isError: false, at: at(19) },
  {
    type: 'assistant_message',
    messageId: 'm4',
    blocks: [{ type: 'tool_use', id: 't-cat', name: 'Bash', input: { command: 'cat src/utils/dates.ts' } }],
    model: 'claude-sonnet-4-5',
    at: at(20)
  },
  { type: 'tool_result', toolUseId: 't-cat', content: 'cat: src/utils/dates.ts: No such file or directory', isError: true, at: at(21) },
  { type: 'notice', level: 'info', text: 'Context was compacted.', at: at(22) },
  ...REPLY.map((text): ChatEvent => ({ type: 'text_delta', messageId: 'm5', blockIndex: 0, text })),
  {
    type: 'assistant_message',
    messageId: 'm5',
    blocks: [
      { type: 'text', text: REPLY.join('') },
      { type: 'tool_use', id: 't-test', name: 'Bash', input: FIXTURE_PERMISSION.input }
    ],
    model: 'claude-sonnet-4-5',
    at: at(28)
  },
  { type: 'permission_request', request: FIXTURE_PERMISSION },
  { type: 'status', status: 'waiting', waitingKind: 'permission', at: at(29) }
]
