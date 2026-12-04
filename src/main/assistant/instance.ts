import { join } from 'node:path'
import { getProfileStore } from '../profiles/instance'
import { paths } from '../platform/paths'
import { sessionManager } from '../sessions/singleton'
import { readAssistantAccount, writeAssistantAccount } from './store'
import { createAssistantService, type AssistantService } from './service'

/** Slice 152c (C5): the one Assistant service of the app run, built on first use (the session manager is reached lazily). */

export const assistantFile = (): string => join(paths.home(), 'assistant.json')

let service: AssistantService | undefined

export function assistantService(): AssistantService {
  service ??= createAssistantService({
    manager: () => sessionManager(),
    getAccount: (id) => getProfileStore().getAccount(id),
    readAccountId: () => readAssistantAccount(assistantFile()),
    writeAccountId: (id) => writeAssistantAccount(assistantFile(), id)
  })
  return service
}
