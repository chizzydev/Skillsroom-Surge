import { Tabs } from 'expo-router'
import { House, Zap, Radar, Receipt, UserRound } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { colors } from '../../../constants/theme'
export default function TabsLayout() {
  const insets = useSafeAreaInsets()
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: colors.ink,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '800' },
        tabBarStyle: {
          height: 62 + Math.max(insets.bottom, 8),
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 7,
          backgroundColor: colors.white,
          borderTopColor: colors.line,
        },
      }}
    >
      <Tabs.Screen
        name="home"
        options={{ title: 'Home', tabBarIcon: ({ color }) => <House color={color} size={23} /> }}
      />
      <Tabs.Screen
        name="play"
        options={{ title: 'Surge', tabBarIcon: ({ color }) => <Zap color={color} size={23} /> }}
      />
      <Tabs.Screen
        name="radar"
        options={{ title: 'Radar', tabBarIcon: ({ color }) => <Radar color={color} size={23} /> }}
      />
      <Tabs.Screen
        name="activity"
        options={{ title: 'Activity', tabBarIcon: ({ color }) => <Receipt color={color} size={23} /> }}
      />
      <Tabs.Screen
        name="profile"
        options={{ title: 'Profile', tabBarIcon: ({ color }) => <UserRound color={color} size={23} /> }}
      />
    </Tabs>
  )
}
