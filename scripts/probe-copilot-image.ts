/**
 * The checks of `scripts/probe-copilot.ts --live-image` (slice 85 M1 follow-up, 2026-11-17): waldo's Copilot session answered "The image
 * tool isn't available here" although Claunes sends `imageGeneration: { enabled: true, saveToDisk: false }` (decision 963). The SDK says enabling "cannot grant access" when
 * the account's image model is unavailable. These checks read what the runtime says about the account and what a session offers.
 *
 * Not a probe itself: bundled into `probe-copilot.ts`, which owns the scratch tree, the login and the sign-out. Nothing here prints a token,
 * picture bytes or more than 160 characters of a reply. About 1-2 premium requests (and one picture if the account may make one).
 *
 * I-1 `models.list`: the image model(s), their availability and operations.
 * I-2 `tools.list`: whether a tool named like image generation is among the built-in tools.
 * I-3 a session with `imageGeneration: { enabled: true, saveToDisk: false }` asked for a picture: tool names called, picture assets, inline image contents, whether the result text has a `saved_to:` line (yes or no, never the path), permission kinds, errors; it approves only a read, memory and the `image_generation` custom tool (an allow-list).
 */
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { IMAGE_TOOL } from '../src/main/sessions/copilot/pictures'
import { isObject } from './probe-panel-common'
import { errText, runTurn, type SessionCheckContext } from './probe-copilot-sessions'

export const IMAGE_CHECK_IDS = ['I-1', 'I-2', 'I-3'] as const

type Obj = Record<string, any>
const obj = (v: unknown): Obj => (isObject(v) ? (v as Obj) : {})
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : [])
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const short = (text: string, max = 160): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > max ? flat.slice(0, max) + '...' : flat
}

/** One line per image model of a `models.list` answer: id, default, availability, operations (pure; tested). */
export function imageModelLines(list: unknown): string[] {
  const models = obj(list)['imageModels']
  if (models === undefined) return ['imageModels absent']
  const items = arr(models).map(obj)
  if (items.length === 0) return ['imageModels empty']
  return items.map(
    (m) =>
      `image model ${str(m['id']) || '?'}${str(m['name']) ? ` (${str(m['name'])})` : ''}; default ${m['isDefault'] === true ? 'yes' : 'no'}; availability ${str(m['availability']) || '?'}; operations ${arr(m['supportedOperations']).map(String).join(',') || 'none'}`
  )
}

/** Whether the text of a tool result has a `saved_to:` line, as the runtime adds one per saved picture (pure; tested). Yes or no only: the path is never read out. */
export function hasSavedToLine(data: unknown): boolean {
  const result = obj(obj(data)['result'])
  const texts = [str(result['content']), str(result['detailedContent']), ...arr(result['contents']).map((c) => str(obj(c)['text']))]
  return texts.some((text) => /^\s*saved_to:/m.test(text))
}

/** The names among a tool list that look like image tools (pure; tested). */
export function imageToolNames(list: unknown): string[] {
  return arr(obj(list)['tools'])
    .map((t) => str(obj(t)['name']))
    .filter((name) => /image/i.test(name))
}

/** What the probe approves in I-3, an allow-list: a read, a memory request and the image generation tool (custom-tool, exact name). Everything else is rejected: a shell, a write, an MCP call, a URL, a path, a hook, any other custom tool and any kind not named here (pure; tested). */
export function mayApprove(request: { kind: string; toolName?: string }): boolean {
  if (request.kind === 'custom-tool') return request.toolName === IMAGE_TOOL
  return request.kind === 'read' || request.kind === 'memory'
}

/** The number of inline image items in the result of a tool.execution_complete event's data; the data itself is never read (pure; tested). */
export function imageContentCount(data: Obj): number {
  return arr(obj(obj(data)['result'])['contents']).filter((c) => str(obj(c)['type']) === 'image').length
}

async function i1(ctx: SessionCheckContext): Promise<void> {
  const list = await (ctx.client as any).rpc.models.list({})
  ctx.say(`INFO I-1 conversation models ${arr(obj(list)['models']).length}`)
  for (const line of imageModelLines(list)) ctx.say(`INFO I-1 ${line}`)
}

async function i2(ctx: SessionCheckContext): Promise<void> {
  const list = await (ctx.client as any).rpc.tools.list({})
  const names = arr(obj(list)['tools']).map((t) => str(obj(t)['name']))
  const image = imageToolNames(list)
  ctx.say(`INFO I-2 built-in tools ${names.length}; image tools ${image.join(', ') || 'none'}`)
}

async function i3(ctx: SessionCheckContext): Promise<void> {
  const work = join(dirname(ctx.copilotHome), 'work', 'I-3')
  mkdirSync(work, { recursive: true })
  const kinds: string[] = []
  const session = await (ctx.client as any).createSession({
    workingDirectory: work,
    streaming: true,
    enableConfigDiscovery: false,
    imageGeneration: { enabled: true, saveToDisk: false },
    onPermissionRequest: (request: Obj) => {
      const kind = str(obj(request)['kind'])
      const toolName = str(obj(request)['toolName'])
      kinds.push(kind === 'custom-tool' ? `custom-tool:${toolName}` : kind)
      return { kind: mayApprove({ kind, toolName }) ? 'approve-once' : 'reject' }
    },
    onUserInputRequest: () => ({ answer: 'no preference', wasFreeform: true })
  })
  const tools: string[] = []
  const assets: string[] = []
  const toolErrors: string[] = []
  let inlineImages = 0
  let savedTo = false
  const toolOf = new Map<string, string>()
  const t = await runTurn(session, { prompt: 'Make a picture of a red bicycle on a white background.' }, 240_000, {
    catchSend: true,
    onEvent: (event) => {
      const type = str(event['type'])
      const data = obj(event['data'])
      if (type === 'tool.execution_start') {
        tools.push(str(data['toolName']))
        toolOf.set(str(data['toolCallId']), str(data['toolName']))
      }
      if (type === 'session.binary_asset') assets.push(`${str(data['type'])} ${str(data['mimeType'])} ${String(data['byteLength'] ?? '?')} bytes`)
      if (type === 'tool.execution_complete' && toolOf.get(str(data['toolCallId'])) === IMAGE_TOOL) {
        inlineImages += imageContentCount(data)
        if (hasSavedToLine(data)) savedTo = true
      }
      if (type === 'tool.execution_complete' && data['success'] === false) toolErrors.push(short(str(obj(data['error'])['message']) || JSON.stringify(data['error'] ?? ''), 160))
    }
  })
  await session.disconnect?.().catch(() => {})
  ctx.say(`INFO I-3 tools called ${tools.join(', ') || 'none'}; picture assets ${assets.length}${assets.length ? ` (${assets.join('; ')})` : ''}; inline image contents in the image tool's result ${inlineImages}; a saved_to line in its result text ${savedTo ? 'yes' : 'no'}; permission kinds ${kinds.join(', ') || 'none'}`)
  ctx.say(`INFO I-3 tool errors ${toolErrors.join(' | ') || 'none'}; session errors ${t.errors.map((e) => `${e.errorType} ${e.message}`).join(' | ') || 'none'}; idle ${t.idle}`)
  ctx.say(`INFO I-3 answer "${short(t.text)}"`)
}

const CHECKS: Record<(typeof IMAGE_CHECK_IDS)[number], (ctx: SessionCheckContext) => Promise<void>> = { 'I-1': i1, 'I-2': i2, 'I-3': i3 }

export async function runImageChecks(ctx: SessionCheckContext): Promise<void> {
  for (const id of IMAGE_CHECK_IDS) {
    try {
      await CHECKS[id](ctx)
    } catch (e) {
      ctx.say(`FAIL ${id} ${errText(e)}`)
    }
    ctx.say(`DONE ${id}`)
  }
}
