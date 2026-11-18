import { minGapMinutes, nextAfter, parseCron } from './cron'

export interface ScheduleInput {
  name: string
  prompt: string
  cron: string
  permissionMode: string
  model: string | null
}

const MODES = ['default', 'acceptEdits', 'auto', 'dontAsk']
const MODEL_SHAPE = /^[A-Za-z0-9._\-[\]]{1,100}$/
export const MAX_SCHEDULES = 20

/**
 * Slice 88a (B3), shared by the tools and the screen. The first failing rule wins, in the order of the spec. An update validates the
 * merged record, so the caller passes the merged input and `isUpdate: true`.
 */
export function validateSchedule(
  input: ScheduleInput,
  ctx: { activeCount: number; isUpdate: boolean; now: Date }
): { ok: true; value: ScheduleInput } | { ok: false; error: string } {
  const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (name.length < 1 || name.length > 60) return fail('The name must be 1 to 60 characters.')
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : ''
  if (prompt.length < 1 || prompt.length > 20_000) return fail('The prompt must be 1 to 20,000 characters.')
  const cron = typeof input.cron === 'string' ? input.cron.trim().split(/\s+/).join(' ') : ''
  const parsed = parseCron(cron)
  if (!parsed.ok) return fail(`The timing is not a valid cron expression: ${parsed.error}.`)
  if (nextAfter(parsed.spec, ctx.now) === null) return fail('This timing never runs.')
  const gap = minGapMinutes(parsed.spec)
  if (gap < 30) return fail(`Schedules run at most every 30 minutes; this timing runs every ${gap} minutes.`)
  if (!MODES.includes(input.permissionMode)) return fail('The mode must be one of default, acceptEdits, auto, dontAsk.')
  if (input.model !== null && !(typeof input.model === 'string' && MODEL_SHAPE.test(input.model))) return fail('The model is not valid.')
  if (!ctx.isUpdate && ctx.activeCount >= MAX_SCHEDULES) return fail(`There are already ${MAX_SCHEDULES} schedules. Delete one first.`)
  return { ok: true, value: { name, prompt, cron, permissionMode: input.permissionMode, model: input.model } }
}
