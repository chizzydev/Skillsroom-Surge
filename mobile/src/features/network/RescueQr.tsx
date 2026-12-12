import { useMemo } from 'react'
import { View, Text } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import qrcode from 'qrcode-generator'
import { parseSurgeTarget } from './targets'
import { networkStyles as s } from './network-ui'
import { useClock } from './use-live-network'
export function RescueQr({ uri }: { uri: string }) {
  const now = useClock()
  const expires = Date.parse(parseSurgeTarget(uri, now, true).expiresAt)
  const qr = useMemo(() => {
    const code = qrcode(0, 'M')
    code.addData(uri)
    code.make()
    const size = code.getModuleCount()
    let path = ''
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) if (code.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`
    return { size: size + 8, path }
  }, [uri])
  if (expires <= now)
    return (
      <Text style={s.copy}>This rescue code has expired. Refresh the opportunity to check current availability.</Text>
    )
  return (
    <View
      style={{ alignItems: 'center', gap: 12 }}
      accessibilityLabel="Skillsroom rescue QR. Scanning checks availability and requires confirmation."
    >
      <Svg width={250} height={250} viewBox={`0 0 ${qr.size} ${qr.size}`} style={{ backgroundColor: 'white' }}>
        <Path d={qr.path} fill="#061323" />
      </Svg>
      <Text style={s.copy}>Scan to check this opportunity. This code cannot reserve or accept a place.</Text>
    </View>
  )
}
