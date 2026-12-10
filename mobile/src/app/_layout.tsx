import '../global.css'

import { Stack } from 'expo-router/stack'
import { AppProviders } from '@/features/core/data-access/app-providers'
import { ChampionshipRuntimeBridge } from "@/providers/ChampionshipRuntimeBridge";

export default function Layout() {
  return (
    <AppProviders>
      <ChampionshipRuntimeBridge>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(wallet)" />
        <Stack.Screen name="e5b-witness" />
      </Stack>
          </ChampionshipRuntimeBridge>
    </AppProviders>
  )
}
