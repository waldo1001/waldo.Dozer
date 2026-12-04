import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { log } from '../platform/log'

/** Slice 152c (C5): `<CLAUNES_HOME>/assistant.json`, `{ "accountId": string }`. Missing, unreadable or foreign content reads as no account. */

export function readAssistantAccount(file: string): string | null {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8')) as { accountId?: unknown } | null
    if (value === null || typeof value !== 'object') return null
    return typeof value.accountId === 'string' && value.accountId !== '' ? value.accountId : null
  } catch {
    return null
  }
}

/** A temp file, then a rename. A write error throws: the caller (the settings choice) reports it. */
export function writeAssistantAccount(file: string, accountId: string): void {
  const temp = `${file}.${process.pid}.tmp`
  try {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(temp, JSON.stringify({ accountId }))
    renameSync(temp, file)
  } catch (error) {
    log('warn', 'assistant', 'assistant.json could not be written', { error: String(error) })
    try {
      rmSync(temp, { force: true })
    } catch {
      // nothing to clean
    }
    throw error
  }
}
