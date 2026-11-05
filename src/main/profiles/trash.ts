/** Decision 19. Electron is imported lazily so this file can be loaded under plain Node in tests. */
export async function moveToTrash(path: string): Promise<void> {
  const { shell } = await import('electron')
  await shell.trashItem(path)
}
