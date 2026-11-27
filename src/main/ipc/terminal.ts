import { parseId } from '../sessions/validate'
import { validateRunText } from '../terminal/input'
import { terminalService } from '../terminal/instance'
import type { TerminalService } from '../terminal/service'
import type { ClaunesApi } from '../../shared/contracts'
import { registerGroup } from './registry'

const MAX_INPUT_CHARS = 65_536

const isInt = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

/** The renderer is untrusted input: every argument is validated here, the service never sees a raw value. */
export function terminalHandlers(service: () => TerminalService): ClaunesApi['terminal'] {
  return {
    attach: async (sessionId) => service().attach(parseId(sessionId, 'id')),
    run: async (sessionId, text) => {
      const id = parseId(sessionId, 'id')
      return service().run(id, validateRunText(text))
    },
    signIn: async (sessionId) => service().signIn(parseId(sessionId, 'id')),
    input: async (sessionId, data) => {
      const id = parseId(sessionId, 'id')
      if (typeof data !== 'string' || data.length === 0 || data.length > MAX_INPUT_CHARS) throw new Error('Invalid input')
      service().input(id, data)
    },
    resize: async (sessionId, cols, rows) => {
      const id = parseId(sessionId, 'id')
      if (!isInt(cols, 2, 1000) || !isInt(rows, 1, 500)) throw new Error('Invalid size')
      service().resize(id, cols, rows)
    },
    restart: async (sessionId) => service().restart(parseId(sessionId, 'id'))
  }
}

export function registerTerminal(): void {
  registerGroup('terminal', terminalHandlers(terminalService))
}
