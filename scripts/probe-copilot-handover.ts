/**
 * Slice 84a: the checks of `scripts/probe-copilot.ts --live-handover` (three short checks of what the carried conversation needs from the
 * runtime: `displayPrompt` hides the carried block, a prompt of 120,000 characters is accepted, and every line of `events.jsonl` is one we parse).
 * Not a probe itself: it is bundled into `probe-copilot.ts`, which owns the scratch tree, the login and the sign-out, and hands them over as a
 * `SessionCheckContext`. Importing this file does nothing (the tests import the pure helpers).
 *
 * The coder never runs the live mode (decision 114); waldo does, once (M1). Nothing here prints a token, `config.json` content or more than 40
 * characters of a prompt. About 3 premium requests.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { copilotEventLine } from '../src/main/archive/index/copilotEvents'
import { HANDOVER_MAX_CHARS, copilotHandoverText, wrapHandover } from '../src/main/handover/copilot'
import type { ChatEvent } from '../src/shared/contracts'
import { isObject } from './probe-panel-common'
import { errText, runTurn, type SessionCheckContext } from './probe-copilot-sessions'

export const HANDOVER_CHECK_IDS = ['H-1', 'H-2', 'H-3'] as const
export type HandoverCheckId = (typeof HANDOVER_CHECK_IDS)[number]

type Obj = Record<string, any>
const obj = (v: unknown): Obj => (isObject(v) ? (v as Obj) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const yes = (b: boolean): string => (b ? 'yes' : 'no')
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

// ---------------------------------------------------------------- pure helpers

const LIVE_FLAGS = ['--live', '--live-sessions', '--live-setup', '--live-handover', '--live-image', '--live-tools']

/** More than one live mode on the command line is a usage error (exit 2, before anything is created). */
export function liveModeConflict(argv: readonly string[]): boolean {
  return LIVE_FLAGS.filter((flag) => argv.includes(flag)).length > 1
}

const FILLER_WORD = 'lorem ipsum dolor sit amet '
const filler = (chars: number): string => FILLER_WORD.repeat(Math.ceil(chars / FILLER_WORD.length)).slice(0, chars)

/**
 * H-2's conversation: the first user message holds the code word PLOVER, then filler assistant messages until the entries are as close to the
 * 120,000-character cap as one more message allows, with nothing left out. `entries` is the part of the body after the header.
 */
export function syntheticHandoverBody(): { body: string; entries: string } {
  const at = '2026-11-17T10:00:00.000Z'
  const events: ChatEvent[] = [{ type: 'user_message', id: 'u1', text: 'The code word is PLOVER. Remember it.', attachments: [], at }]
  const meta = { title: 'Probe', accountLabel: 'Probe', startedAt: at }
  const assistant = (n: number, chars: number): ChatEvent => ({ type: 'assistant_message', messageId: `m${n}`, blocks: [{ type: 'text', text: filler(chars) }], model: 'm', at })
  const entriesOf = (): string => {
    const built = copilotHandoverText(events, meta)
    return built.body.slice(built.body.indexOf('\n\n') + 2)
  }
  let n = 0
  while (entriesOf().length + 10_020 < HANDOVER_MAX_CHARS - 100) events.push(assistant(++n, 10_000))
  const room = HANDOVER_MAX_CHARS - 100 - entriesOf().length - 2 - 'Copilot:\n'.length
  if (room > 0) events.push(assistant(++n, room))
  const built = copilotHandoverText(events, meta)
  return { body: built.body, entries: built.body.slice(built.body.indexOf('\n\n') + 2) }
}

/** What H-1 and H-3 read from a session's `events.jsonl`: line count, lines that are neither an event we parse nor ephemeral/checkpoint, and the first user message's `content`. */
export function eventsFileFacts(text: string): { lines: number; unparsable: number; firstUserContent: string | null } {
  let lines = 0
  let unparsable = 0
  let firstUserContent: string | null = null
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line === '') continue
    lines += 1
    const event = copilotEventLine(line)
    if (event) {
      if (firstUserContent === null && event.type === 'user.message' && typeof event.data['content'] === 'string') firstUserContent = event.data['content']
      continue
    }
    try {
      const parsed = JSON.parse(line) as unknown
      if (isObject(parsed) && (parsed['ephemeral'] === true || parsed['checkpoint'] === true)) continue
    } catch {
      /* counted below */
    }
    unparsable += 1
  }
  return { lines, unparsable, firstUserContent }
}

// ---------------------------------------------------------------- the checks

const QUESTION_1 = 'Reply with the code word only.'
const QUESTION_2 = 'What was the code word in the first message? Reply with it only.'

const rejectAll = (): Obj => ({ kind: 'reject' })

async function openSession(ctx: SessionCheckContext, id: HandoverCheckId): Promise<any> {
  const work = join(dirname(ctx.copilotHome), 'work', id)
  mkdirSync(work, { recursive: true })
  return (ctx.client as any).createSession({ workingDirectory: work, streaming: true, onPermissionRequest: rejectAll, onUserInputRequest: () => ({ answer: 'no preference', wasFreeform: true }) })
}

/** The session's events file, read after a short wait (the runtime writes it behind the events); `null` when it never appears. */
async function eventsText(ctx: SessionCheckContext, sessionId: string): Promise<string | null> {
  const path = join(ctx.copilotHome, 'session-state', sessionId, 'events.jsonl')
  for (let i = 0; i < 20; i++) {
    if (existsSync(path)) return readFileSync(path, 'utf8')
    await sleep(500)
  }
  return null
}

let firstSession: { id: string; text: string | null } | null = null

async function h1(ctx: SessionCheckContext): Promise<void> {
  const session = await openSession(ctx, 'H-1')
  try {
    const turn = await runTurn(session, { prompt: wrapHandover('The code word is HERON.', QUESTION_1), displayPrompt: QUESTION_1 }, 120_000)
    const events: Obj[] = await session.getEvents()
    const user = events.map(obj).find((e) => e['type'] === 'user.message')
    const data = obj(user?.['data'])
    const text = await eventsText(ctx, session.sessionId)
    firstSession = { id: session.sessionId, text }
    const file = text === null ? null : eventsFileFacts(text)
    const answered = turn.text.includes('HERON')
    const contentOk = str(data['content']) === QUESTION_1
    const fileOk = file !== null && file.firstUserContent === QUESTION_1
    ctx.say(
      `INFO H-1 answer contains HERON ${yes(answered)}; getEvents user.message content equals the display text ${yes(contentOk)}; transformedContent contains HERON ${yes(str(data['transformedContent']).includes('HERON'))}; events.jsonl content equals the display text ${file === null ? 'no file' : yes(fileOk)}; idle ${turn.idle}`
    )
    ctx.say(answered && contentOk && fileOk ? 'PASS H-1' : `FAIL H-1 answer ${yes(answered)}, getEvents content ${yes(contentOk)}, events.jsonl content ${file === null ? 'no file' : yes(fileOk)}`)
  } finally {
    await session.disconnect?.().catch(() => {})
  }
}

async function h2(ctx: SessionCheckContext): Promise<void> {
  const { body, entries } = syntheticHandoverBody()
  const prompt = wrapHandover(body, QUESTION_2)
  const session = await openSession(ctx, 'H-2')
  try {
    const turn = await runTurn(session, { prompt, displayPrompt: QUESTION_2 }, 180_000, { catchSend: true })
    const input = turn.log.filter((e) => e.type === 'assistant.usage').map((e) => str(e.data['inputTokens']) || 'n/a')
    ctx.say(`INFO H-2 prompt ${prompt.length} characters (entries ${entries.length}); input tokens [${input.join(',') || 'n/a'}]; send error ${turn.sendError ?? 'none'}; errors ${turn.errors.length}; idle ${turn.idle}`)
    const ok = turn.text.includes('PLOVER')
    ctx.say(ok ? 'PASS H-2' : `FAIL H-2 the answer does not contain the code word (${turn.sendError ?? (turn.errors[0]?.message ?? 'no error')})`)
  } finally {
    await session.disconnect?.().catch(() => {})
  }
}

async function h3(ctx: SessionCheckContext): Promise<void> {
  if (!firstSession?.text) {
    ctx.say('FAIL H-3 there is no events.jsonl of H-1 to read (run H-1 first)')
    return
  }
  const facts = eventsFileFacts(firstSession.text)
  ctx.say(`INFO H-3 lines ${facts.lines}; unparsable ${facts.unparsable}`)
  ctx.say(facts.unparsable === 0 ? 'PASS H-3' : `FAIL H-3 ${facts.unparsable} line(s) neither parse nor are ephemeral or checkpoint lines`)
}

const CHECKS: Record<HandoverCheckId, (ctx: SessionCheckContext) => Promise<void>> = { 'H-1': h1, 'H-2': h2, 'H-3': h3 }

/** Runs H-1 to H-3 in order, each in its own session; a check that throws prints `FAIL H-<n> <error>` and the run goes on. */
export async function runHandoverChecks(ctx: SessionCheckContext): Promise<void> {
  firstSession = null
  for (const id of HANDOVER_CHECK_IDS) {
    try {
      await CHECKS[id](ctx)
    } catch (e) {
      ctx.say(`FAIL ${id} ${errText(e)}`)
    }
    ctx.say(`DONE ${id}`)
  }
}
