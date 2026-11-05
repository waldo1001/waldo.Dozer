/**
 * Fake SDK for checking the app without a login (CLAUNES_FAKE_SDK=1). It is an `SdkClient` that spawns no process,
 * reads no config dir and writes nothing: it answers from a script chosen by the text of the prompt.
 *
 *   contains "auth"        -> assistant text and an error result with the observed authentication failure
 *   contains "fail"        -> an error result
 *   contains "permission"  -> asks to run `Bash` through `canUseTool`
 *   contains "question"    -> asks `AskUserQuestion` through `canUseTool`
 *   anything else          -> a short streamed markdown reply and a success result
 *
 * Title requests (one turn, no tools, see overview/titles.ts) get a short fake title and never run the scripts.
 * Only src/main/index.ts loads this module, and only when the environment variable is set.
 */
import { randomUUID } from 'node:crypto'
import type { Options, PermissionResult, SDKMessage, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk'
import { assistantText, assistantToolUse, messageStart, resultError, resultSuccess, systemInit, textDelta, toolResult } from './fakeMessages'
import type { SdkClient, SdkQueryHandle, SdkStartParams } from './sdkClient'

/** The text observed in docs/SDK-FACTS.md ("Observed in slice 06"). */
export const FAKE_AUTH_FAILURE_TEXT = 'Failed to authenticate: OAuth session expired and could not be refreshed'
export const FAKE_FAILURE_TEXT = 'Fake failure: the scripted run ended with an error'

export interface DevFakeSdkOptions {
  /** Pause between streamed chunks, so statuses are visible. Default 250, or CLAUNES_FAKE_STEP_MS. */
  stepMs?: number
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

function promptText(message: SDKUserMessage): string {
  const content = (message as unknown as { message?: { content?: unknown } }).message?.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content.map((block) => (isObject(block) && block['type'] === 'text' && typeof block['text'] === 'string' ? block['text'] : '')).join('\n')
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve()
    const timer = setTimeout(done, ms)
    function done(): void {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    signal.addEventListener('abort', done)
  })
}

function chunks(text: string): string[] {
  return text.match(/\S+\s*/g) ?? [text]
}

export function createDevFakeSdk(options: DevFakeSdkOptions = {}): SdkClient {
  const stepMs = options.stepMs ?? (Number(process.env['CLAUNES_FAKE_STEP_MS']) || 250)
  let counter = 0
  return { start: (params) => startRun(params, stepMs, () => ++counter) }
}

function startRun({ prompt, options }: SdkStartParams, stepMs: number, nextId: () => number): SdkQueryHandle {
  const sessionId = options.sessionId ?? options.resume ?? randomUUID()
  const isTitleRequest = options.maxTurns === 1 && Array.isArray(options.tools) && options.tools.length === 0
  let closed = false
  let turn: AbortController | null = null

  async function* turns(): AsyncGenerator<SDKMessage> {
    let announced = false
    for await (const user of prompt) {
      if (closed) return
      if (!announced) {
        yield systemInit(sessionId, { model: options.model ?? 'fake-model' })
        announced = true
      }
      const controller = new AbortController()
      turn = controller
      try {
        yield* isTitleRequest ? titleTurn(promptText(user)) : scriptTurn(promptText(user), controller.signal)
      } finally {
        turn = null
      }
    }
  }

  async function* titleTurn(text: string): AsyncGenerator<SDKMessage> {
    const first = /First message:\n([\s\S]*?)\n\nFirst reply:/.exec(text)?.[1] ?? text
    const words = first.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 0).slice(0, 3)
    yield assistantText(sessionId, `Fake ${words.join(' ') || 'conversation'}`)
    yield resultSuccess(sessionId)
  }

  async function* streamed(text: string, signal: AbortSignal): AsyncGenerator<SDKMessage> {
    const messageId = `msg_fake_${nextId()}`
    yield messageStart(sessionId, messageId)
    for (const piece of chunks(text)) {
      if (signal.aborted) return
      await sleep(stepMs, signal)
      yield textDelta(sessionId, piece)
    }
    yield assistantText(sessionId, text, messageId)
  }

  async function* interrupted(): AsyncGenerator<SDKMessage> {
    yield resultError(sessionId, ['Interrupted by the user'])
  }

  async function* scriptTurn(text: string, signal: AbortSignal): AsyncGenerator<SDKMessage> {
    const lower = text.toLowerCase()
    const canUseTool = options.canUseTool
    const ask = async (toolName: string, input: Record<string, unknown>, toolUseID: string): Promise<PermissionResult | null> =>
      canUseTool
        ? canUseTool(toolName, input, {
            signal,
            toolUseID,
            suggestions: [{ type: 'addRules', rules: [{ toolName }], behavior: 'allow', destination: 'session' }]
          } as Parameters<NonNullable<Options['canUseTool']>>[2])
        : null

    if (lower.includes('auth')) {
      yield assistantText(sessionId, FAKE_AUTH_FAILURE_TEXT)
      yield resultError(sessionId, [FAKE_AUTH_FAILURE_TEXT])
      return
    }
    if (lower.includes('fail')) {
      yield* streamed('Something is about to go wrong, on purpose.', signal)
      yield resultError(sessionId, [FAKE_FAILURE_TEXT])
      return
    }
    if (lower.includes('permission')) {
      yield* streamed('I will list the files in this folder.', signal)
      const toolUseId = `toolu_fake_${nextId()}`
      const input = { command: 'ls', description: 'List the files in the project folder' }
      yield assistantToolUse(sessionId, toolUseId, 'Bash', input)
      const decision = await ask('Bash', input, toolUseId)
      if (signal.aborted) return yield* interrupted()
      if (decision?.behavior === 'allow') {
        yield toolResult(sessionId, toolUseId, 'README.md\npackage.json\nsrc')
        yield* streamed('Listed 3 entries (fake output, nothing was run).', signal)
      } else {
        yield toolResult(sessionId, toolUseId, 'The user declined this tool call.', true)
        yield* streamed('Understood, I did not run it.', signal)
      }
      yield resultSuccess(sessionId)
      return
    }
    if (lower.includes('question')) {
      yield* streamed('I have a question before I continue.', signal)
      const toolUseId = `toolu_fake_${nextId()}`
      const question = 'Which flavour should the fake pick?'
      const input = {
        questions: [
          {
            question,
            header: 'Flavour',
            options: [
              { label: 'Vanilla', description: 'Plain and safe' },
              { label: 'Chocolate', description: 'Richer, a little riskier' }
            ],
            multiSelect: false
          }
        ]
      }
      yield assistantToolUse(sessionId, toolUseId, 'AskUserQuestion', input)
      const decision = await ask('AskUserQuestion', input, toolUseId)
      if (signal.aborted) return yield* interrupted()
      const answers = decision?.behavior === 'allow' && isObject(decision.updatedInput?.['answers']) ? (decision.updatedInput['answers'] as Record<string, unknown>) : {}
      const picked = typeof answers[question] === 'string' ? (answers[question] as string) : null
      yield toolResult(sessionId, toolUseId, picked ? `User answered: ${picked}` : 'The user did not answer.', picked === null)
      yield* streamed(picked ? `You picked **${picked}**.` : 'No answer, so I will skip it.', signal)
      yield resultSuccess(sessionId)
      return
    }

    const said = text.replace(/\s+/g, ' ').trim().slice(0, 60)
    yield* streamed(
      `Here is a **fake** reply from the Fake SDK.\n\nYou said: "${said}"\n\n- No Claude process was started\n- Nothing was written to any config dir\n\n\`\`\`ts\nconst answer = 42\n\`\`\``,
      signal
    )
    if (signal.aborted) return yield* interrupted()
    yield resultSuccess(sessionId)
  }

  const messages = turns()
  return {
    messages,
    interrupt: async () => {
      turn?.abort()
    },
    setPermissionMode: async () => undefined,
    setModel: async () => undefined,
    supportedModels: async () => [],
    close: () => {
      closed = true
      turn?.abort()
    }
  }
}
