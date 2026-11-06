import { firstStringInput, flattenAndCut, toolSummary } from '../../../shared/toolSummary'

export type ToolCardKind = 'skill' | 'mcp' | 'plain'

export interface ToolCardHead {
  kind: ToolCardKind
  name: string
  summary: string
}

/** `plugin_<plugin>_<server>` shows as `<server>`, and `claude_ai_<connector>` as `<connector>`. */
function displayServer(server: string): string {
  return server.replace(/^plugin_[^_]+_(?=.)/, '').replace(/^claude_ai_(?=.)/, '')
}

/**
 * Pure. The name and the grey summary on a tool card head. Skill and MCP cards show the real skill or
 * server and tool name; every other tool reads exactly as `toolSummary` says. The names are untrusted text:
 * the card renders them as React text only.
 */
export function toolCardHead(name: string, input: Record<string, unknown>): ToolCardHead {
  if (name === 'Skill') {
    const skill = input.skill
    if (typeof skill === 'string' && skill.length > 0) {
      const args = input.args
      return { kind: 'skill', name: `Skill ${skill}`, summary: typeof args === 'string' && args.length > 0 ? flattenAndCut(args) : '' }
    }
    return { kind: 'skill', name: 'Skill', summary: firstStringInput(input) }
  }
  if (name.startsWith('mcp__')) {
    const rest = name.slice('mcp__'.length)
    const cut = rest.indexOf('__')
    const shown = cut > 0 ? `${displayServer(rest.slice(0, cut))} · ${rest.slice(cut + 2)}` : rest
    return { kind: 'mcp', name: shown, summary: firstStringInput(input) }
  }
  return { kind: 'plain', name, summary: toolSummary(name, input) }
}
