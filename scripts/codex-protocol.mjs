/**
 * Slice 227 (decisions 2605, 2615): generates the app-server protocol types of the repo's Codex binary and compares them with the
 * pin in docs/codex-protocol/. From the repo root or anywhere:
 *
 *   node scripts/codex-protocol.mjs generate --out <dir>   # exit 0, 2 binary missing or generator failed
 *   node scripts/codex-protocol.mjs pin                    # rewrites docs/codex-protocol/
 *   node scripts/codex-protocol.mjs check                  # exit 0 no change, 1 change, 2 could not generate
 *
 * No login; scratch HOME and CODEX_HOME only, never ~/.codex.
 */
import { readFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SOURCE_DIRS, SOURCE_FILES, runCli } from './lib/codexProtocol.mjs'

// Node strips the types of src/ but wants the extension, which the app's sources leave out.
registerHooks({
  resolve(specifier, context, next) {
    const bare = specifier.startsWith('.') && context.parentURL?.endsWith('.ts') && !/\.[cm]?[jt]s$/.test(specifier)
    return next(bare ? `${specifier}.ts` : specifier, context)
  },
  // src/ has ES modules in a package without "type": say so, or Node warns on every run.
  load(url, context, next) {
    return next(url, url.endsWith('.ts') ? { ...context, format: 'module-typescript' } : context)
  }
})

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { buildCodexEnv } = await import('../src/main/codex/env.ts')

/** The binary of the pinned package, as `resolveCodexBinary` finds it (src/main/codex/binary.ts, which needs `__filename`). */
function codexBinary(version) {
  const require = createRequire(join(root, 'package.json'))
  const target = { arm64: 'aarch64-apple-darwin', x64: 'x86_64-apple-darwin' }[process.arch]
  if (process.platform !== 'darwin' || !target) throw new Error(`no Codex binary for ${process.platform}-${process.arch}`)
  const packageJson = require.resolve(`@openai/codex-darwin-${process.arch}/package.json`)
  const installed = JSON.parse(readFileSync(packageJson, 'utf8')).version
  if (installed !== `${version}-darwin-${process.arch}`) throw new Error(`installed Codex is ${installed}, the pin is ${version}; run npm ci`)
  return join(dirname(packageJson), 'vendor', target, 'bin', 'codex')
}

try {
  const version = /^export const PINNED_CODEX_VERSION = '([^']+)'$/m.exec(readFileSync(join(root, 'src/main/codex/binary.ts'), 'utf8'))?.[1]
  if (!version) throw new Error('PINNED_CODEX_VERSION not found in src/main/codex/binary.ts')
  process.exitCode = runCli(process.argv.slice(2), {
    binary: codexBinary(version),
    pinDir: join(root, 'docs/codex-protocol'),
    sourcePaths: [...SOURCE_DIRS, ...SOURCE_FILES].map((path) => join(root, path)),
    version,
    buildEnv: buildCodexEnv,
    log: (line) => console.log(line),
    env: process.env
  })
} catch (e) {
  console.error(`codex-protocol: ${e instanceof Error ? e.message : String(e)}`)
  process.exitCode = 2
}
