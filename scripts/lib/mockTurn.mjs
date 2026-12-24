// Slice 225: the step names and report lines of scripts/mock-turn.mjs. Pure.

export const STEPS = Object.freeze(['account', 'turn', 'stop', 'menu', 'meter', 'restart'])

export function stepLine(name, ok, detail) {
  return `STEP ${name} ${ok ? 'PASS' : 'FAIL'} ${String(detail).replace(/\s+/g, ' ').trim()}`
}

export function resultLine(results) {
  const pass = results.length > 0 && results.every((r) => r.ok)
  return `RESULT mock-turn=${pass ? 'pass' : 'fail'}`
}
