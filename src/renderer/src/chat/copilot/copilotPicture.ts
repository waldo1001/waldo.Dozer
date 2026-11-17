import type { ChatEvent } from '../../../../shared/contracts'
import type { PictureItem } from '../codex/pictureView'

/** Slice 85b (B5.1): the `copilot_picture` event as the shared picture chat item. The id is the SHA-256 of the bytes; the bytes come on request (`sessions.picture`). */
export function copilotPictureItem(event: Extract<ChatEvent, { type: 'copilot_picture' }>): PictureItem {
  return { kind: 'picture', itemId: event.pictureId, bytes: event.bytes, width: event.width, height: event.height, prompt: event.prompt, at: event.at, maker: 'Copilot' }
}
