import type { ReactNode } from 'react'
import { Linking, StyleSheet, Text, View } from 'react-native'
import { AppButton } from '../../components/ui/AppButton'
import { SurfaceCard } from '../../components/ui/SurfaceCard'
import { colors } from '../../constants/theme'
import { loadNetworkStatus } from '../../api/network'
import { useClock, useLiveNetwork } from './use-live-network'

export const networkStyles = StyleSheet.create({
  hero: { backgroundColor: colors.navy, borderRadius: 26, padding: 24, gap: 12 },
  eyebrow: { color: colors.cyan, fontSize: 12, letterSpacing: 2, fontWeight: '800' },
  heroTitle: { color: colors.white, fontSize: 32, lineHeight: 38, fontWeight: '900' },
  heroCopy: { color: '#b9cddd', fontSize: 15, lineHeight: 23 },
  title: { color: colors.ink, fontSize: 22, fontWeight: '800' },
  copy: { color: colors.muted, fontSize: 15, lineHeight: 23 },
  strong: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  link: { color: '#00758c', fontWeight: '700', fontSize: 14, paddingVertical: 8 },
  code: { color: colors.muted, fontSize: 12, lineHeight: 20 },
  chip: { padding: 12, borderRadius: 20, backgroundColor: colors.cyanSoft, minHeight: 44 },
  stack: { gap: 12 },
})
export function NetworkHero({ label, title, children }: { label: string; title: string; children?: ReactNode }) {
  return (
    <View style={networkStyles.hero}>
      <Text style={networkStyles.eyebrow}>{label}</Text>
      <Text accessibilityRole="header" style={networkStyles.heroTitle}>
        {title}
      </Text>
      {children}
    </View>
  )
}
export function NetworkEmpty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SurfaceCard>
      <Text style={networkStyles.strong}>{title}</Text>
      <Text style={networkStyles.copy}>{children}</Text>
    </SurfaceCard>
  )
}
export function MarketCard() {
  const q = useLiveNetwork('status', loadNetworkStatus),
    now = useClock()
  const market = q.data?.market
  const fresh = market?.fresh && now - Date.parse(market.observed_at) < 60000 && !q.isError
  return (
    <SurfaceCard>
      <View style={networkStyles.row}>
        <Text style={networkStyles.strong}>The reward rate, explained</Text>
        <Text style={networkStyles.code}>DEVNET REFERENCE</Text>
      </View>
      <Text style={networkStyles.title}>
        {market ? `$${Number(market.price_usd).toFixed(4)} / SOL` : 'Waiting for market data'}
      </Text>
      <Text style={networkStyles.copy}>
        {q.data?.volatile
          ? 'Market movement is high. New paid rescues are on hold.'
          : fresh
            ? 'Fresh rate. Every paid offer still needs enough campaign budget and SOL coverage.'
            : 'Market data is stale or unavailable. New paid rescues wait; locked rewards keep their exact SOL amount.'}
      </Text>
      {market && (
        <Text style={networkStyles.code}>
          Observed {new Date(market.market_timestamp).toLocaleTimeString()} · existing quotes stay locked
        </Text>
      )}
      <Text
        accessibilityRole="link"
        style={networkStyles.link}
        onPress={() => void Linking.openURL('https://www.coingecko.com/en/coins/solana')}
      >
        Data provided by CoinGecko ↗
      </Text>
      {q.isError && (
        <AppButton variant="secondary" onPress={() => void q.refetch()}>
          Retry market status
        </AppButton>
      )}
    </SurfaceCard>
  )
}
