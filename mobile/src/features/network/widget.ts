import { NativeModules } from 'react-native'
type Snapshot = {
  owner: string
  readyUntil: string | null
  shortages: number
  reward: string
  observedAt: string
  target: string | null
}
type WidgetModule = {
  setOwner: (owner: string | null) => Promise<void>
  update: (snapshot: string) => Promise<void>
  requestPin: () => Promise<boolean>
}
const widget = () => NativeModules.SurgeWidget as WidgetModule | undefined
export const setWidgetOwner = async (owner: string | null) => {
  await widget()?.setOwner(owner)
}
export const updateWidget = async (snapshot: Snapshot) => {
  await widget()?.update(JSON.stringify(snapshot))
}
export const pinSurgeWidget = async () => {
  if (!widget()) throw Error('Install the consolidated native build before adding the widget.')
  return widget()!.requestPin()
}
