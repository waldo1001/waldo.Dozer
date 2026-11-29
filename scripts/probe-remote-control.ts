/**
 * Slice 122a probe A2: what a session does with `remoteControlAtStartup: true` (the Remote Control bridge), through one SDK `query()`.
 * Live only (M2, waldo, from a normal Terminal, never from a session): there is no default mode, because a query needs a login.
 *
 *   node_modules/.bin/rolldown scripts/probe-remote-control.ts --platform node --format esm \
 *     --external @anthropic-ai/claude-agent-sdk --file out/probe/remote-control.mjs
 *   PROBE_CONFIG_DIR=<config dir of a Test-* account under a scratch CLAUNES_HOME> node out/probe/remote-control.mjs --live <scratch>
 *
 * The setting travels in a 0600 run file made by `createRunFiles` directly (decision 80): its path goes in `settings`, never the object (it
 * would become a command-line argument). `sessionSetupOptions` is not used: it also loads a profile's setup, which this probe does not need. Prints the
 * `subtype` of every system message and the NAMES (never values) of init fields that contain `remote` or `bridge`, and never a prompt
 * or an answer. Refuses a scratch folder or config dir that overlaps a real home.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { query, type Options } from '@anthropic-ai/claude-agent-sdk'
import { buildSessionEnv } from '../src/main/profiles/env'
import { createRunFiles } from '../src/main/setups/runFiles'
import { bin, isObject, refuseInSession } from './probe-panel-common'
import { checkRemotePath, refuseHome, report } from './probe-remote-common'

async function main(): Promise<boolean> {
  if (process.argv[2] !== '--live') {
    console.error('probe: live only (--live <scratch>), with PROBE_CONFIG_DIR set')
    return false
  }
  refuseInSession()
  const configDir = process.env['PROBE_CONFIG_DIR']
  if (!configDir) {
    console.error('probe: set PROBE_CONFIG_DIR')
    return false
  }
  const scratchArg = process.argv[3]
  let scratch: string
  try {
    checkRemotePath(configDir)
    scratch = scratchArg ?? mkdtempSync('/tmp/claunes-remote-control-')
    checkRemotePath(scratch)
  } catch (e) {
    return refuseHome(e)
  }
  const runFiles = createRunFiles({ root: join(scratch, 'run') })
  const written = runFiles.write('probe-rc', { settings: { remoteControlAtStartup: true } })
  const options: Options = {
    cwd: scratch,
    pathToClaudeCodeExecutable: bin,
    env: buildSessionEnv({ base: { HOME: process.env['HOME'], PATH: process.env['PATH'], LANG: 'en_US.UTF-8' }, configDir }),
    settingSources: [],
    ...(written.settings ? { settings: written.settings } : {}),
    persistSession: false
  }
  const subtypes: string[] = []
  const fields = new Set<string>()
  let ok = false
  try {
    for await (const message of query({ prompt: 'Reply with the word ok.', options })) {
      const m = message as Record<string, unknown>
      if (m['type'] === 'system') {
        subtypes.push(String(m['subtype']))
        if (m['subtype'] === 'init') for (const k of Object.keys(m)) if (/remote|bridge/i.test(k)) fields.add(k)
      }
      if (m['type'] === 'result') ok = isObject(m) && m['is_error'] !== true
    }
  } catch (e) {
    subtypes.push(`threw: ${e instanceof Error ? e.constructor.name : 'error'}`)
  } finally {
    runFiles.remove('probe-rc')
    if (!scratchArg) rmSync(scratch, { recursive: true, force: true })
  }
  report({ probe: 'A2', ok, facts: { mode: 'live', subtypes, initFieldNamesWithRemoteOrBridge: [...fields] } })
  return ok
}

process.exit((await main()) ? 0 : 1)
