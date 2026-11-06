/**
 * Slice 45 (decision 337, P17): a session is a chat exactly when its folder is the chat folder (`<CLAUNES_HOME>/chat-cwd`, real path).
 * This is the one rule; there is no summary field and no migration. Both sides lose their trailing slashes; an empty folder matches nothing.
 */
const trimmed = (path: string): string => (path.length > 1 ? path.replace(/\/+$/, '') : path)

export function isChatPath(path: string, folder: string): boolean {
  if (folder === '') return false
  return trimmed(path) === trimmed(folder)
}
