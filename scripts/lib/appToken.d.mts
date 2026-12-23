export function appJwt(appId: string, privateKeyPem: string, nowSeconds: number): string
export function installationToken(jwt: string, repo: string, fetchImpl?: typeof fetch): Promise<string>
