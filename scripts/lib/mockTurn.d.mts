export const STEPS: readonly ['account', 'turn', 'stop', 'menu', 'meter', 'restart']
export function stepLine(name: string, ok: boolean, detail: string): string
export function resultLine(results: { name: string; ok: boolean }[]): string
