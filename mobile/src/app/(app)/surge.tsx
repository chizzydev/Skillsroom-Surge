import { Redirect, useLocalSearchParams } from 'expo-router'
export default function SurgeRedirect() {
  const params = useLocalSearchParams<{ offer?: string; game?: string; walletInterrupted?: string }>()
  return <Redirect href={{ pathname: '/(app)/(tabs)/play', params }} />
}
