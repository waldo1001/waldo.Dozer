import type { CommandRow } from '../../../shared/contracts'
import { isInside } from './approvals'

/**
 * Slice 82b, B4 (P10, P12, P17): the skills Copilot reports (`session.rpc.skills.list`) as rows of the `/` menu, the names of its built-in
 * slash commands (never run from Claunes), and the slash token of a message.
 */
export const GROUP_YOURS = 'Your skills'
export const GROUP_PROJECT = 'Project skills'
export const GROUP_COPILOT = 'Copilot skills'
const GROUP_ORDER = [GROUP_YOURS, GROUP_PROJECT, GROUP_COPILOT]

export const SKILLS_AFTER_FIRST_MESSAGE_COPILOT = 'Skills appear after the first message.'
export const builtinRefusedText = (name: string): string => `Copilot's own /${name} command does not run in Claunes.`
export const oauthHintText = (server: string): string => `MCP server ${server} needs a login, which Claunes cannot do for Copilot yet; its tools will fail until then.`
export const needsWindowText = (name: string): string => `Copilot's /${name} needs a window Claunes does not have; nothing was run.`

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * B4.1: each skill that is enabled and user-invocable, once by row name (the first wins). `Your skills` when its path lies under one of
 * `yourRoots` (whole segments) or Copilot calls it a personal skill; `Project skills` for `project` and `inherited`; else `Copilot skills`.
 */
export function copilotSkillRows(data: unknown, yourRoots: readonly string[]): CommandRow[] {
  const skills = isObject(data) && Array.isArray(data['skills']) ? data['skills'] : []
  const seen = new Set<string>()
  const rows: CommandRow[] = []
  for (const skill of skills) {
    if (!isObject(skill) || skill['enabled'] === false || skill['userInvocable'] === false) continue
    const name = skill['name']
    if (typeof name !== 'string' || name === '') continue
    const commandName = skill['commandName']
    const rowName = typeof commandName === 'string' && commandName !== '' ? commandName : name
    if (seen.has(rowName)) continue
    seen.add(rowName)
    const path = typeof skill['path'] === 'string' ? skill['path'] : ''
    const source = skill['source']
    const group =
      (path !== '' && yourRoots.some((root) => isInside(path, root))) || source === 'personal-copilot' || source === 'personal-agents'
        ? GROUP_YOURS
        : source === 'project' || source === 'inherited'
          ? GROUP_PROJECT
          : GROUP_COPILOT
    rows.push({ name: rowName, description: typeof skill['description'] === 'string' ? skill['description'] : '', argumentHint: '', builtin: false, aliases: [], group })
  }
  return rows.sort((a, b) => GROUP_ORDER.indexOf(a.group!) - GROUP_ORDER.indexOf(b.group!) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** B4.3: the names and aliases of every `kind: 'builtin'` command of a `commands.list` answer, lower case. */
export function builtinNames(data: unknown): Set<string> {
  const names = new Set<string>()
  const commands = isObject(data) && Array.isArray(data['commands']) ? data['commands'] : []
  for (const command of commands) {
    if (!isObject(command) || command['kind'] !== 'builtin') continue
    if (typeof command['name'] === 'string') names.add(command['name'].toLowerCase())
    if (Array.isArray(command['aliases'])) for (const alias of command['aliases']) if (typeof alias === 'string') names.add(alias.toLowerCase())
  }
  return names
}

const TOKEN = /^\/([A-Za-z][A-Za-z0-9:_-]*)$/

/** B4.4: the text trimmed at the start; its first whitespace-separated token is `/name`; `input` is the rest, trimmed. */
export function slashOf(text: string): { name: string; input: string } | null {
  const trimmed = text.trimStart()
  const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(trimmed)
  if (!match) return null
  const token = TOKEN.exec(match[1]!)
  if (!token) return null
  return { name: token[1]!, input: (match[2] ?? '').trim() }
}
