// Starts the bundled Copilot runtime on scratch folders and asks it for its version over the protocol (slice 69a, B1.4):
// `copilot-runtime` has no --version. Never logs in, never sends a prompt. Prints `copilot-runtime <version> protocol <n>` and exits 0.
//
//   node scripts/check-copilot-runtime.mjs <path to copilot-runtime>
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { CopilotClient, RuntimeConnection } from '@github/copilot-sdk'

const LIMIT_MS = 60_000

async function main() {
  if (!process.argv[2]) throw new Error('usage: check-copilot-runtime.mjs <runtime path>')
  const path = resolve(process.argv[2]) // the SDK would resolve a relative path against the scratch cwd
  const root = mkdtempSync(join(tmpdir(), 'claunes-copilot-check-'))
  const [HOME, COPILOT_HOME, COPILOT_CACHE_HOME, cwd] = ['home', 'copilot-home', 'cache', 'cwd'].map((name) => {
    const folder = join(root, name)
    mkdirSync(folder)
    return folder
  })
  const client = new CopilotClient({
    connection: RuntimeConnection.forStdio({
      path,
      args: ['--no-remote-export'],
      env: {
        HOME,
        PATH: '/usr/bin:/bin',
        COPILOT_HOME,
        COPILOT_CACHE_HOME,
        COPILOT_TELEMETRY_DISABLED: 'true',
        COPILOT_DISABLE_KEYTAR: '1',
        COPILOT_DISABLE_LOGIN_SHELL_ENV: '1',
        COPILOT_AUTO_UPDATE: 'false',
        GH_CONFIG_DIR: join(root, 'no-gh'),
        // Only when the caller runs under Electron's Node (tests): the SDK runs a .js path with the current executable.
        ...(process.env.ELECTRON_RUN_AS_NODE ? { ELECTRON_RUN_AS_NODE: '1' } : {})
      }
    }),
    baseDirectory: COPILOT_HOME,
    workingDirectory: cwd,
    logLevel: 'error'
  })
  let timer
  try {
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no answer within ${LIMIT_MS / 1000} s`)), LIMIT_MS)
    })
    const status = await Promise.race([client.start().then(() => client.getStatus()), limit])
    console.log(`copilot-runtime ${status.version} protocol ${status.protocolVersion}`)
  } finally {
    clearTimeout(timer)
    await Promise.race([client.stop().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 5000))])
    await client.forceStop().catch(() => {})
  }
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(`copilot runtime check failed: ${error instanceof Error ? error.message : String(error)}`)
    process.exit(1)
  }
)
