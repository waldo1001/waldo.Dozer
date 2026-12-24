// Slice 228 (decisions 2601, 2629): an installation token of the Dozer GitHub App, minted with Node's crypto and fetch only, so that no
// other code sees the App's private key. Nothing here logs; an error holds the HTTP status, never a body, a key or a token.
import { createSign } from 'node:crypto'

const API = 'https://api.github.com'
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

/** The App's own RS256 JWT: issued a minute back (clock drift), expires 9 minutes from now. */
export function appJwt(appId, privateKeyPem, nowSeconds) {
  const data = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iat: nowSeconds - 60, exp: nowSeconds + 540, iss: String(appId) })}`
  return `${data}.${createSign('RSA-SHA256').update(data).sign(privateKeyPem, 'base64url')}`
}

/** A token of the App's installation on `repo` (`owner/name`), narrowed to that repository and to contents and pull requests. */
export async function installationToken(jwt, repo, fetchImpl = fetch) {
  const call = async (what, path, init = {}) => {
    const headers = { Authorization: `Bearer ${jwt}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'dozer-bump-merge' }
    const response = await fetchImpl(`${API}${path}`, { ...init, headers })
    if (!response.ok) throw new Error(`GitHub refused the ${what}: ${response.status}`)
    return response.json()
  }
  const { id } = await call('installation lookup', `/repos/${repo}/installation`)
  const { token } = await call('installation token', `/app/installations/${id}/access_tokens`, {
    method: 'POST',
    body: JSON.stringify({ repositories: [repo.split('/')[1]], permissions: { contents: 'write', pull_requests: 'write' } })
  })
  if (typeof token !== 'string' || token === '') throw new Error('GitHub gave no installation token')
  return token
}
