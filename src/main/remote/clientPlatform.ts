/** Slice 149 (B2, P1): the client side of Remote runs on a Mac and on a Windows PC; the host stays Mac only (`remoteSupported`). */
export function remoteClientSupported(platform: NodeJS.Platform = process.platform): boolean {
  return platform === 'darwin' || platform === 'win32'
}
