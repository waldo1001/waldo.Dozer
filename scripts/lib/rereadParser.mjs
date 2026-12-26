// Slice 239a (decision 2659): the parser of the re-read script. The script runs from a checkout that may not have `rolldown` installed, so
// the version package.json pins is installed into a cache under the system temp folder and reused. Never into the repo.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const json = (file) => JSON.parse(readFileSync(file, 'utf8'))

/** The version of the `package.json` at `file`, or undefined when there is none. */
function versionAt(file) {
  try {
    return json(file).version
  } catch {
    return undefined
  }
}

/** The version of the rolldown the repo itself would load, or undefined. */
function repoVersion(repo) {
  try {
    return versionAt(createRequire(join(repo, 'package.json')).resolve('rolldown/package.json'))
  } catch {
    return undefined
  }
}

/** `parseSync` of the rolldown that `folder` resolves. */
async function parserIn(folder) {
  const utils = createRequire(join(folder, 'package.json')).resolve('rolldown/utils')
  return (await import(pathToFileURL(utils).href)).parseSync
}

/**
 * The `parseSync` of the rolldown version `<repo>/package.json` pins: the repo's own copy when it is that version, else the one in
 * `<cacheRoot>/rolldown-<version>`, which `install(folder, packages)` fills the first time.
 */
export async function loadParser({ repo, cacheRoot, install }) {
  const version = json(join(repo, 'package.json')).devDependencies?.rolldown
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) throw new Error('package.json does not pin rolldown to an exact version')
  if (repoVersion(repo) === version) return parserIn(repo)

  const folder = join(cacheRoot, `rolldown-${version}`)
  const cached = join(folder, 'node_modules', 'rolldown', 'package.json')
  if (versionAt(cached) !== version) {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'package.json'), '{ "private": true }\n')
    const failed = (why) => new Error(`could not install rolldown ${version}: ${why}`)
    try {
      install(folder, [`rolldown@${version}`])
    } catch (error) {
      throw failed(String(error.stderr || error.message).trim().split('\n')[0])
    }
    if (versionAt(cached) !== version) throw failed(`${folder} does not hold it`)
  }
  const parseSync = await parserIn(folder)
  console.error(`bump-reread: rolldown ${version} from ${folder}`)
  return parseSync
}
