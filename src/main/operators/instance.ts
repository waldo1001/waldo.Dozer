import { OperatorStore } from './store'

let instance: OperatorStore | undefined

/** Slice 210: the one operator store of the running app. Tests build their own `OperatorStore`. Kept free of other imports of main so the session manager's wiring can use it. */
export function operatorStore(): OperatorStore {
  instance ??= new OperatorStore()
  return instance
}
